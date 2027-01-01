// Who hears of a calendar and of an event, and the notifications of a new member and a new guest
import { can, hooks, jobs, log, newId, push, type ReadDb } from 'ferrobase:server'
import { and, eq, inList, isNull, not } from '@ferrobase/client/filter'
import { CALENDAR_PATH, eventPath, titleOf } from '@tinycld/calendar/shared/links'
import { bindNotifications } from '@tinycld/core/server/notify'
import { provideNotificationKinds, type Reader } from '@tinycld/core/server/notify/registry'
import { fields } from './ferrobase-fields.ts'
import { allOf, partsOf } from './parts.ts'

const CALENDARS = 'calendar/calendars'
const MEMBERS = 'calendar/members'
const EVENTS = 'calendar/events'
const GUESTS = 'calendar/guests'
const member = fields['calendar/members']
const event = fields['calendar/events']
const guest = fields['calendar/guests']
const account = fields.users
const INVITE_JOB = 'calendar.invite'
const WITHDRAW_JOB = 'calendar.withdraw'
/** The most rows of one read of members or guests. */
const MOST_ROWS = 10_000
/** The most ids of one job. */
const JOB_PART = 200

export const notifications = bindNotifications({ jobs, log, newId, push }, 'calendar')

type Readable<A extends typeof CALENDARS | typeof EVENTS> = Parameters<typeof can<A>>[3]

// `can` uses only the `id` for a read, and its type asks for each field. A full event can have megabytes
const canRead = <A extends typeof CALENDARS | typeof EVENTS>(
    reader: { id: string; role: string },
    collection: A,
    id: string
) => can(reader, 'read', collection, { id } as Readable<A>)

/** A calendar that takes notifications: one that is there and is not being deleted. */
async function openCalendar(db: ReadDb, id: string) {
    const found = await db.get(CALENDARS, id, { fields: ['owner', 'name', 'is_deleting'] })
    return found === null || found.is_deleting ? null : found
}

async function membersOf(db: ReadDb, calendar: string, only?: string) {
    const ofCalendar = eq(member.calendar, calendar)
    const found = await db.find(MEMBERS, {
        where: only === undefined ? and(ofCalendar) : and(ofCalendar, eq(member.user, only)),
        fields: ['user', 'role'],
        limit: MOST_ROWS,
    })
    return allOf(found, MOST_ROWS)
}

async function guestUsersOf(db: ReadDb, eventId: string, only?: string) {
    const ofEvent = eq(guest.event, eventId)
    const found = await db.find(GUESTS, {
        where:
            only === undefined
                ? and(ofEvent, not(isNull(guest.user)))
                : and(ofEvent, eq(guest.user, only)),
        fields: ['user'],
        limit: MOST_ROWS,
    })
    return allOf(found, MOST_ROWS).flatMap(row => (row.user ? [row.user] : []))
}

/** The values of an event that say who reads it. */
export interface EventReaders {
    calendar: string
    created_by?: string | null
    visibility?: string
}

/** The owner and the members of the calendar who read such an event, as the read rule of `events` says. */
async function membersWhoRead(db: ReadDb, event: EventReaders, only?: string): Promise<string[]> {
    const calendar = await openCalendar(db, event.calendar)
    if (calendar === null) return []
    const isPrivate = event.visibility === 'private'
    const members = await membersOf(db, event.calendar, only)
    return [
        calendar.owner,
        ...members
            .filter(row => !isPrivate || row.role !== 'viewer' || row.user === event.created_by)
            .map(row => row.user),
    ]
}

/** Those of the people who can sign in. With `only`, at most this one. */
async function activeOf(db: ReadDb, people: readonly string[], only?: string) {
    const candidates = [...new Set(people)].filter(id => only === undefined || id === only)
    const active: { id: string; role: string }[] = []
    for (const ids of partsOf(candidates)) {
        const accounts = await db.find('users', {
            where: and(inList(account.id, ids)),
            fields: ['role', 'disabled', 'deleted'],
            limit: ids.length,
        })
        for (const { id, role, disabled, deleted } of accounts) {
            if (!disabled && !deleted && role !== undefined) active.push({ id, role })
        }
    }
    return active
}

/**
 * The people of an event: the owner and the members of its calendar and the guests with an account. A viewer hears
 * nothing of a private event, except as its creator or a guest. The rules have the last word. A disabled person, a busy
 * copy and an event of a calendar that is being deleted give nobody.
 *
 * `only` asks for one person, and reads only their rows.
 */
export async function audienceOf(db: ReadDb, eventId: string, only?: string): Promise<string[]> {
    const found = await db.get(EVENTS, eventId, {
        fields: ['calendar', 'created_by', 'visibility', 'is_busy_copy'],
    })
    if (found === null || found.is_busy_copy) return []
    const members = await membersWhoRead(db, found, only)
    // No member means no calendar that takes notifications, also for a guest
    if (members.length === 0) return []
    const people = [...members, ...(await guestUsersOf(db, eventId, only))]

    const audience: string[] = []
    for (const reader of await activeOf(db, people, only)) {
        if (await canRead(reader, EVENTS, eventId)) audience.push(reader.id)
    }
    return audience
}

/**
 * The people of an event that is gone, from its last values. Its guest rows went with it, and no rule can answer for
 * it. So only the members are left.
 */
export async function audienceOfRemoved(db: ReadDb, event: EventReaders): Promise<string[]> {
    const members = await membersWhoRead(db, event)
    return (await activeOf(db, members)).map(({ id }) => id)
}

