// Who hears of a calendar and of an event, and the notifications of a new member and a new guest
import { can, hooks, jobs, log, newId, push, type ReadDb } from 'ferrobase:server'
import { and, eq, gt, inList } from '@ferrobase/client/filter'
import { CALENDAR_PATH, eventPath, titleOf } from '@tinycld/calendar/shared/links'
import { bindNotifications } from '@tinycld/core/server/notify'
import { provideNotificationKinds, type Reader } from '@tinycld/core/server/notify/registry'
import { fields } from './ferrobase-fields.ts'
import { partsOf } from './parts.ts'
import { type EventReaders, guestUsersOf, membersWhoRead, openCalendar } from './readers.ts'

const CALENDARS = 'calendar/calendars'
const MEMBERS = 'calendar/members'
const EVENTS = 'calendar/events'
const GUESTS = 'calendar/guests'
const event = fields['calendar/events']
const account = fields.users
const notice = fields['core/notifications']
const INVITE_JOB = 'calendar.invite'
const WITHDRAW_JOB = 'calendar.withdraw'
const LOST_JOB = 'calendar.lost-access'
/** The most ids of one job. */
const JOB_PART = 200
/** The most notifications of one run of the job that asks who lost the access. */
const NOTICE_PAGE = 100

export const notifications = bindNotifications({ jobs, log, newId, push }, 'calendar')

type Readable<A extends typeof CALENDARS | typeof EVENTS> = Parameters<typeof can<A>>[3]

// `can` uses only the `id` for a read, and its type asks for each field. A full event can have megabytes
const canRead = <A extends typeof CALENDARS | typeof EVENTS>(
    reader: { id: string; role: string },
    collection: A,
    id: string
) => can(reader, 'read', collection, { id } as Readable<A>)

/**
 * Those of the people who can sign in. With `only`, at most this one. The level `none` of a person is not asked here: the
 * read rules refuse such a person, and core asks at each delivery, push and rule of a person.
 */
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
            if (disabled || deleted || role === undefined) continue
            active.push({ id, role })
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
 * it. So only the members are left, those who can read the calendar: the level `none` refuses that.
 */
export async function audienceOfRemoved(db: ReadDb, event: EventReaders): Promise<string[]> {
    const members = await membersWhoRead(db, event)
    const audience: string[] = []
    for (const reader of await activeOf(db, members)) {
        if (await canRead(reader, CALENDARS, event.calendar)) audience.push(reader.id)
    }
    return audience
}

const mayHear = async (db: ReadDb, userId: string) => (await activeOf(db, [userId])).length > 0

const ofEvent = {
    package: 'calendar',
    access: 'record',
    isMutable: true,
    canRead: async (reader: Reader, { id }: { id: string }, db: ReadDb) =>
        (await audienceOf(db, id, reader.id)).length > 0,
} as const

const ofCalendar = {
    package: 'calendar',
    access: 'record',
    canRead: async (reader: Reader, { id }: { id: string }, db: ReadDb) =>
        (await openCalendar(db, id)) !== null &&
        (await mayHear(db, reader.id)) &&
        canRead(reader, CALENDARS, id),
} as const

