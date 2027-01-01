// A person whose level in Calendar is `none` reads nothing of the package, also not the own data: each read rule of the
// schema has the term `mayReadPackage`. A guest with no row reads what is shared with them. CalDAV is in `caldav.test.ts`,
// the notifications in `notify.test.ts` and `reminders.test.ts`
import { newId } from '@ferrobase/client'
import {
    insert,
    rows,
    type SignedInClient,
    settleJobs,
    type TestServer,
    testClients,
    update,
} from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import { type ServerWithDatabase, startWithDatabase } from '../tests/server-database'
import {
    CALENDARS,
    calendarOf,
    EVENTS,
    eventIn,
    FEEDS,
    GUESTS,
    guestOf,
    HOUR,
    held,
    ids,
    invite,
    MEMBERS,
    memberOf,
    REMINDERS,
    search,
    team,
} from '../tests/server-helpers'

const ALL = [CALENDARS, MEMBERS, EVENTS, GUESTS, FEEDS, REMINDERS] as const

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

const levelRows = new Map<string, string>()

async function setAccess(user: { id: string }, access: 'full' | 'readonly' | 'none') {
    const known = levelRows.get(user.id)
    if (known !== undefined) return update(admin, 'core/org_pkg_access', known, { access })
    const id = newId()
    await insert(admin, 'core/org_pkg_access', { id, user: user.id, pkg: 'calendar', access })
    levelRows.set(user.id, id)
}

async function signIn(role: 'owner' | 'admin' | 'member' | 'guest' = 'member') {
    const user = await clients.signIn(role)
    // The server makes the personal calendar after the create of the user
    await settleJobs(server)
    return user
}

const remindersStored = (event: { id: string }) =>
    withDatabase(database =>
        Number(
            database
                .prepare('SELECT count(*) AS rows FROM calendar_event_reminders WHERE event = ?')
                .get(event.id)?.rows
        )
    )

/** An event in the future with a reminder, so the server makes its row. */
const soon = (calendar: { id: string }) => {
    const start = (Math.floor(Date.now() / HOUR) + 24) * HOUR
    return eventIn(calendar, { title: 'Quillon', start, ends: start + HOUR, reminder_minutes: 10 })
}

/**
 * A calendar that the person owns, with an event, a reminder, a guest, a member and a feed, and a calendar of another
 * person where they are an editor.
 */
async function worldOf(me: SignedInClient) {
    const own = await insert(me, CALENDARS, calendarOf(me))
    const other = await signIn()
    await insert(me, MEMBERS, memberOf(own, other, 'viewer'))
    const event = await insert(me, EVENTS, soon(own))
    await insert(me, GUESTS, guestOf(event, 'ann@example.test'))
    await server.records.create(FEEDS, {
        id: newId(),
        calendar: own.id,
        url: 'https://example.test/a.ics',
    })
    const shared = await team(clients)
    await insert(shared.owner, MEMBERS, memberOf(shared.calendar, me, 'editor'))
    await invite(server, shared.event, me)
    await settleJobs(server)
    expect(remindersStored(event)).toBe(1)
    return { own, event, shared }
}

const idsByCollection = async (who: SignedInClient) =>
    Object.fromEntries(
        await Promise.all(ALL.map(async address => [address, await ids(who, address)]))
    ) as Record<(typeof ALL)[number], string[]>

const countsOf = async (who: SignedInClient) =>
    Object.fromEntries(
        Object.entries(await idsByCollection(who)).map(([address, found]) => [
            address,
            found.length,
        ])
    )

const NOTHING = Object.fromEntries(ALL.map(address => [address, 0]))

// A guest owns no calendar, so the guest is in the block below
describe('a member with the level none', () => {
    test('reads no row, also of the own data, and reads all again with full', async () => {
        const me = await signIn()
        const { shared } = await worldOf(me)
        const before = await idsByCollection(me)
        // No user reads a reminder row
        for (const address of ALL) {
            if (address !== REMINDERS) expect(before[address], address).not.toEqual([])
        }
        const live = await Promise.all(ALL.map(address => held(me, address)))
        const shown = () =>
            Object.fromEntries(ALL.map((address, i) => [address, [...live[i].keys()].sort()]))
        expect(shown()).toEqual(before)

        await setAccess(me, 'none')

        await vi.waitFor(() => expect(shown()).toEqual(Object.fromEntries(ALL.map(a => [a, []]))))
        expect(await countsOf(me)).toEqual(NOTHING)
        expect(await search(me, 'Quillon')).toEqual([])
        const one = `/api/ferrobase/v1/records/${CALENDARS}/${shared.calendar.id}`
        expect((await me.fetch(one)).status).toBe(404)

        await setAccess(me, 'full')

        await vi.waitFor(() => expect(shown()).toEqual(before))
    })
})

describe('a guest with no row', () => {
    async function invited() {
        const guest = await signIn('guest')
        const joined = await team(clients)
        await insert(joined.owner, MEMBERS, memberOf(joined.calendar, guest, 'viewer'))
        const asked = await team(clients)
        await invite(server, asked.event, guest)
        return { guest, events: [joined.event.id, asked.event.id].sort(), joined }
    }

    test('reads the calendar of a membership and the event of an invitation', async () => {
        const { guest, events, joined } = await invited()
        expect(await ids(guest, EVENTS)).toEqual(events)
        expect(await ids(guest, CALENDARS)).toEqual([joined.calendar.id])
        expect(await ids(guest, GUESTS)).toHaveLength(1)
        expect(await guest.connection.call('calendar.openCalendars', null)).toEqual({ id: null })
    })

    test('reads nothing with the row none', async () => {
        const { guest } = await invited()
        await setAccess(guest, 'none')
        expect(await countsOf(guest)).toEqual(NOTHING)
        expect(await guest.connection.call('calendar.openCalendars', null)).toEqual({ id: null })
    })
})

describe.each(['owner', 'admin'] as const)('an %s with the row none', role => {
    test('reads as the rules say', async () => {
        const me = await signIn(role)
        await worldOf(me)
        const before = await idsByCollection(me)
        expect(before[CALENDARS]).not.toEqual([])
        await setAccess(me, 'none')
        expect(await idsByCollection(me)).toEqual(before)
    })
})

test('a busy copy does not reach a person with the level none', async () => {
    const { owner, calendar, join } = await team(clients)
    await insert(owner, EVENTS, eventIn(calendar, { visibility: 'private' }))
    const viewer = await join('viewer')
    const copies = async () => (await rows(viewer, EVENTS)).filter(row => row.is_busy_copy)
    expect(await copies()).toHaveLength(1)

    await setAccess(viewer, 'none')

    expect(await rows(viewer, EVENTS)).toEqual([])
})

test('the calendar of a person with the level none is not given to another owner', async () => {
    const { owner, calendar, join } = await team(clients)
    const manager = await join('manager')
    await setAccess(owner, 'none')
    await expect(
        owner.connection.call('calendar.giveCalendar', { calendar: calendar.id, user: manager.id })
    ).rejects.toMatchObject({ code: 'rejected', reason: 'no_calendar' })
    await expect(
        owner.connection.call('calendar.deleteCalendar', { calendar: calendar.id })
    ).rejects.toMatchObject({ code: 'rejected', reason: 'no_calendar' })
    await expect(owner.connection.call('calendar.openCalendars', null)).rejects.toMatchObject({
        code: 'rejected',
        reason: 'package_no_access',
    })
    expect(await server.records.get(CALENDARS, calendar.id)).toMatchObject({ owner: owner.id })
})
