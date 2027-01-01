import { newId } from '@ferrobase/client'
import {
    insert,
    remove,
    rows,
    type SignedInClient,
    settleJobs,
    type TestServer,
    testClients,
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
