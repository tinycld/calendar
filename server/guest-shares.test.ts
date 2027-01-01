// A guest of the organization with no level (`shared`) uses what a member shared, with the role of that share. The guest
// makes no calendar and no member, and is never a Manager. CalDAV is in `caldav.test.ts`, the action of a rule in
// `automation.test.ts`, the removal of a person in `offboard.test.ts`
import { newId, type Row } from '@ferrobase/client'
import {
    denied,
    insert,
    remove,
    rows,
    type SignedInClient,
    settleJobs,
    startCoreServer,
    startWithJobs,
    type TestServer,
    testClients,
    update,
} from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import {
    CALENDARS,
    calendarOf,
    EVENTS,
    emailOf,
    eventIn,
    FEEDS,
    GUESTS,
    guestOf,
    ids,
    invite,
    MEMBERS,
    memberOf,
    type Role,
    team,
} from '../tests/server-helpers'

const noAccess = { code: 'rejected', reason: 'package_no_access' }
const readOnly = { code: 'rejected', reason: 'package_read_only' }
const guestManager = { code: 'rejected', reason: 'guest_manager' }

let server: TestServer
let clients: ReturnType<typeof testClients>
let admin: SignedInClient

beforeAll(async () => {
    server = await startWithJobs(() => startCoreServer())
    clients = testClients(server)
    admin = await clients.signIn('owner')
})

afterAll(async () => {
    clients?.close()
    await server?.stop()
})

async function newGuest() {
    const guest = await clients.signIn('guest')
    await settleJobs(server)
    return guest
}

const setAccess = (user: { id: string }, access: 'full' | 'readonly' | 'none') =>
    insert(admin, 'core/org_pkg_access', { id: newId(), user: user.id, pkg: 'calendar', access })

const demote = (user: { id: string }) => server.records.update('users', user.id, { role: 'guest' })

const stored = async (address: string, id: string) => server.records.get(address, id)

/** A calendar of another person that is shared with the guest, with one event. */
async function share(guest: SignedInClient, role: Role, values: Row = {}) {
    const world = await team(clients)
    const membership = newId()
    // Full authority: the rules let no user write the calendar of a feed
    if (Object.keys(values).length > 0) {
        await server.records.update(CALENDARS, world.calendar.id, values)
    }
    await server.records.create(MEMBERS, {
        ...memberOf(world.calendar, guest, role),
        id: membership,
    })
    return { ...world, membership }
}

/** As `share`, for an old row `manager`: a member who is a guest now. */
async function oldManager() {
    const who = await clients.signIn('member')
    await settleJobs(server)
    const world = await share(who, 'manager')
    await demote(who)
    return { who, ...world }
}

/** A guest with this role: `manager` is an old row of a member who is a guest now. */
async function asRole(role: 'editor' | 'manager') {
    if (role === 'manager') return oldManager()
    const who = await newGuest()
    return { who, ...(await share(who, role)) }
}

type World = Awaited<ReturnType<typeof share>>

const change = (who: SignedInClient, id: string) => update(who, EVENTS, id, { title: 'Moved' })

/** Each write of an event of a shared calendar fails, and nothing changes. */
async function writesNoEvent(guest: SignedInClient, world: World, refusal: object) {
    await expect(insert(guest, EVENTS, eventIn(world.calendar))).rejects.toMatchObject(refusal)
    await expect(change(guest, world.event.id)).rejects.toMatchObject(refusal)
    await expect(remove(guest, EVENTS, world.event.id)).rejects.toMatchObject(refusal)
    expect(await stored(EVENTS, world.event.id)).toMatchObject({ title: 'Plan' })
}

