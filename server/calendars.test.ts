import { newId, type Row, type WriteOp } from '@ferrobase/client'
import {
    denied,
    insert,
    remove,
    rows,
    type SignedInClient,
    settleJobs,
    type TestServer,
    testClients,
    update,
} from '@tinycld/core/server-test-helpers'
import { afterAll, afterEach, beforeAll, describe, expect, onTestFinished, test } from 'vitest'
import { MOST_PRIVATE_EVENTS_IN_A_WRITE, MOST_ROWS_DELETED_AT_ONCE } from '../shared/write-limits'
import { type ServerWithDatabase, startWithDatabase } from '../tests/server-database'
import {
    CALENDARS,
    calendarOf,
    EVENTS,
    emailOf,
    eventIn,
    GUESTS,
    guestOf,
    ids,
    MEMBERS,
    memberOf,
    type Role,
    stored,
} from '../tests/server-helpers'

const JOB = 'calendar.delete'
const STOP = 'stopped by the test'
const refused = (reason: string) => ({ code: 'rejected', reason })
const personal = refused('personal_calendar')
const tooLarge = {
    ...refused('calendar_too_large'),
    message:
        'This calendar has too many events to delete in this way. Delete it in the settings of the calendar.',
}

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

// A test that fails must not leave its trigger to the next one
afterEach(() => goOn())

/** A new user, after the work of the server for the new row. */
async function newUser(role: 'owner' | 'admin' | 'member' | 'guest' = 'member') {
    const user = await clients.signIn(role)
    await settleJobs(server)
    return user
}

const openCalendars = ({ connection }: SignedInClient) =>
    connection.call('calendar.openCalendars', null)
const give = ({ connection }: SignedInClient, calendar: { id: string }, to: { id: string }) =>
    connection.call('calendar.giveCalendar', { calendar: calendar.id, user: to.id })
const deleteCalendar = ({ connection }: SignedInClient, calendar: { id: string }) =>
    connection.call('calendar.deleteCalendar', { calendar: calendar.id })

const personalOf = async (user: SignedInClient) =>
    (await rows(user, CALENDARS)).find(row => row.personal_for === user.id)

const setAccess = (user: { id: string }, access: string) =>
    insert(admin, 'core/org_pkg_access', { id: newId(), user: user.id, pkg: 'calendar', access })

const join = (owner: SignedInClient, calendar: { id: string }, user: SignedInClient, role: Role) =>
    insert(owner, MEMBERS, memberOf(calendar, user, role))

/** The rows of a direct delete: the most that it takes, and one more. */
const MOST = MOST_ROWS_DELETED_AT_ONCE
const LARGE = MOST + 1

/** `count` events by writes of the owner, each write with a size that the package promises. */
async function fill(
    owner: SignedInClient,
    calendar: { id: string },
    count: number,
    values: Row = {}
) {
    const events = Array.from({ length: count }, () => eventIn(calendar, values))
    for (let at = 0; at < events.length; at += MOST_PRIVATE_EVENTS_IN_A_WRITE) {
        const ops: WriteOp[] = events
            .slice(at, at + MOST_PRIVATE_EVENTS_IN_A_WRITE)
            .map(row => ({ op: 'insert', collection: EVENTS, row }))
        await owner.connection.write(ops)
    }
    return events
}

async function newCalendar(owner: SignedInClient, values: Row = {}) {
    return insert(owner, CALENDARS, calendarOf(owner, values))
}

const countOf = (table: string, calendar: { id: string }) =>
    withDatabase(database =>
        Number(
            database
                .prepare(`SELECT count(*) AS total FROM ${table} WHERE calendar = ?`)
                .get(calendar.id)?.total
        )
    )
const eventsOf = (calendar: { id: string }) => countOf('calendar_events', calendar)

const calendarRow = (calendar: { id: string }) => server.records.get(CALENDARS, calendar.id)

/** The delete of this event fails, so the job stops at the part that holds it. */
function stopAt(event: { id: string }) {
    withDatabase(database =>
        database.exec(
            `DROP TRIGGER IF EXISTS stop_part;
            CREATE TRIGGER stop_part BEFORE DELETE ON calendar_events WHEN old.id = '${event.id}'
            BEGIN SELECT RAISE(ABORT, '${STOP}'); END`
        )
    )
}
const goOn = () => withDatabase(database => database.exec('DROP TRIGGER IF EXISTS stop_part'))
const lastById = <T extends { id: string }>(events: T[]) =>
    events.toSorted((a, b) => (a.id < b.id ? -1 : 1)).at(-1) ?? expect.fail('no event')