provideNotificationKinds('calendar', [
    { type: 'calendar_invite', ...ofCalendar, isMutable: true },
    // A person cannot switch it off: it tells that something they asked for did not occur
    { type: 'calendar_delete_stopped', ...ofCalendar, isMutable: false },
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
    if (calendar === null || !(await mayHear(db, row.user))) return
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

/**
 * For the person who asked for a delete that stopped. Call it in the transaction that frees the calendar, after that
 * write. One job tells one time.
 */
export async function tellDeleteStopped(db: ReadDb, id: string, userId: string, jobId: string) {
    const calendar = await openCalendar(db, id)
    if (calendar === null || !(await mayHear(db, userId))) return
    await notifications.notifyUsers(
        [userId],
        {
            type: 'calendar_delete_stopped',
            title: `Calendar not deleted: ${calendar.name}`,
            body: 'The delete did not complete. Some events can be gone. Try again, or ask an administrator.',
            path: CALENDAR_PATH,
            record: { collection: CALENDARS, id },
        },
        { key: `delete-stopped:${jobId}` }
    )
}

async function inviteGuest(db: ReadDb, id: string) {
    const row = await db.get(GUESTS, id, { fields: ['event', 'user'] })
    if (!row?.user) return
    const found = await db.get(EVENTS, row.event, {
        fields: ['title', 'start', 'created_by', 'is_busy_copy'],
    })
    if (found === null || found.is_busy_copy || found.created_by === row.user) return
    if (!(await mayHear(db, row.user))) return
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

interface Recheck {
    /** Which column of the notifications has `ids`. */
    by: 'user' | 'record_id'
    ids: string[]
    /** The last notification that an earlier run looked at. */
    after: string | null
}

// The notifications about events of these people, or about these events: a person who may not read the event now loses
// them. It asks for the access of now, so a guest and a person who got the access back keep theirs
jobs.define<Recheck>(LOST_JOB, async ({ payload, db }) => {
    const { by, ids, after } = payload
    const ofIds = by === 'user' ? inList(notice.user, ids) : inList(notice.record_id, ids)
    const ofEvents = and(eq(notice.record_collection, EVENTS), ofIds)
    const found = await db.find('core/notifications', {
        where: after === null ? ofEvents : and(ofEvents, gt(notice.id, after)),
        orderBy: [{ field: 'id', direction: 'asc' }],
        fields: ['user', 'record_id'],
        limit: NOTICE_PAGE,
    })
    const lost: { record: string; user: string }[] = []
    for (const { user, record_id } of found) {
        if (record_id && (await audienceOf(db, record_id, user)).length === 0) {
            lost.push({ record: record_id, user })
        }
    }
    for (const [id, users] of byRecord(lost)) {
        await notifications.withdrawNotifications({ collection: EVENTS, id }, [...new Set(users)])
    }
    const last = found.at(-1)
    if (found.length === NOTICE_PAGE && last) {
        await jobs.enqueue(LOST_JOB, { by, ids, after: last.id })
    }
})

async function recheck(by: Recheck['by'], ids: readonly string[]) {
    // One part is one list of the filter
    for (const part of partsOf([...new Set(ids)])) {
        await jobs.enqueue(LOST_JOB, { by, ids: part, after: null })
    }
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
    // A viewer reads no private event, so a member who is now a viewer can lose notifications too
    const lowered = changes.flatMap(({ record, old }) =>
        record?.role === 'viewer' && old !== null && old.role !== 'viewer' ? [record.user] : []
    )
    await recheck('user', [...removed.map(row => row.user), ...lowered])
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
    // The delete of an event takes its guests, and the hook of the events handles it. A person who goes can still
    // read the event in another way, for example as a member, so the job asks who reads it now
    const left: string[] = []
    for (const ids of partsOf([...new Set(gone.map(row => row.record))])) {
        const kept = await db.find(EVENTS, {
            where: and(inList(event.id, ids)),
            fields: ['calendar'],
            limit: ids.length,
        })
        left.push(...kept.map(row => row.id))
    }
    await recheck('record_id', left)
})

// One job for all deleted events of a write: a job of core for each one is too much for the hook. Most events never had
// a notification, and core makes a job for each withdraw, so one query finds those that have one. A delivery that still
// waits writes nothing: `canRead` of its kind finds no event
jobs.define<{ events: string[] }>(WITHDRAW_JOB, async ({ payload, db }) => {
    for (const ids of partsOf(payload.events)) {
        const found = await db.aggregate('core/notifications', {
            where: and(eq(notice.record_collection, EVENTS), inList(notice.record_id, ids)),
            groupBy: ['record_id'],
            measures: [{ fn: 'count', as: 'rows' }],
        })
        for (const { group } of found) {
            await notifications.withdrawNotifications({ collection: EVENTS, id: String(group[0]) })
        }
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
    // Fewer people can read an event that becomes private or that moves to another calendar
    const hidden = changes.flatMap(({ id, record, old }) => {
        if (record === null || old === null || record.is_busy_copy) return []
        const isPrivateNow = record.visibility === 'private' && old.visibility !== 'private'
        return isPrivateNow || record.calendar !== old.calendar ? [id] : []
    })
    await recheck('record_id', hidden)
})

hooks.beforeCommit(CALENDARS, async ({ changes }) => {
    for (const { operation, id } of changes) {
        if (operation === 'delete') {
            await notifications.withdrawNotifications({ collection: CALENDARS, id })
        }
    }
})
