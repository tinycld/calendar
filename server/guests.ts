import { type AdminDb, hooks, jobs, type ReadDb, reject } from 'ferrobase:server'
import { and, eq, inList, isNull, ne, or } from '@ferrobase/client/filter'
import { guestEmail } from '@tinycld/calendar/shared/email'
import { fields } from './ferrobase-fields.ts'
import { partsOf } from './parts.ts'

const EVENTS = 'calendar/events'
const GUESTS = 'calendar/guests'
const event = fields['calendar/events']
const guest = fields['calendar/guests']
const account = fields.users
const LINK_JOB = 'calendar.link-guests'
type Write = Parameters<AdminDb['batch']>[0][number]
/** The most rows of one write of the job. */
const PART = 100
/** Half of the 10 s that one run has. */
const RUN_BUDGET_MS = 5_000

const ACCOUNT = ['email', 'email_verified', 'disabled', 'deleted'] as const

interface Account {
    readonly email?: string | null
    readonly email_verified?: boolean | null
    readonly disabled?: boolean | null
    readonly deleted?: boolean | null
}

const isActive = (found: Account) => !found.disabled && !found.deleted

// An address alone links only an account that proved it. An organization admin can make an account for an outside
// address with no mail to it, and that account must not read the events of the person
const holdsAddress = (found: Account) => isActive(found) && found.email_verified === true

async function userOf(db: ReadDb, email: string): Promise<string | null> {
    const [found] = await db.find('users', {
        where: eq(account.email, email),
        fields: [...ACCOUNT],
        limit: 1,
    })
    return found && holdsAddress(found) ? found.id : null
}

/**
 * The account that the writer named. With no mail in an organization, no normal account is verified, and an invitation
 * from the picker must still reach the person. The writer chose this account; an address alone is no choice.
 */
async function namedUser(db: ReadDb, id: string, email: string): Promise<string> {
    const found = await db.get('users', id, { fields: [...ACCOUNT] })
    if (found === null || !isActive(found) || guestEmail(found.email ?? '') !== email) {
        throw reject('wrong_person', 'This person does not have this address.', { field: 'user' })
    }
    return id
}

/** The values of a guest row that come from its event. A row of an event that is not there fails by its relation. */
async function ofEvent(db: ReadDb, id: string) {
    const found = await db.get(EVENTS, id, { fields: ['calendar', 'visibility'] })
    if (found === null) return {}
    return { calendar: found.calendar, is_private: found.visibility === 'private' }
}

// The rules ran before: for a user, the event of the row is in the calendar of the row
hooks.before(GUESTS, 'create', async ({ record, db }) => {
    record.email = guestEmail(record.email)
    record.user = record.user
        ? await namedUser(db, record.user, record.email)
        : await userOf(db, record.email)
    record.added_at = Date.now()
    Object.assign(record, await ofEvent(db, record.event))
})

hooks.before(GUESTS, 'update', async ({ record, old, authority, db }) => {
    // Only the answer of a guest passes the rules in a subscribed calendar: no user writes it
    if (authority === 'user') {
        const calendar = await db.get('calendar/calendars', old.calendar, {
            fields: ['is_subscribed'],
        })
        if (calendar?.is_subscribed) {
            throw reject('subscribed_event', 'Answer the invitation where it was sent to you.')
        }
    }
    // Only a row with no user can get another address or another event from a user
    if (record.email !== old.email) {
        record.email = guestEmail(record.email)
        record.user = await userOf(db, record.email)
    }
    if (record.event !== old.event) Object.assign(record, await ofEvent(db, record.event))
})

// One write can change the event after the `before` hook of its guest read it, and back again. So each row that this
// write made gets the values of the event at the end. Register after the hook of the events, which writes guest rows
hooks.beforeCommit(GUESTS, async ({ changes, db }) => {
    const made = changes.flatMap(({ id, record, old }) =>
        record !== null && (old === null || record.event !== old.event) ? [{ id, record }] : []
    )
    if (made.length === 0) return
    const events = new Map<string, { calendar: string; is_private: boolean }>()
    for (const ids of partsOf([...new Set(made.map(({ record }) => record.event))])) {
        const found = await db.find(EVENTS, {
            where: and(inList(event.id, ids)),
            fields: ['calendar', 'visibility'],
            limit: ids.length,
        })
        for (const { id, calendar, visibility } of found) {
            events.set(id, { calendar, is_private: visibility === 'private' })
        }
    }
    const writes = made.flatMap<Write>(({ id, record }) => {
        const set = events.get(record.event)
        const isRight =
            set === undefined ||
            (set.calendar === record.calendar && set.is_private === record.is_private)
        return isRight ? [] : [{ update: GUESTS, id, set }]
    })
    if (writes.length > 0) await db.batch(writes)
})

/**
 * Makes `user` of the guest rows right for one account: each row of another address loses it, and the rows of its
 * address get it when the account proved the address. Without the first step, a person who gave up an address would
 * still read its events. A link that a writer made stays while the address is the same. Each write takes rows out of
 * its filter, so a run again goes on. False when the time of the run ended.
 */
async function linkRows(db: AdminDb, userId: string): Promise<boolean> {
    const end = Date.now() + RUN_BUDGET_MS
    const found = await db.get('users', userId, { fields: [...ACCOUNT] })
    const email = found?.email ? guestEmail(found.email) : null
    const proved = found !== null && holdsAddress(found)
    const steps = [
        {
            where:
                email === null
                    ? eq(guest.user, userId)
                    : and(eq(guest.user, userId), ne(guest.email, email)),
            user: null,
        },
        ...(email === null || !proved
            ? []
            : [
                  {
                      where: and(
                          eq(guest.email, email),
                          or(isNull(guest.user), ne(guest.user, userId))
                      ),
                      user: userId,
                  },
              ]),
    ]
    for (const { where, user } of steps) {
        let count = PART
        while (count === PART) {
            if (Date.now() >= end) return false
            // Full authority: no client writes `user` of a row that is there. The value is the account of its address
            count = await db.transaction(async tx => {
                const rows = await tx.find(GUESTS, { where, fields: ['email'], limit: PART })
                if (rows.length > 0) {
                    await tx.batch(rows.map(({ id }) => ({ update: GUESTS, id, set: { user } })))
                }
                return rows.length
            })
        }
    }
    return true
}

jobs.define<{ user: string }>(LINK_JOB, async ({ payload, db }) => {
    if (!(await linkRows(db, payload.user))) await jobs.enqueue(LINK_JOB, payload)
})

// Ferrobase runs only `after` hooks for a write of the sign-in system, such as a new or a verified address (G135)
hooks.after('users', 'create', async ({ record }) => {
    await jobs.enqueue(LINK_JOB, { user: record.id })
})
hooks.after('users', 'update', async ({ record, old }) => {
    if (record.email !== old.email || record.email_verified !== old.email_verified) {
        await jobs.enqueue(LINK_JOB, { user: record.id })
    }
})