const deleteJobs = async () => (await server.jobs.list()).jobs.filter(job => job.name === JOB)

const auditOf = (id: string, verb: string) =>
    withDatabase(database =>
        database
            .prepare('SELECT * FROM core_audit_logs WHERE resource_id = ? AND verb = ?')
            .all(id, verb)
    )

describe('the personal calendar', () => {
    test('a new user gets one, with the name or the email and the color', async () => {
        for (const role of ['member', 'owner', 'admin'] as const) {
            const user = await newUser(role)
            const name = String((await server.records.get('users', user.id))?.name)
            const calendar = await personalOf(user)
            expect(calendar).toMatchObject({
                owner: user.id,
                name: name.trim() || (await emailOf(server, user)),
                color: '#3b82f6',
            })
            expect(await openCalendars(user)).toEqual({ id: calendar?.id })
            expect(await rows(user, CALENDARS)).toHaveLength(1)
        }
    })

    test('two calls at one time make one calendar', async () => {
        const member = await newUser()
        await server.records.delete(CALENDARS, String((await personalOf(member))?.id))
        const [first, second] = await Promise.all([openCalendars(member), openCalendars(member)])
        expect(second).toEqual(first)
        expect(await rows(member, CALENDARS)).toHaveLength(1)
    })

    test('a guest gets none, also with the access to the package', async () => {
        const guest = await newUser('guest')
        // A read: with no row, the rules answer it
        expect(await openCalendars(guest)).toEqual({ id: null })
        await setAccess(guest, 'full')
        expect(await openCalendars(guest)).toEqual({ id: null })
        expect(await rows(guest, CALENDARS)).toEqual([])
    })

    test('read-only access gives the calendar that is there, and makes none', async () => {
        const member = await newUser()
        const calendar = await personalOf(member)
        await setAccess(member, 'readonly')
        expect(await openCalendars(member)).toEqual({ id: calendar?.id })
        await server.records.delete(CALENDARS, String(calendar?.id))
        expect(await openCalendars(member)).toEqual({ id: null })
    })

    test('the call takes no input', async () => {
        const member = await newUser()
        const input = { id: 'x' } as unknown as null
        await expect(member.connection.call('calendar.openCalendars', input)).rejects.toMatchObject(
            refused('bad_arguments')
        )
    })

    test('nobody deletes it: not a write, not the function, also with many events', async () => {
        const member = await newUser()
        const calendar = { id: String((await personalOf(member))?.id) }
        await expect(remove(member, CALENDARS, calendar.id)).rejects.toMatchObject(personal)
        await expect(deleteCalendar(member, calendar)).rejects.toMatchObject(personal)
        await fill(member, calendar, LARGE)
        await expect(remove(member, CALENDARS, calendar.id)).rejects.toMatchObject(personal)
        await expect(deleteCalendar(member, calendar)).rejects.toMatchObject(personal)
        expect(await calendarRow(calendar)).toMatchObject({ is_deleting: false })
        expect(eventsOf(calendar)).toBe(LARGE)
    })

    test('it cannot be given to another person', async () => {
        const member = await newUser()
        const other = await newUser()
        const calendar = { id: String((await personalOf(member))?.id) }
        await join(member, calendar, other, 'manager')
        await expect(give(member, calendar, other)).rejects.toMatchObject(personal)
    })
})

