import { newId } from '@ferrobase/client'
import {
    insert,
    remove,
    rows,
    type SignedInClient,
    settleJobs,
    type TestServer,
    testClients,
    untilPasses,
} from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, describe, expect, onTestFinished, test } from 'vitest'
import { type ServerWithDatabase, startWithDatabase } from '../tests/server-database'
import {
    CALENDARS,
    calendarOf,
    EVENTS,
    emailOf,
    eventIn,
    GUESTS,
    guestOf,
    MEMBERS,
    memberOf,
    team,
} from '../tests/server-helpers'

const NOTIFICATIONS = 'core/notifications'

let server: TestServer
let withDatabase: ServerWithDatabase['withDatabase']
let clients: ReturnType<typeof testClients>

beforeAll(async () => {
    ;({ server, withDatabase } = await startWithDatabase())
    clients = testClients(server)
})

afterAll(async () => {
    clients?.close()
    await server?.stop()
})

const noticesOf = async (who: SignedInClient, type: string) => {
    await settleJobs(server)
    return (await rows(who, NOTIFICATIONS)).filter(row => row.type === type)
}

const guestFor = async (event: { id: string; calendar: string }, who: SignedInClient) =>
    guestOf(event, await emailOf(server, who), { user: who.id })

describe('a new member', () => {
    test('gets one notification with the name of the calendar and the role', async () => {
        const owner = await clients.signIn('member')
        const other = await clients.signIn('member')
        const calendar = await insert(owner, CALENDARS, calendarOf(owner, { name: 'Sales' }))
        await insert(owner, MEMBERS, memberOf(calendar, other, 'editor'))

        expect(await noticesOf(other, 'calendar_invite')).toEqual([
            expect.objectContaining({
                title: 'You were added to calendar: Sales',
                body: 'You now have editor access',
                path: '/a/calendar',
                record_collection: CALENDARS,
                record_id: calendar.id,
            }),
        ])
        expect(await noticesOf(owner, 'calendar_invite')).toEqual([])
    })

    test('who is removed loses the notification', async () => {
        const { owner, join } = await team(clients)
        const viewer = await join('viewer')
        expect(await noticesOf(viewer, 'calendar_invite')).toHaveLength(1)

        await remove(owner, MEMBERS, viewer.membership)
        expect(await noticesOf(viewer, 'calendar_invite')).toEqual([])
    })

    test('a change of the owner gives the old owner none', async () => {
        const { owner, calendar, join } = await team(clients)
        const manager = await join('manager')
        await owner.connection.call('calendar.giveCalendar', {
            calendar: calendar.id,
            user: manager.id,
        })
        expect(await noticesOf(owner, 'calendar_invite')).toEqual([])
    })

    test('the delete of the calendar takes the notifications away', async () => {
        const { owner, calendar, event, join } = await team(clients)
        const viewer = await join('viewer')
        await insert(owner, GUESTS, await guestFor(event, viewer))
        expect(await noticesOf(viewer, 'calendar_event_invite')).toHaveLength(1)

        await remove(owner, CALENDARS, calendar.id)
        expect(await noticesOf(viewer, 'calendar_invite')).toEqual([])
        expect(await noticesOf(viewer, 'calendar_event_invite')).toEqual([])
    })
})

/** `_jobs` drops a job that ends, so a trigger counts the withdraw jobs of core that come. */
function countWithdrawJobs() {
    withDatabase(database =>
        database.exec(`
            CREATE TABLE test_withdraws (name TEXT);
            CREATE TRIGGER test_withdraws AFTER INSERT ON _jobs WHEN new.name = 'calendar.notify.withdraw'
            BEGIN INSERT INTO test_withdraws VALUES (new.name); END;
        `)
    )
    onTestFinished(() =>
        withDatabase(database =>
            database.exec('DROP TRIGGER test_withdraws; DROP TABLE test_withdraws')
        )
    )
    return () =>
        Number(
            withDatabase(database =>
                database.prepare('SELECT count(*) AS total FROM test_withdraws').get()
            )?.total
        )
}

