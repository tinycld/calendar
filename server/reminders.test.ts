import { newId } from '@ferrobase/client'
import {
    insert,
    remove,
    rows,
    type SignedInClient,
    settleJobs,
    type TestServer,
    testClients,
    update,
} from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { type ServerWithDatabase, startWithDatabase } from '../tests/server-database'
import {
    CALENDARS,
    calendarOf,
    EVENTS,
    emailOf,
    eventIn,
    GUESTS,
    guestOf,
    HOUR,
    MEMBERS,
    REMINDERS,
    team,
} from '../tests/server-helpers'

const MINUTE = 60_000
const DAY = 24 * HOUR
const JOB = 'calendar.reminders'

let server: TestServer
let withDatabase: ServerWithDatabase['withDatabase']
let clients: ReturnType<typeof testClients>
let admin: SignedInClient

beforeAll(async () => {
    ;({ server, withDatabase } = await startWithDatabase())
    clients = testClients(server)
    admin = await clients.signIn('owner')
})

afterAll(async () => {
    clients?.close()
    await server?.stop()
})

/** A start in the future, on a full minute. */
const inDays = (days: number) => (Math.floor(Date.now() / MINUTE) + days * 24 * 60) * MINUTE

const soon = (calendar: { id: string }, values: Record<string, unknown> = {}) => {
    const start = inDays(1)
    return eventIn(calendar, { start, ends: start + HOUR, reminder_minutes: 10, ...values })
}

interface Reminder {
    id: string
    at: number
    occurrence: number
}

const reminderOf = (event: { id: string }): Reminder | null => {
    const found = withDatabase(database =>
        database.prepare('SELECT id FROM calendar_event_reminders WHERE event = ?').get(event.id)
    )
    return found ? { id: String(found.id), at: 0, occurrence: 0 } : null
}

async function storedReminder(event: { id: string }): Promise<Reminder | null> {
    const found = reminderOf(event)
    if (found === null) return null
    const row = await server.records.get(REMINDERS, found.id)
    return { id: found.id, at: Number(row?.at), occurrence: Number(row?.occurrence) }
}

/** Makes the reminder of the event due `ago` milliseconds before now. */
async function makeDue(event: { id: string }, ago = MINUTE) {
    const found = await storedReminder(event)
    if (found === null) throw new Error('the event has no reminder')
    await server.records.update(REMINDERS, found.id, {
        at: (await server.clock.now()) - ago,
    })
}

async function runJob() {
    await server.cron.run('calendar', JOB)
    await settleJobs(server)
}

async function remindersTo(who: SignedInClient, event: { id: string }) {
    const found = await rows(who, 'core/notifications')
    return found.filter(row => row.type === 'calendar_reminder' && row.record_id === event.id)
}

/** The people who got a reminder of the event, from the database: a disabled user cannot read. */
const reached = (event: { id: string }) =>
    withDatabase(database =>
        database
            .prepare(
                "SELECT user FROM core_notifications WHERE type = 'calendar_reminder' AND record_id = ? ORDER BY user"
            )
            .all(event.id)
            .map(found => String(found.user))
    )

const idsOf = (...people: { id: string }[]) => people.map(person => person.id).sort()

async function everyRole() {
    const made = await team(clients)
    const manager = await made.join('manager')
    const editor = await made.join('editor')
    const viewer = await made.join('viewer')
    return { ...made, manager, editor, viewer }
}

const guestFor = async (event: { id: string; calendar: string }, who: SignedInClient) =>
    guestOf(event, await emailOf(server, who), { user: who.id })