describe('the owner gives the calendar away', () => {
    test('the new owner has it, and the old owner is a manager with the old color', async () => {
        const owner = await newUser()
        const heir = await newUser()
        const calendar = await newCalendar(owner, { color: '#111111' })
        const membership = await join(owner, calendar, heir, 'viewer')
        await update(heir, MEMBERS, membership.id, { color: '#222222' })
        await give(owner, calendar, heir)
        expect(await calendarRow(calendar)).toMatchObject({ owner: heir.id, color: '#222222' })
        expect(await rows(heir, MEMBERS)).toEqual([
            expect.objectContaining({ user: owner.id, role: 'manager', color: '#111111' }),
        ])
        await expect(give(owner, calendar, heir)).rejects.toMatchObject(refused('not_owner'))
        await expect(remove(owner, CALENDARS, calendar.id)).rejects.toMatchObject(denied)
    })

    test('a private event: the viewer who becomes owner reads the event and no copy', async () => {
        const owner = await newUser()
        const heir = await newUser()
        const calendar = await newCalendar(owner)
        await join(owner, calendar, heir, 'viewer')
        const event = await insert(
            owner,
            EVENTS,
            eventIn(calendar, { title: 'Secret', visibility: 'private' })
        )
        const guest = await insert(owner, GUESTS, guestOf(event, 'ann@example.test'))
        const before = await rows(heir, EVENTS)
        expect(before).toEqual([expect.objectContaining({ busy_for: event.id, title: 'Busy' })])
        expect(await ids(heir, GUESTS)).toEqual([])

        await give(owner, calendar, heir)
        expect(await ids(heir, EVENTS)).toEqual([event.id])
        expect(await stored(heir, EVENTS, event.id)).toMatchObject({ title: 'Secret' })
        expect(await ids(heir, GUESTS)).toEqual([guest.id])
        // The old owner is a manager, and the copy stays for the other viewers
        expect(await ids(owner, EVENTS)).toEqual([event.id])
        expect(eventsOf(calendar)).toBe(2)
    })

    test('each other person is refused', async () => {
        const owner = await newUser()
        const calendar = await newCalendar(owner)
        const heir = await newUser()
        await join(owner, calendar, heir, 'viewer')
        for (const role of ['manager', 'editor', 'viewer'] as const) {
            const member = await newUser()
            await join(owner, calendar, member, role)
            await expect(give(member, calendar, heir)).rejects.toMatchObject(refused('not_owner'))
        }
        for (const person of [await newUser(), admin, await newUser('admin')]) {
            await expect(give(person, calendar, heir)).rejects.toMatchObject(refused('no_calendar'))
        }
        await setAccess(owner, 'readonly')
        await expect(give(owner, calendar, heir)).rejects.toMatchObject(
            refused('package_read_only')
        )
        expect(await calendarRow(calendar)).toMatchObject({ owner: owner.id })
    })

    test('the new owner is a member, not disabled and not a guest', async () => {
        const owner = await newUser()
        const calendar = await newCalendar(owner)
        const stranger = await newUser()
        const guest = await newUser('guest')
        const off = await newUser()
        await join(owner, calendar, guest, 'viewer')
        await join(owner, calendar, off, 'viewer')
        const disabled = await admin.fetch(`/api/auth/admin/users/${off.id}`, {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ disabled: true }),
        })
        expect(disabled.status).toBe(200)
        await expect(give(owner, calendar, stranger)).rejects.toMatchObject(refused('not_member'))
        await expect(give(owner, calendar, owner)).rejects.toMatchObject(refused('already_owner'))
        await expect(give(owner, calendar, guest)).rejects.toMatchObject(refused('guest_owner'))
        await expect(give(owner, calendar, off)).rejects.toMatchObject(refused('disabled_user'))
        const wrong = { calendar: calendar.id } as unknown as { calendar: string; user: string }
        await expect(owner.connection.call('calendar.giveCalendar', wrong)).rejects.toMatchObject(
            refused('bad_arguments')
        )
        expect(await calendarRow(calendar)).toMatchObject({ owner: owner.id })
    })

    test('the new owner needs full access to the package', async () => {
        const owner = await newUser()
        const calendar = await newCalendar(owner)
        for (const access of ['readonly', 'none']) {
            const heir = await newUser()
            await join(owner, calendar, heir, 'viewer')
            await setAccess(heir, access)
            await expect(give(owner, calendar, heir)).rejects.toMatchObject({
                ...refused('new_owner_no_access'),
                message:
                    'This person does not have full access to Calendar. An admin can change the access.',
            })
        }
        expect(await calendarRow(calendar)).toMatchObject({ owner: owner.id })
        expect(countOf('calendar_members', calendar)).toBe(2)
    })

    test('of two calls at one time, one wins', async () => {
        const owner = await newUser()
        const calendar = await newCalendar(owner)
        const first = await newUser()
        const second = await newUser()
        await join(owner, calendar, first, 'editor')
        await join(owner, calendar, second, 'editor')
        const results = await Promise.allSettled([
            give(owner, calendar, first),
            give(owner, calendar, second),
        ])
        const lost = results.filter(result => result.status === 'rejected')
        expect(lost).toHaveLength(1)
        expect(lost[0]?.reason).toMatchObject(refused('not_owner'))
        const winner = results[0].status === 'fulfilled' ? first : second
        expect(await calendarRow(calendar)).toMatchObject({ owner: winner.id })
        expect(countOf('calendar_members', calendar)).toBe(2)
    })
})