describe('the events', () => {
    test('a guest with no share writes none', async () => {
        const guest = await newGuest()
        const world = await team(clients)
        await writesNoEvent(guest, { ...world, membership: '' }, noAccess)
    })

    test('a viewer writes none', async () => {
        const guest = await newGuest()
        await writesNoEvent(guest, await share(guest, 'viewer'), noAccess)
    })

    test.each(['editor', 'manager'] as const)('an %s makes, changes and deletes', async role => {
        const { who, ...world } = await asRole(role)
        const made = await insert(who, EVENTS, eventIn(world.calendar))
        await change(who, made.id)
        expect(await stored(EVENTS, made.id)).toMatchObject({ title: 'Moved', created_by: who.id })
        await remove(who, EVENTS, made.id)
        await remove(who, EVENTS, world.event.id)
        expect(await stored(EVENTS, world.event.id)).toBeNull()
    })

    test('an editor of a subscribed calendar writes none', async () => {
        const guest = await newGuest()
        const world = await share(guest, 'editor', { is_subscribed: true })
        await writesNoEvent(guest, world, noAccess)
    })

    test('a calendar that is being deleted takes none from an editor', async () => {
        const guest = await newGuest()
        const world = await share(guest, 'editor', { is_deleting: true })
        await expect(insert(guest, EVENTS, eventIn(world.calendar))).rejects.toMatchObject(denied)
    })

    test('a move stays between the calendars where the guest is an editor', async () => {
        const guest = await newGuest()
        const first = await share(guest, 'editor')
        const second = await share(guest, 'editor')
        const seen = await share(guest, 'viewer')
        const other = await team(clients)
        const move = (id: string, calendar: string) => update(guest, EVENTS, id, { calendar })
        for (const to of [seen.calendar.id, other.calendar.id]) {
            await expect(move(first.event.id, to)).rejects.toMatchObject(noAccess)
        }
        await expect(move(seen.event.id, first.calendar.id)).rejects.toMatchObject(noAccess)
        await expect(move(other.event.id, first.calendar.id)).rejects.toMatchObject(noAccess)
        await move(first.event.id, second.calendar.id)
        expect(await stored(EVENTS, first.event.id)).toMatchObject({
            calendar: second.calendar.id,
        })
    })

    test('no calendar and an event in it in one write', async () => {
        const guest = await newGuest()
        const calendar = calendarOf(guest)
        await expect(
            guest.connection.write([
                { op: 'insert', collection: CALENDARS, row: calendar },
                { op: 'insert', collection: EVENTS, row: eventIn(calendar) },
            ])
        ).rejects.toMatchObject(noAccess)
        expect(await stored(CALENDARS, calendar.id)).toBeNull()
    })

    test('the next write is refused when the share ends or becomes viewer', async () => {
        const guest = await newGuest()
        const world = await share(guest, 'editor')
        await change(guest, world.event.id)
        await update(world.owner, MEMBERS, world.membership, { role: 'viewer' })
        await expect(change(guest, world.event.id)).rejects.toMatchObject(noAccess)
        await update(world.owner, MEMBERS, world.membership, { role: 'editor' })
        await change(guest, world.event.id)
        await remove(world.owner, MEMBERS, world.membership)
        await expect(change(guest, world.event.id)).rejects.toMatchObject(noAccess)
    })
})

test('a row with no calendar is refused as one with no share, with no error of the server', async () => {
    const guest = await newGuest()
    const { calendar, event } = await share(guest, 'editor')
    const { calendar: _ofEvent, ...bareEvent } = eventIn(calendar)
    const { calendar: _ofGuest, ...bareGuest } = guestOf(event, 'ann@example.test')
    await expect(insert(guest, EVENTS, bareEvent)).rejects.toMatchObject(noAccess)
    await expect(insert(guest, GUESTS, bareGuest)).rejects.toMatchObject(noAccess)
})