const ofEvent = {
    package: 'calendar',
    access: 'record',
    isMutable: true,
    canRead: async (reader: Reader, { id }: { id: string }, db: ReadDb) =>
        (await audienceOf(db, id, reader.id)).length > 0,
} as const

provideNotificationKinds('calendar', [
    {
        type: 'calendar_invite',
        package: 'calendar',
        access: 'record',
        isMutable: true,
        canRead: async (reader, { id }, db) =>
            (await openCalendar(db, id)) !== null && canRead(reader, CALENDARS, id),
    },
    { type: 'calendar_event_invite', ...ofEvent },
    { type: 'calendar_reminder', ...ofEvent },
])

interface Invitation {
    members: string[]
    guests: string[]
}

async function inviteMember(db: ReadDb, id: string) {
    const row = await db.get(MEMBERS, id, { fields: ['calendar', 'user', 'role'] })
    if (row === null) return
    const calendar = await openCalendar(db, row.calendar)
    if (calendar === null) return
    await notifications.notifyUsers(
        [row.user],
        {
            type: 'calendar_invite',
            title: `You were added to calendar: ${calendar.name}`,
            body: `You now have ${row.role} access`,
            path: CALENDAR_PATH,
            record: { collection: CALENDARS, id: row.calendar },
        },
        { key: `member:${id}` }
    )
}

async function inviteGuest(db: ReadDb, id: string) {
    const row = await db.get(GUESTS, id, { fields: ['event', 'user'] })
    if (!row?.user) return
    const found = await db.get(EVENTS, row.event, {
        fields: ['title', 'start', 'created_by', 'is_busy_copy'],
    })
    if (found === null || found.is_busy_copy || found.created_by === row.user) return
    await notifications.notifyUsers(
        [row.user],
        {
            type: 'calendar_event_invite',
            title: `Invitation: ${titleOf(found.title)}`,
            body: 'You were added as a guest. Open the event to answer.',
            path: eventPath(row.event, found.start),
            record: { collection: EVENTS, id: row.event },
        },
        { key: `guest:${id}` }
    )
}

// A job, so that a write with hundreds of guests pays one step in its hook. It reads the rows of now, so a person who is
// gone gets nothing, and the key of each row stops a second notification of a run again
jobs.define<Invitation>(INVITE_JOB, async ({ payload, db }) => {
    for (const id of payload.members) await inviteMember(db, id)
    for (const id of payload.guests) await inviteGuest(db, id)
})

async function invite(members: string[], guests: string[]) {
    const most = Math.max(members.length, guests.length)
    for (let start = 0; start < most; start += JOB_PART) {
        const part: Invitation = {
            members: members.slice(start, start + JOB_PART),
            guests: guests.slice(start, start + JOB_PART),
        }
        await jobs.enqueue(INVITE_JOB, part)
    }
}

/** The users of rows that go, by their record. */
function byRecord(rows: readonly { record: string; user: string }[]) {
    const users = new Map<string, string[]>()
    for (const { record, user } of rows) users.set(record, [...(users.get(record) ?? []), user])
    return users
}

hooks.beforeCommit(MEMBERS, async ({ changes, user }) => {
    // A person who adds the own row hears nothing: the owner who gives a calendar away stays as a manager
    const added = changes.flatMap(({ id, record, old }) =>
        old === null && record !== null && record.user !== user?.id ? [id] : []
    )
    await invite(added, [])
    const removed = changes.flatMap(({ record, old }) =>
        record === null && old !== null ? [{ record: old.calendar, user: old.user }] : []
    )
    for (const [id, users] of byRecord(removed)) {
        await notifications.withdrawNotifications({ collection: CALENDARS, id }, users)
    }
})

hooks.beforeCommit(GUESTS, async ({ changes, db }) => {
    const added = changes.flatMap(({ id, record, old }) =>
        old === null && record?.user ? [id] : []
    )
    await invite([], added)
    // A person who goes: a row that is deleted, or that has another account or none now
    const gone = changes.flatMap(({ record, old }) =>
        old?.user && record?.user !== old.user ? [{ record: old.event, user: old.user }] : []
    )
    const removed = byRecord(gone)
    if (removed.size === 0) return
    // The delete of an event takes its guests, and the hook of the events handles it
    for (const ids of partsOf([...removed.keys()])) {
        const kept = await db.find(EVENTS, {
            where: and(inList(event.id, ids)),
            fields: ['calendar'],
            limit: ids.length,
        })
        for (const { id } of kept) {
            await notifications.withdrawNotifications(
                { collection: EVENTS, id },
                removed.get(id) ?? []
            )
        }
    }
})

// One job for all deleted events of a write: a job of core for each one is too much for the hook
jobs.define<{ events: string[] }>(WITHDRAW_JOB, async ({ payload }) => {
    for (const id of payload.events) {
        await notifications.withdrawNotifications({ collection: EVENTS, id })
    }
})

hooks.beforeCommit(EVENTS, async ({ changes }) => {
    const deleted = changes.flatMap(({ id, record, old }) =>
        record === null && old !== null && !old.is_busy_copy ? [id] : []
    )
    for (let start = 0; start < deleted.length; start += JOB_PART) {
        const events = deleted.slice(start, start + JOB_PART)
        await jobs.enqueue(WITHDRAW_JOB, { events })
    }
})

hooks.beforeCommit(CALENDARS, async ({ changes }) => {
    for (const { operation, id } of changes) {
        if (operation === 'delete') {
            await notifications.withdrawNotifications({ collection: CALENDARS, id })
        }
    }
})