describe('a direct delete', () => {
    test('the most rows go, and one more row stays', async () => {
        const owner = await newUser()
        const small = await newCalendar(owner)
        await fill(owner, small, MOST)
        await remove(owner, CALENDARS, small.id)
        expect(await calendarRow(small)).toBeNull()
        expect(eventsOf(small)).toBe(0)

        const large = await newCalendar(owner)
        await fill(owner, large, LARGE)
        await expect(remove(owner, CALENDARS, large.id)).rejects.toMatchObject(tooLarge)
        expect(eventsOf(large)).toBe(LARGE)
    })

    test('guest rows count with the event rows', async () => {
        const owner = await newUser()
        for (const [count, isRefused] of [
            [MOST - 3, false],
            [MOST - 2, true],
        ] as const) {
            const calendar = await newCalendar(owner)
            const [first, second, third] = await fill(owner, calendar, 3)
            for (const event of [first, second, third]) {
                await insert(owner, GUESTS, guestOf(event ?? expect.fail(), 'ann@example.test'))
            }
            const ops: WriteOp[] = Array.from({ length: count - 3 }, (_, index) => ({
                op: 'insert',
                collection: GUESTS,
                row: guestOf(first ?? expect.fail(), `guest-${index}@example.test`),
            }))
            for (let at = 0; at < ops.length; at += 50) {
                await owner.connection.write(ops.slice(at, at + 50))
            }
            expect(eventsOf(calendar) + countOf('calendar_guests', calendar)).toBe(3 + count)
            if (!isRefused) {
                expect(await deleteCalendar(owner, calendar)).toEqual({ state: 'deleted' })
                continue
            }
            await expect(remove(owner, CALENDARS, calendar.id)).rejects.toMatchObject(tooLarge)
            expect(await deleteCalendar(owner, calendar)).toEqual({ state: 'deleting' })
            await settleJobs(server)
            expect(await calendarRow(calendar)).toBeNull()
        }
    })

    test('busy copies count', async () => {
        const owner = await newUser()
        const calendar = await newCalendar(owner)
        await fill(owner, calendar, MOST / 2 + 1, { visibility: 'private' })
        expect(eventsOf(calendar)).toBe(MOST + 2)
        await expect(remove(owner, CALENDARS, calendar.id)).rejects.toMatchObject(tooLarge)
    })
})