describe('the invited persons', () => {
    test('an editor adds and removes them', async () => {
        const guest = await newGuest()
        const { event } = await share(guest, 'editor')
        const person = await insert(guest, GUESTS, guestOf(event, 'ann@example.test'))
        expect(await stored(GUESTS, person.id)).toMatchObject({ email: 'ann@example.test' })
        await remove(guest, GUESTS, person.id)
        expect(await stored(GUESTS, person.id)).toBeNull()
    })

    test('a viewer and a person with no share add and remove none', async () => {
        const guest = await newGuest()
        const seen = await share(guest, 'viewer')
        const other = await team(clients)
        for (const { event, owner } of [seen, other]) {
            const person = await insert(owner, GUESTS, guestOf(event, 'ann@example.test'))
            await expect(
                insert(guest, GUESTS, guestOf(event, 'bo@example.test'))
            ).rejects.toMatchObject(noAccess)
            await expect(remove(guest, GUESTS, person.id)).rejects.toMatchObject(noAccess)
            await expect(
                update(guest, GUESTS, person.id, { answer: 'declined' })
            ).rejects.toMatchObject(noAccess)
        }
    })

    test('an editor invites no one to an event of another calendar, and moves no row there', async () => {
        const guest = await newGuest()
        const world = await share(guest, 'editor')
        const other = await team(clients)
        const crossed = { id: other.event.id, calendar: world.calendar.id }
        await expect(
            insert(guest, GUESTS, guestOf(crossed, 'ann@example.test'))
        ).rejects.toMatchObject(denied)
        await expect(
            insert(guest, GUESTS, guestOf(other.event, 'ann@example.test'))
        ).rejects.toMatchObject(noAccess)
        const person = await insert(guest, GUESTS, guestOf(world.event, 'ann@example.test'))
        await expect(
            update(guest, GUESTS, person.id, {
                event: other.event.id,
                calendar: other.calendar.id,
            })
        ).rejects.toMatchObject(noAccess)
        await expect(
            update(guest, GUESTS, person.id, { event: other.event.id })
        ).rejects.toMatchObject(denied)
        await expect(
            update(guest, GUESTS, person.id, { calendar: other.calendar.id })
        ).rejects.toMatchObject(noAccess)
        expect(await stored(GUESTS, person.id)).toMatchObject({
            event: world.event.id,
            calendar: world.calendar.id,
        })
    })

    test('an editor of a subscribed calendar adds none', async () => {
        const guest = await newGuest()
        const { event } = await share(guest, 'editor', { is_subscribed: true })
        await expect(
            insert(guest, GUESTS, guestOf(event, 'ann@example.test'))
        ).rejects.toMatchObject(noAccess)
    })

    test.each(['no member', 'a viewer'])('an invited person who is %s answers', async kind => {
        const guest = await newGuest()
        const world = kind === 'a viewer' ? await share(guest, 'viewer') : await team(clients)
        const mine = await invite(server, world.event, guest)
        const theirs = await insert(world.owner, GUESTS, guestOf(world.event, 'ann@example.test'))
        await update(guest, GUESTS, mine.id, { answer: 'accepted' })
        expect(await stored(GUESTS, mine.id)).toMatchObject({ answer: 'accepted' })
        await expect(
            update(guest, GUESTS, theirs.id, { answer: 'declined' })
        ).rejects.toMatchObject(noAccess)
        await expect(change(guest, world.event.id)).rejects.toMatchObject(noAccess)
        await expect(remove(guest, GUESTS, mine.id)).rejects.toMatchObject(noAccess)
        const email = await emailOf(server, await newGuest())
        await expect(insert(guest, GUESTS, guestOf(world.event, email))).rejects.toMatchObject(
            noAccess
        )
    })
})

describe('the calendar', () => {
    test('no guest makes one', async () => {
        const guest = await newGuest()
        await expect(insert(guest, CALENDARS, calendarOf(guest))).rejects.toMatchObject(noAccess)
    })

    test.each(['editor', 'manager'] as const)('an %s changes and deletes none', async role => {
        const { who, calendar } = await asRole(role)
        const { id } = calendar
        await expect(update(who, CALENDARS, id, { name: 'Mine' })).rejects.toMatchObject(noAccess)
        await expect(remove(who, CALENDARS, id)).rejects.toMatchObject(noAccess)
    })

    test('a guest gets no personal one, and gives and deletes none', async () => {
        // A member who is a guest now still owns the calendars
        const who = await clients.signIn('member')
        await settleJobs(server)
        const calendar = await insert(who, CALENDARS, calendarOf(who))
        const member = await clients.signIn('member')
        await insert(who, MEMBERS, memberOf(calendar, member, 'viewer'))
        await demote(who)
        // A change of the role ends the socket, and a call does not wait for the next one
        const again = await clients.signInAgain(who)
        const call = (name: string, args: object) => again.connection.call(name, args)
        const refused = { code: 'rejected', reason: 'guest_owner' }
        await expect(
            call('calendar.giveCalendar', { calendar: calendar.id, user: member.id })
        ).rejects.toMatchObject(refused)
        await expect(
            call('calendar.deleteCalendar', { calendar: calendar.id })
        ).rejects.toMatchObject(refused)
        const guest = await newGuest()
        expect(await guest.connection.call('calendar.openCalendars', null)).toEqual({ id: null })
        expect((await rows(guest, CALENDARS)).length).toBe(0)
    })
})

/** A member with an own calendar and a row `manager` in one of another person, who then becomes a guest. */
async function demoted(level: 'full' | 'shared') {
    const member = await clients.signIn('member')
    await settleJobs(server)
    const own = await insert(member, CALENDARS, calendarOf(member, { name: 'Own' }))
    const theirs = await share(member, 'manager')
    const ownEvent = await insert(member, EVENTS, eventIn(own))
    const other = await clients.signIn('member')
    const inOwn = await insert(member, MEMBERS, memberOf(own, other, 'viewer'))
    const inTheirs = await theirs.join('viewer')
    for (const calendar of [own, theirs.calendar]) {
        await server.records.create(FEEDS, {
            id: newId(),
            calendar: calendar.id,
            url: 'https://example.test/a.ics',
        })
    }
    await demote(member)
    if (level === 'full') await setAccess(member, 'full')
    // A change of the role ends the socket
    const who = await clients.signInAgain(member)
    const calendars = [
        { calendar: own, event: ownEvent, other: other.id, membership: inOwn.id },
        {
            calendar: theirs.calendar,
            event: theirs.event,
            other: inTheirs.id,
            membership: inTheirs.membership,
        },
    ]
    return { who, calendars }
}

