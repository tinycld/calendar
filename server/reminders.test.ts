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
import { afterAll, beforeAll, describe, expect, onTestFinished, test } from 'vitest'
import { MOST_EVENTS_IN_A_WRITE } from '../shared/write-limits'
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
    memberOf,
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

    const setLevel = (who: { id: string }, access: 'readonly' | 'none') =>
        insert(admin, 'core/org_pkg_access', {
            id: newId(),
            user: who.id,
            pkg: 'calendar',
            access,
        })

    test('reaches a member with the package level readonly', async () => {
        const { owner, calendar, join } = await team(clients)
        const viewer = await join('viewer')
        await setLevel(viewer, 'readonly')
        const event = await insert(owner, EVENTS, soon(calendar))
        await makeDue(event)
        await runJob()
        expect(reached(event)).toEqual(idsOf(owner, viewer))
    })

    // With no row a guest reads what is shared with them, so they are reminded of it
    test('reaches a guest of the organization with no row, as member and as guest', async () => {
        const { owner, calendar } = await team(clients)
        const joined = await clients.signIn('guest')
        const invited = await clients.signIn('guest')
        await insert(owner, MEMBERS, memberOf(calendar, joined, 'viewer'))
        const event = await insert(owner, EVENTS, soon(calendar))
        await insert(
            owner,
            GUESTS,
            await guestFor({ id: event.id, calendar: calendar.id }, invited)
        )
        await makeDue(event)
        await runJob()
        expect(reached(event)).toEqual(idsOf(owner, joined, invited))
    })

    // The level `none` refuses the reads of calendar data, so no title and no time go to this person
    test('reaches no member and no guest with the package level none', async () => {
        const { owner, calendar, join } = await team(clients)
        const viewer = await join('viewer')
        const invited = await clients.signIn('member')
        await setLevel(viewer, 'none')
        await setLevel(invited, 'none')
        const event = await insert(owner, EVENTS, soon(calendar))
        await insert(
            owner,
            GUESTS,
            await guestFor({ id: event.id, calendar: calendar.id }, invited)
        )
        await makeDue(event)
        await runJob()
        expect(reached(event)).toEqual(idsOf(owner))
    })

    test('of an event that became private after its row was written: no viewer', async () => {
        const { owner, calendar, manager, editor } = await everyRole()
        const event = await insert(owner, EVENTS, soon(calendar))
        await update(owner, EVENTS, event.id, { visibility: 'private' })
        await makeDue(event)
        await runJob()
        expect(reached(event)).toEqual(idsOf(owner, manager, editor))
    })

    test('of a calendar with a new owner after its row was written', async () => {
        const { owner, calendar } = await team(clients)
        const heir = await clients.signIn('member')
        const event = await insert(owner, EVENTS, soon(calendar))
        await server.records.update(CALENDARS, calendar.id, { owner: heir.id })
        await makeDue(event)
        await runJob()
        expect(reached(event)).toEqual(idsOf(heir))
    })

    test('a removed member loses the reminders that they got, and a guest keeps them', async () => {
        const { owner, calendar, join } = await team(clients)
        const viewer = await join('viewer')
        const invited = await join('viewer')
        const event = await insert(owner, EVENTS, soon(calendar))
        await insert(
            owner,
            GUESTS,
            await guestFor({ id: event.id, calendar: calendar.id }, invited)
        )
        await makeDue(event)
        await runJob()
        expect(reached(event)).toEqual(idsOf(owner, viewer, invited))

        await remove(owner, MEMBERS, viewer.membership)
        await remove(owner, MEMBERS, invited.membership)
        await settleJobs(server)
        expect(reached(event)).toEqual(idsOf(owner, invited))
    })

    test('a moved event takes the reminders of those who cannot read it now', async () => {
        const { owner, calendar, join } = await team(clients)
        const viewer = await join('viewer')
        const both = await join('viewer')
        const other = await insert(owner, CALENDARS, calendarOf(owner))
        await insert(owner, MEMBERS, memberOf(other, both, 'viewer'))
        const event = await insert(owner, EVENTS, soon(calendar))
        await makeDue(event)
        await runJob()
        expect(reached(event)).toEqual(idsOf(owner, viewer, both))

        await update(owner, EVENTS, event.id, { calendar: other.id })
        await settleJobs(server)
        expect(reached(event)).toEqual(idsOf(owner, both))
    })

    test('a removed guest row takes the reminder only when no other way to read is left', async () => {
        const { owner, calendar, join } = await team(clients)
        const member = await join('viewer')
        const stranger = await clients.signIn('member')
        const event = await insert(owner, EVENTS, soon(calendar))
        const where = { id: event.id, calendar: calendar.id }
        const ofMember = await insert(owner, GUESTS, await guestFor(where, member))
        const ofStranger = await insert(owner, GUESTS, await guestFor(where, stranger))
        await makeDue(event)
        await runJob()
        expect(reached(event)).toEqual(idsOf(owner, member, stranger))

        await remove(owner, GUESTS, ofMember.id)
        await remove(owner, GUESTS, ofStranger.id)
        await settleJobs(server)
        expect(reached(event)).toEqual(idsOf(owner, member))
    })

    test('a member who becomes a viewer loses the reminders of private events', async () => {
        const { owner, calendar, join } = await team(clients)
        const editor = await join('editor')
        const secret = await insert(owner, EVENTS, soon(calendar, { visibility: 'private' }))
        const open = await insert(owner, EVENTS, soon(calendar))
        await makeDue(secret)
        await makeDue(open)
        await runJob()
        expect(reached(secret)).toEqual(idsOf(owner, editor))

        await update(owner, MEMBERS, editor.membership, { role: 'viewer' })
        await settleJobs(server)
        expect(reached(secret)).toEqual(idsOf(owner))
        expect(reached(open)).toEqual(idsOf(owner, editor))
    })

    test('an event that becomes private takes the reminders of its viewers away', async () => {
        const { owner, calendar, manager, editor, join } = await everyRole()
        const invited = await join('viewer')
        const event = await insert(owner, EVENTS, soon(calendar))
        const other = await insert(owner, EVENTS, soon(calendar))
        await insert(
            owner,
            GUESTS,
            await guestFor({ id: event.id, calendar: calendar.id }, invited)
        )
        await makeDue(event)
        await makeDue(other)
        await runJob()
        const before = reached(other)

        await update(owner, EVENTS, event.id, { visibility: 'private' })
        await settleJobs(server)
        expect(reached(event)).toEqual(idsOf(owner, manager, editor, invited))
        expect(reached(other)).toEqual(before)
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

    test('a shorter time that is chosen after the reminder came gives a second one', async () => {
        const { owner, calendar } = await team(clients)
        const event = await insert(owner, EVENTS, soon(calendar))
        await makeDue(event)
        await runJob()
        await update(owner, EVENTS, event.id, { reminder_minutes: 5 })
        await settleJobs(server)
        await makeDue(event)
        await runJob()
        const bodies = (await remindersTo(owner, event)).map(row => row.body).sort()
        expect(bodies).toEqual(['Starts in 10 minutes', 'Starts in 5 minutes'])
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

test('300 due reminders go out one time each, at most 200 in a run', async () => {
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
    // `_jobs` drops a job that ends, so a trigger counts the ones that come. A run marks `tried` on each row that it
    // takes, and starts the next run after its last row: so the count of the runs at a mark is the run of the row
    withDatabase(database =>
        database.exec(`
            CREATE TABLE test_runs (name TEXT);
            CREATE TRIGGER test_runs AFTER INSERT ON _jobs WHEN new.name = '${JOB}'
            BEGIN INSERT INTO test_runs VALUES (new.name); END;
            CREATE TABLE test_tries (run INTEGER, event TEXT);
            CREATE TRIGGER test_tries AFTER UPDATE OF tried ON calendar_event_reminders WHEN new.tried IS NOT NULL
            BEGIN INSERT INTO test_tries SELECT count(*), new.event FROM test_runs; END;
        `)
    )
    onTestFinished(() =>
        withDatabase(database =>
            database.exec(
                'DROP TRIGGER test_runs; DROP TRIGGER test_tries; DROP TABLE test_runs; DROP TABLE test_tries'
            )
        )
    )
    await runJob()
    const perRun = withDatabase(database =>
        database
            .prepare('SELECT count(*) AS rows FROM test_tries GROUP BY run')
            .all()
            .map(found => Number(found.rows))
    )
    // A run takes at most 200 rows, also less when its time ends, and then starts the next one
    expect(perRun.length).toBeGreaterThanOrEqual(2)
    expect(Math.max(...perRun)).toBeLessThanOrEqual(200)
    expect(perRun.reduce((sum, rows) => sum + rows, 0)).toBe(300)
    const tried = withDatabase(database =>
        database.prepare('SELECT count(DISTINCT event) AS rows FROM test_tries').get()
    )
    expect(Number(tried?.rows)).toBe(300)
    const told = withDatabase(database =>
        database
            .prepare(
                'SELECT count(DISTINCT record_id) AS rows FROM core_notifications WHERE user = ? AND type = ?'
            )
            .get(owner.id, 'calendar_reminder')
    )
    expect(Number(told?.rows)).toBe(300)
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

const YEAR = 365 * DAY

const writeAll = async (who: SignedInClient, events: ReturnType<typeof soon>[]) =>
    who.connection.write(events.map(row => ({ op: 'insert' as const, collection: EVENTS, row })))

const rowsOfCalendar = (calendar: { id: string }) =>
    withDatabase(database =>
        database
            .prepare(
                'SELECT occurrence FROM calendar_event_reminders WHERE event IN (SELECT id FROM calendar_events WHERE calendar = ?)'
            )
            .all(calendar.id)
            .map(found => Number(found.occurrence))
    )

const notComputed = (calendar: { id: string }) =>
    rowsOfCalendar(calendar).filter(occurrence => occurrence === 0).length

async function ownCalendar() {
    const owner = await clients.signIn('member')
    const calendar = await insert(owner, CALENDARS, calendarOf(owner))
    return { owner, calendar }
}

describe('one write of old series with COUNT', () => {
    test.each([
        { count: 20, rule: 'FREQ=DAILY;COUNT=99999', years: 49 },
        { count: 100, rule: 'FREQ=DAILY;COUNT=5000', years: 10 },
        { count: MOST_EVENTS_IN_A_WRITE, rule: 'FREQ=DAILY;COUNT=5000', years: 3 },
        { count: MOST_EVENTS_IN_A_WRITE, rule: 'FREQ=WEEKLY;COUNT=5000', years: 20 },
    ])('$count x $rule, $years years old, is computed in the write', async input => {
        const { owner, calendar } = await ownCalendar()
        const start = inDays(1) - input.years * YEAR
        const events = Array.from({ length: input.count }, () =>
            soon(calendar, { start, ends: start + HOUR, recurrence: input.rule })
        )
        await writeAll(owner, events)
        expect(rowsOfCalendar(calendar)).toHaveLength(input.count)
        expect(notComputed(calendar)).toBe(0)
    })
})

// A hand-made rule: no position above 5 is in a month, and each of its many days makes the walk longer
const HOSTILE = `FREQ=MONTHLY;COUNT=999999;BYDAY=${['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']
    .flatMap(day =>
        Array.from({ length: 48 }, (_, index) => {
            const position = index + 6
            return [`${position}${day}`, `-${position}${day}`]
        }).flat()
    )
    .join(',')}`

const pendingRow = (event: { id: string }) =>
    withDatabase(database =>
        database
            .prepare(
                'SELECT occurrence, tried FROM calendar_event_reminders WHERE event = ? AND occurrence = 0'
            )
            .get(event.id)
    )

/** A reminder of another person that is due now. */
async function dueOfAnother() {
    const { owner, calendar } = await ownCalendar()
    const event = await insert(owner, EVENTS, soon(calendar))
    await makeDue(event)
    return { owner, event }
}

/** Puts the pending row of the event before each other row. */
async function first(event: { id: string }) {
    const found = reminderOf(event)
    if (found === null) throw new Error('the event has no reminder')
    await server.records.update(REMINDERS, found.id, {
        at: (await server.clock.now()) - 5 * MINUTE,
        occurrence: 0,
    })
}

describe('one bad row', () => {
    test('a series above the bound of the job gets no reminder, and stops no other', async () => {
        const { owner, calendar } = await ownCalendar()
        const start = inDays(1) - 49 * YEAR
        const hostile = await insert(
            owner,
            EVENTS,
            soon(calendar, { start, ends: start + HOUR, recurrence: HOSTILE })
        )
        await first(hostile)
        const other = await dueOfAnother()
        await runJob()
        expect(reached(other.event)).toEqual(idsOf(other.owner))
        expect(await storedReminder(hostile)).toBeNull()
    })

    test('a row whose computation throws stops no other, and is not first again', async () => {
        const { owner, calendar } = await ownCalendar()
        const bad = await insert(owner, EVENTS, soon(calendar))
        const good = await insert(owner, EVENTS, soon(calendar))
        await first(bad)
        await first(good)
        const other = await dueOfAnother()
        withDatabase(database =>
            database.exec(`
                CREATE TRIGGER test_bad BEFORE UPDATE OF occurrence ON calendar_event_reminders
                WHEN new.event = '${bad.id}'
                BEGIN SELECT RAISE(ABORT, 'test'); END;
            `)
        )
        await runJob()
        expect(reached(other.event)).toEqual(idsOf(other.owner))
        expect(pendingRow(good)).toBeUndefined()
        // The mark of the try puts it behind each row that has none
        expect(pendingRow(bad)?.tried).toBeGreaterThan(0)

        withDatabase(database => database.exec('DROP TRIGGER test_bad'))
        await runJob()
        expect(pendingRow(bad)).toBeUndefined()
    })
})

describe('a write above the bound of work', () => {
    const recurrence = 'FREQ=MONTHLY;BYDAY=MO;COUNT=9999'

    async function writeHard() {
        const { owner, calendar } = await ownCalendar()
        const start = inDays(1) - 40 * YEAR
        const events = Array.from({ length: 50 }, () =>
            soon(calendar, { start, ends: start + HOUR, recurrence })
        )
        await writeAll(owner, events)
        expect(rowsOfCalendar(calendar)).toHaveLength(events.length)
        expect(notComputed(calendar)).toBeGreaterThan(0)
        const last = events.at(-1)
        if (last === undefined) throw new Error('no event')
        return { owner, calendar, last }
    }

    test('the job computes the reminders, and sends each one time', async () => {
        const { owner, calendar, last } = await writeHard()
        await Promise.all([runJob(), server.cron.run('calendar', JOB).catch(() => {})])
        await settleJobs(server)
        expect(notComputed(calendar)).toBe(0)
        expect(reached(last)).toEqual([])
        const planned = await storedReminder(last)
        expect(planned?.occurrence).toBeGreaterThan(await server.clock.now())
        expect(planned?.at).toBe(Number(planned?.occurrence) - 10 * MINUTE)

        await makeDue(last)
        await runJob()
        await runJob()
        expect(await remindersTo(owner, last)).toHaveLength(1)
    })

    // The full way of a long series: computed, sent, handed back to the job by the send, and computed again
    test('a reminder that comes due before the job runs is sent one time', async () => {
        const { owner, calendar } = await ownCalendar()
        const now = await server.clock.now()
        // An instance in 7 minutes: its reminder was due 3 minutes ago, and the row is from 5 minutes ago
        const start = Math.floor(now / MINUTE) * MINUTE + 7 * MINUTE - 5800 * 7 * DAY
        const event = await server.records.create(
            EVENTS,
            eventIn(calendar, {
                start,
                ends: start + HOUR,
                reminder_minutes: 10,
                recurrence: 'FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR,SA,SU',
            })
        )
        const found = reminderOf({ id: event.id })
        if (found !== null) await server.records.delete(REMINDERS, found.id)
        await server.records.create(REMINDERS, {
            event: event.id,
            at: now - 5 * MINUTE,
            occurrence: 0,
        })
        // Computes, sends, computes the instance of the next day
        for (let run = 0; run < 4; run++) await runJob()
        expect(await remindersTo(owner, { id: event.id })).toHaveLength(1)
        const next = await storedReminder({ id: event.id })
        expect(next?.occurrence).toBeGreaterThan(now + 12 * 60 * MINUTE)
    })
})