describe('the function that deletes', () => {
    test('the most rows go at once', async () => {
        const owner = await newUser()
        for (const [count, values] of [
            [MOST, {}],
            [MOST / 2, { visibility: 'private' }],
        ] as const) {
            const calendar = await newCalendar(owner)
            await fill(owner, calendar, count, values)
            expect(await deleteCalendar(owner, calendar)).toEqual({ state: 'deleted' })
            expect(await calendarRow(calendar)).toBeNull()
            expect(eventsOf(calendar)).toBe(0)
            expect(auditOf(calendar.id, 'deleted')).toEqual([
                expect.objectContaining({ actor: owner.id }),
            ])
        }
    })

    test('one row more goes by a job', async () => {
        const owner = await newUser()
        const calendar = await newCalendar(owner)
        await fill(owner, calendar, LARGE)
        expect(await deleteCalendar(owner, calendar)).toEqual({ state: 'deleting' })
        await settleJobs(server)
        expect(await calendarRow(calendar)).toBeNull()
        expect(eventsOf(calendar)).toBe(0)
    })

    test('each delete of a calendar has its own entry', async () => {
        const owner = await newUser()
        const calendar = await newCalendar(owner)
        for (const entries of [1, 2]) {
            if (entries > 1) await newCalendar(owner, { id: calendar.id })
            await fill(owner, calendar, LARGE)
            expect(await deleteCalendar(owner, calendar)).toEqual({ state: 'deleting' })
            await settleJobs(server)
            expect(await calendarRow(calendar)).toBeNull()
            expect(auditOf(calendar.id, 'deleted')).toHaveLength(entries)
        }
    })

    test('a second run of the same job writes no second entry', async () => {
        const owner = await newUser()
        const calendar = await newCalendar(owner)
        await fill(owner, calendar, LARGE)
        // As a server that stops after the work of a run and before it takes the job away: the same job is there one
        // more time
        withDatabase(database => {
            const columns = database
                .prepare('PRAGMA table_info(_jobs)')
                .all()
                .map(column => String(column.name))
            const values = columns.map(name => (name === 'state' ? "'waiting'" : `old.${name}`))
            database.exec(
                `CREATE TABLE second_run (job TEXT);
                CREATE TRIGGER run_again AFTER DELETE ON _jobs
                WHEN old.name = '${JOB}' AND NOT EXISTS (SELECT 1 FROM second_run)
                BEGIN
                    INSERT INTO second_run VALUES (old.id);
                    INSERT INTO _jobs (${columns.join()}) VALUES (${values.join()});
                END`
            )
        })
        onTestFinished(() =>
            withDatabase(database => database.exec('DROP TRIGGER run_again; DROP TABLE second_run'))
        )
        await deleteCalendar(owner, calendar)
        await settleJobs(server)

        const again = withDatabase(database => database.prepare('SELECT * FROM second_run').all())
        expect(again).toHaveLength(1)
        expect(await deleteJobs()).toEqual([])
        expect(await calendarRow(calendar)).toBeNull()
        expect(auditOf(calendar.id, 'deleted')).toHaveLength(1)
    })

    // More than five parts of the job. More events prove nothing more, and take seconds on a busy machine
    test('300 events, also private ones with guests', async () => {
        const owner = await newUser()
        const member = await newUser()
        const calendar = await newCalendar(owner)
        await join(owner, calendar, member, 'viewer')
        const open = await fill(owner, calendar, 200)
        const closed = await fill(owner, calendar, 100, { visibility: 'private' })
        for (const event of [...open.slice(0, 5), ...closed.slice(0, 5)]) {
            await insert(owner, GUESTS, guestOf(event, 'ann@example.test'))
        }
        // Each private event has a busy copy
        expect(eventsOf(calendar)).toBe(400)
        expect(await deleteCalendar(owner, calendar)).toEqual({ state: 'deleting' })
        await settleJobs(server)
        expect(await calendarRow(calendar)).toBeNull()
        expect(eventsOf(calendar)).toBe(0)
        expect(countOf('calendar_guests', calendar)).toBe(0)
        // A job is no user for the log of the records, so it writes one entry for the calendar
        expect(auditOf(calendar.id, 'deleted')).toEqual([
            expect.objectContaining({ actor: owner.id }),
        ])
    })

    // Above the bound of a direct delete because of the guests, not of the events
    test('the job removes 12 events with 1,200 guest rows', async () => {
        const owner = await newUser()
        const calendar = await newCalendar(owner)
        const events = await fill(owner, calendar, 12)
        for (const event of events) {
            for (const part of [0, 1]) {
                await owner.connection.write(
                    Array.from({ length: 50 }, (_, index) => ({
                        op: 'insert' as const,
                        collection: GUESTS,
                        row: guestOf(event, `guest-${part}-${index}@example.test`),
                    }))
                )
            }
        }
        expect(countOf('calendar_guests', calendar)).toBe(1200)
        expect(await deleteCalendar(owner, calendar)).toEqual({ state: 'deleting' })
        await settleJobs(server)
        expect(await calendarRow(calendar)).toBeNull()
        expect(eventsOf(calendar)).toBe(0)
        expect(countOf('calendar_guests', calendar)).toBe(0)
    })

    test('the calendar says that it is being deleted, and takes no event', async () => {
        const owner = await newUser()
        const member = await newUser()
        const calendar = await newCalendar(owner)
        const other = await newCalendar(owner)
        const editor = await newUser()
        await join(owner, calendar, member, 'viewer')
        await join(owner, calendar, editor, 'editor')
        const events = await fill(owner, calendar, LARGE)
        const kept = lastById(events)
        stopAt(kept)
        await deleteCalendar(owner, calendar)
        await server.jobs.idle()

        for (const who of [owner, member, editor]) {
            expect(await stored(who, CALENDARS, calendar.id)).toMatchObject({ is_deleting: true })
        }
        const moved = await insert(owner, EVENTS, eventIn(other))
        for (const who of [owner, editor]) {
            await expect(insert(who, EVENTS, eventIn(calendar))).rejects.toMatchObject(denied)
        }
        await expect(
            update(owner, EVENTS, moved.id, { calendar: calendar.id })
        ).rejects.toMatchObject(denied)
        await expect(update(owner, EVENTS, kept.id, { title: 'No' })).rejects.toMatchObject(denied)
        await expect(update(owner, EVENTS, kept.id, { calendar: other.id })).rejects.toMatchObject(
            denied
        )
        await expect(
            update(owner, CALENDARS, calendar.id, { is_deleting: false })
        ).rejects.toMatchObject(denied)
        await expect(give(owner, calendar, editor)).rejects.toMatchObject(refused('being_deleted'))
        goOn()
        await settleJobs(server, { expected: () => true })
        expect(await calendarRow(calendar)).toBeNull()
    })

    test('a stop after the first part: the run again ends the work', async () => {
        const owner = await newUser()
        const calendar = await newCalendar(owner)
        const events = await fill(owner, calendar, 250)
        stopAt(lastById(events))
        await deleteCalendar(owner, calendar)
        await server.jobs.idle()
        const left = eventsOf(calendar)
        expect(left).toBeGreaterThan(0)
        expect(left).toBeLessThan(250)
        goOn()
        await settleJobs(server, { expected: () => true })
        expect(await calendarRow(calendar)).toBeNull()
        expect(eventsOf(calendar)).toBe(0)
    })

    test('two calls start one job', async () => {
        const owner = await newUser()
        const calendar = await newCalendar(owner)
        const events = await fill(owner, calendar, 450)
        stopAt(events.toSorted((a, b) => (a.id < b.id ? -1 : 1))[0] ?? expect.fail('no event'))
        await deleteCalendar(owner, calendar)
        await server.jobs.idle()
        expect(await deleteCalendar(owner, calendar)).toEqual({ state: 'deleting' })
        expect(await deleteJobs()).toHaveLength(1)
        goOn()
        await settleJobs(server, { expected: () => true })
        expect(await calendarRow(calendar)).toBeNull()
    })

    test('a job that ends with an error frees the calendar, and the owner can try again', async () => {
        const owner = await newUser()
        const calendar = await newCalendar(owner)
        const events = await fill(owner, calendar, 250)
        stopAt(lastById(events))
        await deleteCalendar(owner, calendar)
        await settleJobs(server, { expected: () => true })
        await server.jobs.drain({ withinMs: 3_600_000 })
        expect(await calendarRow(calendar)).toMatchObject({ is_deleting: false })
        expect(await deleteJobs()).toEqual([])
        expect(eventsOf(calendar)).toBeGreaterThan(0)
        goOn()
        await deleteCalendar(owner, calendar)
        await settleJobs(server, { expected: () => true })
        expect(await calendarRow(calendar)).toBeNull()
    })

    test('the job stops when the owner changes, or the caller loses the right', async () => {
        for (const change of ['owner', 'access', 'guest'] as const) {
            const owner = await newUser()
            const heir = await newUser()
            const calendar = await newCalendar(owner)
            const events = await fill(owner, calendar, 250)
            stopAt(lastById(events))
            await deleteCalendar(owner, calendar)
            await server.jobs.idle()
            const left = eventsOf(calendar)
            if (change === 'owner') {
                await server.records.update(CALENDARS, calendar.id, { owner: heir.id })
            } else if (change === 'access') {
                await setAccess(owner, 'readonly')
            } else {
                // Also with full access, a guest deletes no calendar
                await setAccess(owner, 'full')
                await server.records.update('users', owner.id, { role: 'guest' })
            }
            goOn()
            await settleJobs(server, { expected: () => true })
            expect(await calendarRow(calendar), change).toMatchObject({ is_deleting: false })
            expect(eventsOf(calendar), change).toBe(left)
        }
    })

    test('the owner deletes a large subscribed calendar', async () => {
        const owner = await newUser()
        const calendar = await newCalendar(owner)
        const [first] = await fill(owner, calendar, LARGE)
        await insert(owner, GUESTS, guestOf(first ?? expect.fail(), 'ann@example.test'))
        await server.records.update(CALENDARS, calendar.id, { is_subscribed: true })
        expect(await deleteCalendar(owner, calendar)).toEqual({ state: 'deleting' })
        await settleJobs(server)
        expect(await calendarRow(calendar)).toBeNull()
    })

    test('each other person is refused, for a small and a large calendar', async () => {
        const owner = await newUser()
        for (const count of [1, LARGE]) {
            const calendar = await newCalendar(owner)
            await fill(owner, calendar, count)
            for (const role of ['manager', 'editor', 'viewer'] as const) {
                const member = await newUser()
                await join(owner, calendar, member, role)
                await expect(deleteCalendar(member, calendar)).rejects.toMatchObject(
                    refused('not_owner')
                )
            }
            for (const person of [await newUser(), admin, await newUser('admin')]) {
                await expect(deleteCalendar(person, calendar)).rejects.toMatchObject(
                    refused('no_calendar')
                )
            }
            expect(await calendarRow(calendar)).toMatchObject({ is_deleting: false })
        }
        const calendar = await newCalendar(owner)
        await setAccess(owner, 'readonly')
        await expect(deleteCalendar(owner, calendar)).rejects.toMatchObject(
            refused('package_read_only')
        )
        const wrong = {} as unknown as { calendar: string }
        await expect(owner.connection.call('calendar.deleteCalendar', wrong)).rejects.toMatchObject(
            refused('bad_arguments')
        )
        expect(await calendarRow(calendar)).not.toBeNull()
    })
})