describe.each([
    ['full', denied],
    ['shared', noAccess],
] as const)('a member who became a guest, with the grant %s', (level, refusal) => {
    test('writes the events and invites in the own and in the managed calendar', async () => {
        const { who, calendars } = await demoted(level)
        for (const { calendar, event } of calendars) {
            const made = await insert(who, EVENTS, eventIn(calendar, { visibility: 'private' }))
            await change(who, event.id)
            const person = await insert(who, GUESTS, guestOf(made, 'ann@example.test'))
            await remove(who, GUESTS, person.id)
            await remove(who, EVENTS, made.id)
            expect(await stored(EVENTS, event.id)).toMatchObject({ title: 'Moved' })
        }
    })

    test('manages neither calendar, and reads no feed', async () => {
        const { who, calendars } = await demoted(level)
        const third = await clients.signIn('member')
        for (const { calendar, membership } of calendars) {
            const { id } = calendar
            for (const set of [{ name: 'Mine' }, { color: '#000000' }] as Row[]) {
                await expect(update(who, CALENDARS, id, set)).rejects.toMatchObject(refusal)
            }
            await expect(remove(who, CALENDARS, id)).rejects.toMatchObject(refusal)
            await expect(
                insert(who, MEMBERS, memberOf(calendar, third, 'viewer'))
            ).rejects.toMatchObject(refusal)
            await expect(
                update(who, MEMBERS, membership, { role: 'editor' })
            ).rejects.toMatchObject(refusal)
            await expect(remove(who, MEMBERS, membership)).rejects.toMatchObject(refusal)
            expect(await stored(MEMBERS, membership)).toMatchObject({ role: 'viewer' })
            expect(await stored(CALENDARS, id)).not.toMatchObject({ name: 'Mine' })
        }
        expect(await ids(who, FEEDS)).toEqual([])
    })

    test('neither gives nor deletes the own calendar', async () => {
        const { who, calendars } = await demoted(level)
        const [own] = calendars
        const calendar = own?.calendar.id
        const refused = { code: 'rejected', reason: 'guest_owner' }
        await expect(
            who.connection.call('calendar.giveCalendar', { calendar, user: own?.other })
        ).rejects.toMatchObject(refused)
        await expect(
            who.connection.call('calendar.deleteCalendar', { calendar })
        ).rejects.toMatchObject(refused)
        expect(await stored(CALENDARS, String(calendar))).toMatchObject({ owner: who.id })
    })
})

describe('the members', () => {
    test.each(['editor', 'manager'] as const)('an %s manages none', async role => {
        const { who, ...world } = await asRole(role)
        const other = await world.join('viewer')
        const third = await clients.signIn('member')
        for (const added of [who, third]) {
            await expect(
                insert(who, MEMBERS, memberOf(world.calendar, added, 'viewer'))
            ).rejects.toMatchObject(noAccess)
        }
        const sets: Row[] = [{ role: 'editor' }, { color: '#000000' }]
        for (const set of sets) {
            await expect(update(who, MEMBERS, other.membership, set)).rejects.toMatchObject(
                noAccess
            )
        }
        await expect(remove(who, MEMBERS, other.membership)).rejects.toMatchObject(noAccess)
        expect(await stored(MEMBERS, other.membership)).toMatchObject({ role: 'viewer' })
    })

    test('a guest changes the own color, and nothing else of the own row', async () => {
        const guest = await newGuest()
        const world = await share(guest, 'viewer')
        const second = await share(guest, 'editor')
        const other = await newGuest()
        await update(guest, MEMBERS, world.membership, { color: '#123123' })
        const color = '#000000'
        const sets: Row[] = [
            { role: 'editor' },
            { role: 'manager', color },
            { calendar: second.calendar.id, color },
            { user: other.id, color },
        ]
        for (const set of sets) {
            await expect(update(guest, MEMBERS, world.membership, set)).rejects.toMatchObject(
                noAccess
            )
        }
        expect(await stored(MEMBERS, world.membership)).toMatchObject({
            calendar: world.calendar.id,
            user: guest.id,
            role: 'viewer',
            color: '#123123',
        })
    })

    test('a guest leaves, and then reads and writes nothing of the calendar', async () => {
        const guest = await newGuest()
        const world = await share(guest, 'editor')
        await remove(guest, MEMBERS, world.membership)
        for (const address of [CALENDARS, MEMBERS, EVENTS]) {
            expect(await ids(guest, address), address).toEqual([])
        }
        await writesNoEvent(guest, world, noAccess)
        await expect(
            insert(guest, MEMBERS, memberOf(world.calendar, guest, 'viewer'))
        ).rejects.toMatchObject(noAccess)
    })
})