describe('the row of the next reminder', () => {
    test('is the start minus the minutes, and moves with the event', async () => {
        const { owner, calendar } = await team(clients)
        const event = await insert(owner, EVENTS, soon(calendar))
        expect(await storedReminder(event)).toMatchObject({
            at: Number(event.start) - 10 * MINUTE,
            occurrence: event.start,
        })

        const start = inDays(3)
        await update(owner, EVENTS, event.id, { start, ends: start + HOUR })
        expect(await storedReminder(event)).toMatchObject({
            at: start - 10 * MINUTE,
            occurrence: start,
        })

        await update(owner, EVENTS, event.id, { reminder_minutes: 60 })
        expect(await storedReminder(event)).toMatchObject({ at: start - HOUR })

        await update(owner, EVENTS, event.id, { reminder_minutes: 0 })
        expect(await storedReminder(event)).toBeNull()

        await update(owner, EVENTS, event.id, { reminder_minutes: 5 })
        expect(await storedReminder(event)).toMatchObject({ at: start - 5 * MINUTE })
    })

    test('a new title keeps a reminder that is due', async () => {
        const { owner, calendar } = await team(clients)
        const event = await insert(owner, EVENTS, soon(calendar))
        await makeDue(event)
        const due = await storedReminder(event)
        await update(owner, EVENTS, event.id, { title: 'Other' })
        expect(await storedReminder(event)).toEqual(due)
    })

    test('a past event, an event with no reminder and a busy copy have no row', async () => {
        const { owner, calendar, event } = await team(clients)
        const past = await insert(owner, EVENTS, soon(calendar, { start: 0, ends: HOUR }))
        const secret = await insert(owner, EVENTS, soon(calendar, { visibility: 'private' }))
        for (const row of [event, past]) expect(await storedReminder(row)).toBeNull()
        const all = withDatabase(database =>
            database
                .prepare(
                    'SELECT event FROM calendar_event_reminders WHERE event IN (SELECT id FROM calendar_events WHERE calendar = ?)'
                )
                .all(calendar.id)
        )
        expect(all.map(row => row.event)).toEqual([secret.id])
    })

    test('a series goes on to its next instance, and its last one takes the row away', async () => {
        const { owner, calendar } = await team(clients)
        const series = await insert(
            owner,
            EVENTS,
            soon(calendar, { recurrence: 'FREQ=DAILY;COUNT=2' })
        )
        const start = Number(series.start)
        await makeDue(series)
        await runJob()
        expect(await storedReminder(series)).toMatchObject({
            at: start + DAY - 10 * MINUTE,
            occurrence: start + DAY,
        })
        await makeDue(series)
        await runJob()
        expect(await storedReminder(series)).toBeNull()
        // One for each instance
        expect(await remindersTo(owner, series)).toHaveLength(2)
    })
})

describe('a due reminder', () => {
    test('goes to each reader of the event, with its text and link', async () => {
        const { owner, calendar, manager, editor, viewer } = await everyRole()
        const outsider = await clients.signIn('member')
        const event = await insert(owner, EVENTS, soon(calendar))
        await makeDue(event)
        await runJob()

        expect(reached(event)).toEqual(idsOf(owner, manager, editor, viewer))
        expect(await remindersTo(owner, event)).toEqual([
            expect.objectContaining({
                title: 'Plan',
                body: 'Starts in 10 minutes',
                path: `/a/calendar?view=day&event=${event.id}&at=${event.start}`,
                record_collection: EVENTS,
            }),
        ])
        for (const who of [outsider, admin]) expect(await remindersTo(who, event)).toEqual([])
    })

    test('of a private event: a viewer gets none', async () => {
        const { owner, calendar, manager, editor } = await everyRole()
        const event = await insert(owner, EVENTS, soon(calendar, { visibility: 'private' }))
        await makeDue(event)
        await runJob()
        expect(reached(event)).toEqual(idsOf(owner, manager, editor))
    })

    test('of a private event: a viewer who made it, or who is a guest, gets one', async () => {
        const { owner, calendar, join } = await team(clients)
        const creator = await join('viewer')
        const invited = await join('viewer')
        await join('viewer')
        const event = await server.records.create(
            EVENTS,
            soon(calendar, { visibility: 'private', created_by: creator.id })
        )
        await insert(
            owner,
            GUESTS,
            await guestFor({ id: event.id, calendar: calendar.id }, invited)
        )
        await makeDue(event)
        await runJob()
        expect(reached(event)).toEqual(idsOf(owner, creator, invited))
    })

    test('goes to a guest with an account who is no member', async () => {
        const { owner, calendar } = await team(clients)
        const other = await clients.signIn('member')
        const event = await insert(owner, EVENTS, soon(calendar))
        await insert(owner, GUESTS, await guestFor({ id: event.id, calendar: calendar.id }, other))
        await insert(owner, GUESTS, guestOf({ id: event.id, calendar: calendar.id }, 'out@x.test'))
        await makeDue(event)
        await runJob()
        expect(reached(event)).toEqual(idsOf(owner, other))
    })

    test('a removed member gets no reminder', async () => {
        const { owner, calendar, join } = await team(clients)
        const viewer = await join('viewer')
        const event = await insert(owner, EVENTS, soon(calendar))
        await remove(owner, MEMBERS, viewer.membership)
        await makeDue(event)
        await runJob()
        expect(reached(event)).toEqual(idsOf(owner))
    })

    test('a disabled user gets no reminder', async () => {
        const { owner, calendar, join } = await team(clients)
        const editor = await join('editor')
        const event = await insert(owner, EVENTS, soon(calendar))
        const answer = await admin.fetch(`/api/auth/admin/users/${editor.id}`, {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ disabled: true }),
        })
        expect(answer.status).toBe(200)
        await settleJobs(server)
        await makeDue(event)
        await runJob()
        expect(reached(event)).toEqual(idsOf(owner))
    })

    // Core asks the rules of the package, and not the level of the user in it
    test.each(['readonly', 'none'])('reaches a member with the package level %s', async access => {
        const { owner, calendar, join } = await team(clients)
        const viewer = await join('viewer')
        await insert(admin, 'core/org_pkg_access', {
            id: newId(),
            user: viewer.id,
            pkg: 'calendar',
            access,
        })
        const event = await insert(owner, EVENTS, soon(calendar))
        await makeDue(event)
        await runJob()
        expect(reached(event)).toEqual(idsOf(owner, viewer))
    })

    test('reaches the members of an app that the owner hid', async () => {
        const { owner, calendar } = await team(clients)
        const hidden = { id: newId(), package: 'calendar' }
        await insert(admin, 'core/hidden_apps', hidden)
        const event = await insert(owner, EVENTS, soon(calendar))
        await makeDue(event)
        await runJob()
        await remove(admin, 'core/hidden_apps', hidden.id)
        expect(reached(event)).toEqual(idsOf(owner))
    })

    test('two runs send one reminder', async () => {
        const { owner, calendar, join } = await team(clients)
        const viewer = await join('viewer')
        const event = await insert(owner, EVENTS, soon(calendar))
        await makeDue(event)
        const due = await storedReminder(event)
        await Promise.all([runJob(), server.cron.run('calendar', JOB).catch(() => {})])
        await settleJobs(server)
        expect(reached(event)).toEqual(idsOf(owner, viewer))

        // A run that sent and did not move the row, as after a stop: the key of the notification holds
        await server.records.create(REMINDERS, {
            id: due?.id,
            event: event.id,
            at: due?.at,
            occurrence: due?.occurrence,
        })
        await runJob()
        expect(await storedReminder(event)).toBeNull()
        expect(reached(event)).toEqual(idsOf(owner, viewer))
    })

    test('a reminder that is 11 minutes late is not sent', async () => {
        const { owner, calendar } = await team(clients)
        const event = await insert(owner, EVENTS, soon(calendar))
        const series = await insert(owner, EVENTS, soon(calendar, { recurrence: 'FREQ=DAILY' }))
        const late = await insert(owner, EVENTS, soon(calendar))
        await makeDue(event, 11 * MINUTE)
        await makeDue(series, 11 * MINUTE)
        await makeDue(late, 9 * MINUTE)
        await runJob()
        expect(reached(event)).toEqual([])
        expect(await storedReminder(event)).toBeNull()
        expect(reached(series)).toEqual([])
        // It still gets its next instance
        expect(await storedReminder(series)).toMatchObject({
            occurrence: Number(series.start) + DAY,
        })
        expect(reached(late)).toEqual(idsOf(owner))
    })

    test('of a calendar that is being deleted is not sent', async () => {
        const { owner, calendar } = await team(clients)
        const event = await insert(owner, EVENTS, soon(calendar))
        await server.records.update(CALENDARS, calendar.id, { is_deleting: true })
        await makeDue(event)
        await runJob()
        expect(reached(event)).toEqual([])
    })

    test('the delete of the event takes its reminders away', async () => {
        const { owner, calendar } = await team(clients)
        const event = await insert(owner, EVENTS, soon(calendar))
        await makeDue(event)
        await runJob()
        expect(reached(event)).toEqual(idsOf(owner))
        await remove(owner, EVENTS, event.id)
        await settleJobs(server)
        expect(reached(event)).toEqual([])
    })
})