describe('a delete that does not complete', () => {
    const storedNotices = (user: { id: string }) =>
        withDatabase(database =>
            database
                .prepare('SELECT * FROM core_notifications WHERE user = ? AND type = ?')
                .all(user.id, 'calendar_delete_stopped')
        )

    /** After each job, also the later attempts of one that failed. */
    const noticesOf = async (user: { id: string }) => {
        await settleJobs(server, { expected: () => true })
        return storedNotices(user)
    }

    /** A delete of which the first part is done, and the next one fails until `goOn`. */
    async function stoppedDelete(owner: SignedInClient, name: string) {
        const calendar = await newCalendar(owner, { name })
        stopAt(lastById(await fill(owner, calendar, 250)))
        await deleteCalendar(owner, calendar)
        await server.jobs.idle()
        return calendar
    }

    test('the last attempt frees the calendar and tells the person one time', async () => {
        const owner = await newUser()
        const calendar = await stoppedDelete(owner, 'Old plans')
        // The job waits for its next attempt
        expect(storedNotices(owner)).toEqual([])
        await server.jobs.drain({ withinMs: 3_600_000 })
        expect(await calendarRow(calendar)).toMatchObject({ is_deleting: false })
        expect(await noticesOf(owner)).toEqual([
            expect.objectContaining({
                title: 'Calendar not deleted: Old plans',
                body: 'The delete did not complete. Some events can be gone. Try again, or ask an administrator.',
                path: '/a/calendar',
                record_collection: CALENDARS,
                record_id: calendar.id,
            }),
        ])
    })

    test('a person who lost the right to delete is told', async () => {
        const owner = await newUser()
        const calendar = await stoppedDelete(owner, 'Kept')
        await setAccess(owner, 'readonly')
        goOn()
        expect(await noticesOf(owner)).toHaveLength(1)
        expect(await calendarRow(calendar)).toMatchObject({ is_deleting: false })
    })

    test('a person with no access to the package hears nothing', async () => {
        const owner = await newUser()
        const calendar = await stoppedDelete(owner, 'Hidden')
        await setAccess(owner, 'none')
        goOn()
        expect(await noticesOf(owner)).toEqual([])
        expect(await calendarRow(calendar)).toMatchObject({ is_deleting: false })
    })

    test('a delete that completes tells nobody', async () => {
        const owner = await newUser()
        const calendar = await newCalendar(owner)
        await fill(owner, calendar, LARGE)
        await deleteCalendar(owner, calendar)
        expect(await noticesOf(owner)).toEqual([])
        expect(await calendarRow(calendar)).toBeNull()
    })
})