describe('a level of an admin', () => {
    async function ready(access: 'readonly' | 'none') {
        const guest = await newGuest()
        const world = await share(guest, 'editor')
        const mine = await invite(server, world.event, guest)
        await setAccess(guest, access)
        return { guest, world, mine }
    }

    test.each([
        ['readonly', readOnly],
        ['none', noAccess],
    ] as const)('%s: no write', async (access, refusal) => {
        const { guest, world, mine } = await ready(access)
        await writesNoEvent(guest, world, refusal)
        await expect(update(guest, GUESTS, mine.id, { answer: 'accepted' })).rejects.toMatchObject(
            refusal
        )
        await expect(
            insert(guest, GUESTS, guestOf(world.event, 'ann@example.test'))
        ).rejects.toMatchObject(refusal)
        await expect(
            update(guest, MEMBERS, world.membership, { color: '#000000' })
        ).rejects.toMatchObject(refusal)
        await expect(remove(guest, MEMBERS, world.membership)).rejects.toMatchObject(refusal)
    })

    test('none: no read', async () => {
        const { guest } = await ready('none')
        for (const address of [CALENDARS, MEMBERS, EVENTS, GUESTS]) {
            expect(await ids(guest, address), address).toEqual([])
        }
    })

    test('full: as a member with the role, and never a Manager', async () => {
        const { who, calendar, membership, owner } = await oldManager()
        await server.records.create(FEEDS, {
            id: newId(),
            calendar: calendar.id,
            url: 'https://example.test/a.ics',
        })
        await setAccess(who, 'full')
        await insert(who, EVENTS, eventIn(calendar))
        await expect(update(who, CALENDARS, calendar.id, { name: 'Mine' })).rejects.toMatchObject(
            denied
        )
        const third = await clients.signIn('member')
        await expect(
            insert(who, MEMBERS, memberOf(calendar, third, 'viewer'))
        ).rejects.toMatchObject(denied)
        const added = await insert(owner, MEMBERS, memberOf(calendar, third, 'viewer'))
        await expect(update(who, MEMBERS, added.id, { role: 'editor' })).rejects.toMatchObject(
            denied
        )
        await expect(remove(who, MEMBERS, added.id)).rejects.toMatchObject(denied)
        expect(await ids(who, FEEDS)).toEqual([])
        expect(await ids(owner, FEEDS)).toHaveLength(1)
        await update(who, MEMBERS, membership, { color: '#000000' })
        await remove(who, MEMBERS, membership)
    })

    test('a guest with no level reads no feed as an old manager', async () => {
        const { who, calendar } = await oldManager()
        await server.records.create(FEEDS, {
            id: newId(),
            calendar: calendar.id,
            url: 'https://example.test/a.ics',
        })
        expect(await ids(who, FEEDS)).toEqual([])
    })
})

describe('the role Manager', () => {
    test('a guest gets it from no one, also not from server code', async () => {
        const guest = await newGuest()
        const { owner, calendar, join } = await team(clients)
        const row = memberOf(calendar, guest, 'manager')
        await expect(insert(owner, MEMBERS, row)).rejects.toMatchObject(guestManager)
        const words = 'A guest cannot be a Manager.'
        await expect(server.records.create(MEMBERS, row)).rejects.toThrow(words)
        const added = await insert(owner, MEMBERS, memberOf(calendar, guest, 'editor'))
        const raise = { role: 'manager' }
        await expect(update(owner, MEMBERS, added.id, raise)).rejects.toMatchObject(guestManager)
        await expect(server.records.update(MEMBERS, added.id, raise)).rejects.toThrow(words)
        const manager = await join('manager')
        const second = await newGuest()
        await expect(
            server.records.update(MEMBERS, manager.membership, { user: second.id })
        ).rejects.toThrow(words)
        expect(await stored(MEMBERS, added.id)).toMatchObject({ role: 'editor' })
    })

    test('an old row of a guest still takes a change with no new role', async () => {
        const { membership, owner } = await oldManager()
        await server.records.update(MEMBERS, membership, { color: '#010101' })
        await update(owner, MEMBERS, membership, { role: 'editor' })
        expect(await stored(MEMBERS, membership)).toMatchObject({ role: 'editor' })
    })
})