test('300 due reminders need two runs', async () => {
    const owner = await clients.signIn('member')
    const calendar = await insert(owner, CALENDARS, calendarOf(owner))
    const events = Array.from({ length: 300 }, () => soon(calendar))
    for (let from = 0; from < events.length; from += 100) {
        await owner.connection.write(
            events
                .slice(from, from + 100)
                .map(row => ({ op: 'insert' as const, collection: EVENTS, row }))
        )
    }
    const at = (await server.clock.now()) - MINUTE
    const mine = 'event IN (SELECT id FROM calendar_events WHERE calendar = ?)'
    withDatabase(database =>
        database
            .prepare(`UPDATE calendar_event_reminders SET at = ? WHERE ${mine}`)
            .run(at, calendar.id)
    )
    // `_jobs` drops a job that ends, so a trigger counts the ones that come
    withDatabase(database =>
        database.exec(`
            CREATE TABLE test_runs (name TEXT);
            CREATE TRIGGER test_runs AFTER INSERT ON _jobs WHEN new.name = '${JOB}'
            BEGIN INSERT INTO test_runs VALUES (new.name); END;
        `)
    )
    await runJob()
    const runs = withDatabase(database =>
        database.prepare('SELECT count(*) AS rows FROM test_runs').get()
    )
    // One run takes at most 200 rows, and starts the next one
    expect(Number(runs?.rows)).toBe(2)
    const left = withDatabase(database =>
        database
            .prepare(`SELECT count(*) AS rows FROM calendar_event_reminders WHERE ${mine}`)
            .get(calendar.id)
    )
    const sent = withDatabase(database =>
        database
            .prepare('SELECT count(*) AS rows FROM core_notifications WHERE user = ? AND type = ?')
            .get(owner.id, 'calendar_reminder')
    )
    expect([Number(left?.rows), Number(sent?.rows)]).toEqual([0, 300])
})