describe('a delete of many events', () => {
    const write = (who: SignedInClient, ids: string[]) =>
        who.connection.write(ids.map(id => ({ op: 'delete', collection: EVENTS, id })))

    const many = async (who: SignedInClient, calendar: { id: string }) => {
        const events = Array.from({ length: 40 }, () => eventIn(calendar))
        await who.connection.write(events.map(row => ({ op: 'insert', collection: EVENTS, row })))
        return events
    }

    test('makes no job of core for an event with no notification', async () => {
        const { owner, calendar } = await team(clients)
        const events = await many(owner, calendar)
        await settleJobs(server)
        const jobs = countWithdrawJobs()

        await write(
            owner,
            events.map(row => row.id)
        )
        await settleJobs(server)
        expect(jobs()).toBe(0)
    })

    test('makes one job for each event that has one', async () => {
        const { owner, calendar } = await team(clients)
        const other = await clients.signIn('member')
        const events = await many(owner, calendar)
        const [first, second] = events
        if (!first || !second) throw new Error('no events')
        await insert(owner, GUESTS, await guestFor(first, other))
        await insert(owner, GUESTS, await guestFor(second, other))
        expect(await noticesOf(other, 'calendar_event_invite')).toHaveLength(2)
        const jobs = countWithdrawJobs()

        await write(
            owner,
            events.map(row => row.id)
        )
        expect(await noticesOf(other, 'calendar_event_invite')).toEqual([])
        expect(jobs()).toBe(2)
    })
})

// The delete asks which events have a notification, so a delivery that waits then must find the event gone
test('a delivery that waits while its event is deleted writes nothing', async () => {
    const { owner, calendar, event } = await team(clients)
    const other = await clients.signIn('member')
    await settleJobs(server)
    const delivery = 'calendar.notify.deliver'
    withDatabase(database =>
        database.exec(`
            CREATE TRIGGER test_hold AFTER INSERT ON _jobs WHEN new.name = '${delivery}'
            BEGIN UPDATE _jobs SET run_at = run_at + 3600000 WHERE id = new.id; END;
        `)
    )
    const release = () =>
        withDatabase(database => {
            database.exec('DROP TRIGGER IF EXISTS test_hold')
            database.prepare('UPDATE _jobs SET run_at = ? WHERE name = ?').run(Date.now(), delivery)
        })
    onTestFinished(release)
    const waiting = (name: string) =>
        Number(
            withDatabase(database =>
                database.prepare('SELECT count(*) AS total FROM _jobs WHERE name = ?').get(name)
            )?.total
        )

    await insert(owner, GUESTS, await guestFor(event, other))
    await untilPasses(() => expect(waiting(delivery)).toBe(1))
    await remove(owner, EVENTS, event.id)
    await untilPasses(() => expect(waiting('calendar.withdraw')).toBe(0))
    expect(waiting(delivery)).toBe(1)

    release()
    // A job that comes wakes the server for the one that was held
    const next = await insert(owner, EVENTS, eventIn(calendar))
    await insert(owner, GUESTS, await guestFor(next, other))
    await untilPasses(() => expect(waiting(delivery)).toBe(0))
    // The held delivery is gone too, and only the one of the event that is there wrote a row
    expect((await noticesOf(other, 'calendar_event_invite')).map(row => row.record_id)).toEqual([
        next.id,
    ])
})

describe('a new guest', () => {
    test('with an account gets one invitation that opens the event', async () => {
        const { owner, event } = await team(clients)
        const other = await clients.signIn('member')
        await insert(owner, GUESTS, await guestFor(event, other))

        expect(await noticesOf(other, 'calendar_event_invite')).toEqual([
            expect.objectContaining({
                title: 'Invitation: Plan',
                body: 'You were added as a guest. Open the event to answer.',
                path: `/a/calendar?view=day&event=${event.id}&at=${event.start}`,
                record_collection: EVENTS,
                record_id: event.id,
            }),
        ])
    })

    test('of a private event gets one invitation, and none for the busy copy', async () => {
        const { owner, calendar, join } = await team(clients)
        const viewer = await join('viewer')
        const secret = await insert(owner, EVENTS, eventIn(calendar, { visibility: 'private' }))
        await insert(owner, GUESTS, await guestFor(secret, viewer))

        expect(await noticesOf(viewer, 'calendar_event_invite')).toEqual([
            expect.objectContaining({ record_id: secret.id }),
        ])
    })

    test('who is the creator gets none', async () => {
        const { owner, event } = await team(clients)
        await insert(owner, GUESTS, await guestFor(event, owner))
        expect(await noticesOf(owner, 'calendar_event_invite')).toEqual([])
    })

    test('with no account makes no notification', async () => {
        const { owner, event } = await team(clients)
        await insert(owner, GUESTS, guestOf(event, 'outside@example.test'))
        await settleJobs(server)
        const found = withDatabase(database =>
            database
                .prepare('SELECT count(*) AS rows FROM core_notifications WHERE record_id = ?')
                .get(event.id)
        )
        expect(Number(found?.rows)).toBe(0)
    })

    test('who is removed at once gets none', async () => {
        const { owner, event } = await team(clients)
        const other = await clients.signIn('member')
        const guest = await guestFor(event, other)
        await insert(owner, GUESTS, guest)
        await remove(owner, GUESTS, guest.id)
        expect(await noticesOf(other, 'calendar_event_invite')).toEqual([])
    })

    test('who is removed later loses the invitation', async () => {
        const { owner, event } = await team(clients)
        const other = await clients.signIn('member')
        const guest = await guestFor(event, other)
        await insert(owner, GUESTS, guest)
        expect(await noticesOf(other, 'calendar_event_invite')).toHaveLength(1)

        await remove(owner, GUESTS, guest.id)
        expect(await noticesOf(other, 'calendar_event_invite')).toEqual([])
    })

    test('loses the invitation when the event is deleted', async () => {
        const { owner, event } = await team(clients)
        const other = await clients.signIn('member')
        await insert(owner, GUESTS, await guestFor(event, other))
        expect(await noticesOf(other, 'calendar_event_invite')).toHaveLength(1)

        await remove(owner, EVENTS, event.id)
        expect(await noticesOf(other, 'calendar_event_invite')).toEqual([])
    })

    test('of a calendar that is being deleted gets none', async () => {
        const { calendar, event } = await team(clients)
        const other = await clients.signIn('member')
        await server.records.update(CALENDARS, calendar.id, { is_deleting: true })
        await server.records.create(GUESTS, await guestFor(event, other))
        expect(await noticesOf(other, 'calendar_event_invite')).toEqual([])
    })
})

// With no row a guest reads what is shared with them, so they hear of it
test('a guest with no row gets the notifications of a membership and of an invitation', async () => {
    const { owner, calendar, event } = await team(clients)
    const guest = await clients.signIn('guest')
    await insert(owner, MEMBERS, memberOf(calendar, guest, 'viewer'))
    await insert(owner, GUESTS, await guestFor(event, guest))

    expect(await noticesOf(guest, 'calendar_invite')).toHaveLength(1)
    expect(await noticesOf(guest, 'calendar_event_invite')).toHaveLength(1)
})

test('a person with the package level none gets no invitation', async () => {
    const admin = await clients.signIn('admin')
    const { owner, calendar, event } = await team(clients)
    const other = await clients.signIn('member')
    await insert(admin, 'core/org_pkg_access', {
        id: newId(),
        user: other.id,
        pkg: 'calendar',
        access: 'none',
    })
    await insert(owner, MEMBERS, memberOf(calendar, other, 'editor'))
    await insert(owner, GUESTS, await guestFor(event, other))
    await settleJobs(server)

    const found = withDatabase(database =>
        database
            .prepare('SELECT count(*) AS rows FROM core_notifications WHERE user = ?')
            .get(other.id)
    )
    expect(Number(found?.rows)).toBe(0)
})

test('a person who switched a type off gets none of it', async () => {
    const owner = await clients.signIn('member')
    const other = await clients.signIn('member')
    await insert(other, 'core/user_preferences', {
        id: newId(),
        user: other.id,
        app: 'notifications',
        name: 'off:calendar_invite',
        value: true,
    })
    const calendar = await insert(owner, CALENDARS, calendarOf(owner))
    await insert(owner, MEMBERS, memberOf(calendar, other, 'editor'))
    const event = await insert(owner, EVENTS, eventIn(calendar))
    await insert(owner, GUESTS, await guestFor(event, other))

    expect(await noticesOf(other, 'calendar_event_invite')).toHaveLength(1)
    expect(await noticesOf(other, 'calendar_invite')).toEqual([])
})
