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
    ids,
    invite,
    MEMBERS,
    memberOf,
    type Role,
    stored,
} from '../tests/server-helpers'

const LEAVER = 'Lee Leaver'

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

async function newUser(role: 'member' | 'guest' = 'member') {
    const user = await clients.signIn(role)
    await settleJobs(server)
    return user
}

const join = (owner: SignedInClient, calendar: { id: string }, user: SignedInClient, role: Role) =>
    insert(owner, MEMBERS, memberOf(calendar, user, role))

/** A leaver with a name, a personal calendar and a team calendar with one event. */
async function leaver() {
    const who = await newUser()
    const personal = (await rows(who, CALENDARS)).find(row => row.personal_for === who.id)
    const calendar = await insert(who, CALENDARS, calendarOf(who))
    const event = await insert(who, EVENTS, eventIn(calendar))
    await server.records.update('users', who.id, { name: LEAVER })
    return { who, calendar, event, personal: { id: String(personal?.id) } }
}

const row = (calendar: { id: string }) => server.records.get(CALENDARS, calendar.id)

const membersOf = (calendar: { id: string }) =>
    withDatabase(database =>
        database
            .prepare('SELECT user, role FROM calendar_members WHERE calendar = ? ORDER BY user')
            .all(calendar.id)
            .map(found => ({ user: String(found.user), role: String(found.role) }))
    )

/** With `transferTo`, the work of the removed person goes to that user. */
async function removeUser(who: SignedInClient, transferTo?: SignedInClient) {
    const query = transferTo === undefined ? '' : `?transferTo=${transferTo.id}`
    const answer = await admin.fetch(`/api/auth/admin/users/${who.id}${query}`, {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: '{}',
    })
    const body = await answer.json()
    await settleJobs(server)
    return { status: answer.status, body }
}

async function disable(who: SignedInClient) {
    const answer = await admin.fetch(`/api/auth/admin/users/${who.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ disabled: true }),
    })
    expect(answer.status).toBe(200)
}

async function selfDelete(who: SignedInClient) {
    const answer = await who.fetch('/api/auth/me', {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: '{}',
    })
    const body = await answer.json()
    await settleJobs(server)
    return { status: answer.status, body }
}

const setAccess = (user: { id: string }, access: 'readonly' | 'none') =>
    insert(admin, 'core/org_pkg_access', { id: newId(), user: user.id, pkg: 'calendar', access })

/** `reader` reads the private event, `viewer` reads only its busy copy, and `outsiders` read nothing of it. */
async function expectPrivate(
    event: { id: string },
    {
        reader,
        viewer,
        outsiders,
    }: { reader: SignedInClient; viewer: SignedInClient; outsiders: SignedInClient[] }
) {
    expect(await stored(reader, EVENTS, event.id)).toMatchObject({ title: 'Plan' })
    const seen = await rows(viewer, EVENTS)
    expect(seen).toEqual([expect.objectContaining({ title: 'Busy', busy_for: event.id })])
    for (const outsider of outsiders) {
        const found = await rows(outsider, EVENTS)
        expect(found.filter(row => row.id === event.id || row.busy_for === event.id)).toEqual([])
    }
}

const isGone = async (who: SignedInClient) =>
    (await server.records.get('users', who.id))?.deleted === true

describe('a removal with a new owner', () => {
    test('the calendars go to the new owner, and the members keep access', async () => {
        const { who, calendar, event, personal } = await leaver()
        const heir = await newUser()
        const viewer = await newUser()
        await join(who, calendar, viewer, 'viewer')
        const answer = await removeUser(who, heir)
        expect(answer.status).toBe(200)
        expect(await row(calendar)).toMatchObject({ owner: heir.id, name: 'Team' })
        expect(await row(personal)).toMatchObject({ owner: heir.id, personal_for: null })
        expect(String((await row(personal))?.name)).toContain(`(${LEAVER})`)
        for (const user of [heir, viewer]) {
            expect(await ids(user, EVENTS)).toContain(event.id)
        }
        // The new owner keeps one personal calendar of their own
        const own = (await rows(heir, CALENDARS)).filter(found => found.personal_for === heir.id)
        expect(own).toHaveLength(1)
    })

    test('a personal calendar with the name of the leaver gets no second name', async () => {
        const { who, personal } = await leaver()
        await server.records.update(CALENDARS, personal.id, { name: LEAVER })
        const heir = await newUser()
        await removeUser(who, heir)
        expect(await row(personal)).toMatchObject({ name: LEAVER })
    })

    test('a membership of the new owner goes away', async () => {
        const { who, calendar } = await leaver()
        const heir = await newUser()
        await join(who, calendar, heir, 'viewer')
        await removeUser(who, heir)
        expect(membersOf(calendar)).toEqual([])
        expect(await row(calendar)).toMatchObject({ owner: heir.id })
    })

    test('the leaver leaves the calendars of others, and the author of an event stays', async () => {
        const { who } = await leaver()
        const other = await newUser()
        const theirs = await insert(other, CALENDARS, calendarOf(other))
        await join(other, theirs, who, 'editor')
        const event = await insert(who, EVENTS, eventIn(theirs))
        const answer = await removeUser(who, await newUser())
        expect(answer.body.packages.calendar).toEqual({ membershipsRemoved: 1 })
        expect(membersOf(theirs)).toEqual([])
        expect(await server.records.get(EVENTS, event.id)).toMatchObject({ created_by: who.id })
    })

    test('a calendar that is being deleted stops being deleted', async () => {
        const { who, calendar } = await leaver()
        await server.records.update(CALENDARS, calendar.id, { is_deleting: true })
        await removeUser(who, await newUser())
        expect(await row(calendar)).toMatchObject({ is_deleting: false })
    })

    test.each([
        'none',
        'readonly',
    ] as const)('a new owner with access "%s" gets the calendar, and can delete it with full access', async level => {
        const { who, calendar } = await leaver()
        const heir = await newUser()
        const access = { id: newId(), user: heir.id, pkg: 'calendar', access: level }
        await insert(admin, 'core/org_pkg_access', access)
        expect((await removeUser(who, heir)).status).toBe(200)
        expect(await row(calendar)).toMatchObject({ owner: heir.id })
        await expect(remove(heir, CALENDARS, calendar.id)).rejects.toThrow()
        expect(await row(calendar)).not.toBeNull()

        // No row is full access
        await remove(admin, 'core/org_pkg_access', access.id)
        await remove(heir, CALENDARS, calendar.id)
        expect(await row(calendar)).toBeNull()
    })

    // Core refuses it, before a calendar moves
    test('a guest is not the new owner, also as an editor of the calendar', async () => {
        const { who, calendar, personal } = await leaver()
        const guest = await newUser('guest')
        await join(who, calendar, guest, 'editor')
        const answer = await removeUser(who, guest)
        expect(answer.status).toBe(409)
        expect(answer.body.error.detail).toMatchObject({ reason: 'offboard_guest_heir' })
        expect(await isGone(who)).toBe(false)
        expect(await row(calendar)).toMatchObject({ owner: who.id })
        expect(await row(personal)).toMatchObject({ owner: who.id })
        expect(membersOf(calendar)).toEqual([{ user: guest.id, role: 'editor' }])
    })
})

describe('a removal with no new owner', () => {
    test('a self-delete with a shared calendar and no manager is refused', async () => {
        const { who, calendar } = await leaver()
        const editor = await newUser()
        await join(who, calendar, editor, 'editor')
        const answer = await selfDelete(who)
        expect(answer.status).toBe(409)
        expect(answer.body.error).toMatchObject({
            detail: {
                package: 'calendar',
                reason: 'calendar_needs_owner',
                message:
                    'Give the calendar "Team" to another person, or make a member a manager, before you delete the account.',
            },
        })
        expect(await isGone(who)).toBe(false)
        expect(membersOf(calendar)).toHaveLength(1)
        expect((await removeUser(who)).status).toBe(409)
    })

    test('a personal calendar with members asks for a manager only', async () => {
        const { who, personal } = await leaver()
        await join(who, personal, await newUser(), 'viewer')
        const answer = await selfDelete(who)
        expect(answer.body.error.detail.message).toMatch(
            /^Make a member of the calendar ".+" a manager/
        )
    })

    test('a self-delete with only the personal calendar works, and nobody reads it', async () => {
        const who = await newUser()
        const personal = (await rows(who, CALENDARS)).find(found => found.personal_for === who.id)
        const calendar = { id: String(personal?.id) }
        const event = await insert(who, EVENTS, eventIn(calendar))
        const guest = await newUser()
        await invite(server, event, guest)
        const name = (await row(calendar))?.name
        expect((await selfDelete(who)).status).toBe(200)
        expect(await isGone(who)).toBe(true)
        expect(await row(calendar)).toMatchObject({ owner: who.id, personal_for: null, name })
        expect(await server.records.get(EVENTS, event.id)).not.toBeNull()
        for (const user of [admin, await newUser()]) {
            expect(await ids(user, CALENDARS)).not.toContain(calendar.id)
            expect(await ids(user, EVENTS)).not.toContain(event.id)
        }
        // A guest of an event reads it, as before
        expect(await ids(guest, EVENTS)).toEqual([event.id])
        expect(await ids(guest, CALENDARS)).not.toContain(calendar.id)
    })

    test('a manager becomes the owner, and can delete the calendar', async () => {
        const { who, calendar, event } = await leaver()
        const manager = await newUser()
        const viewer = await newUser()
        const membership = await join(who, calendar, manager, 'manager')
        await join(who, calendar, viewer, 'viewer')
        await update(manager, MEMBERS, String(membership.id), { color: '#112233' })
        expect((await selfDelete(who)).status).toBe(200)
        expect(await row(calendar)).toMatchObject({ owner: manager.id, color: '#112233' })
        expect(membersOf(calendar)).toEqual([{ user: viewer.id, role: 'viewer' }])
        expect(await ids(viewer, EVENTS)).toContain(event.id)
        await remove(manager, CALENDARS, calendar.id)
        expect(await row(calendar)).toBeNull()
    })

    test('a manager with no own color keeps the color of the calendar', async () => {
        const { who, calendar } = await leaver()
        const manager = await newUser()
        await join(who, calendar, manager, 'manager')
        await server.records.update(CALENDARS, calendar.id, { color: '#445566' })
        expect((await selfDelete(who)).status).toBe(200)
        expect(await row(calendar)).toMatchObject({ owner: manager.id, color: '#445566' })
    })

    test('the oldest membership of a manager counts', async () => {
        const { who, calendar } = await leaver()
        const first = await newUser()
        const second = await newUser()
        const later = await join(who, calendar, first, 'manager')
        await join(who, calendar, second, 'manager')
        await server.records.update(MEMBERS, String(later.id), { added_at: Date.now() + 60_000 })
        await selfDelete(who)
        expect(await row(calendar)).toMatchObject({ owner: second.id })
        expect(membersOf(calendar)).toEqual([{ user: first.id, role: 'manager' }])
    })

    /** An old row `manager` of a member who is a guest now. */
    async function guestManager(owner: SignedInClient, calendar: { id: string }) {
        const who = await newUser()
        await join(owner, calendar, who, 'manager')
        await server.records.update('users', who.id, { role: 'guest' })
        return who
    }

    test('an older guest with a row manager is passed over', async () => {
        const { who, calendar } = await leaver()
        await guestManager(who, calendar)
        const member = await newUser()
        await join(who, calendar, member, 'manager')
        await selfDelete(who)
        expect(await row(calendar)).toMatchObject({ owner: member.id })
    })

    test('a guest is no successor: with no other manager the removal is refused', async () => {
        const { who, calendar } = await leaver()
        const guest = await guestManager(who, calendar)
        const answer = await selfDelete(who)
        expect(answer.status).toBe(409)
        expect(answer.body.error).toMatchObject({ detail: { reason: 'calendar_needs_owner' } })
        expect(await row(calendar)).toMatchObject({ owner: who.id })
        expect(membersOf(calendar)).toEqual([{ user: guest.id, role: 'manager' }])
    })

    test('a manager with full access is before an older manager without it', async () => {
        const { who, calendar } = await leaver()
        const older = await newUser()
        const full = await newUser()
        await join(who, calendar, older, 'manager')
        await join(who, calendar, full, 'manager')
        await setAccess(older, 'readonly')
        expect((await selfDelete(who)).status).toBe(200)
        expect(await row(calendar)).toMatchObject({ owner: full.id })
    })

    test('a manager without full access is better than a refusal', async () => {
        const { who, calendar } = await leaver()
        const manager = await newUser()
        await join(who, calendar, manager, 'manager')
        await setAccess(manager, 'none')
        expect((await selfDelete(who)).status).toBe(200)
        expect(await row(calendar)).toMatchObject({ owner: manager.id })
    })

    test('a private event after a self-delete: the new owner reads it, a viewer reads Busy', async () => {
        const { who, calendar, event } = await leaver()
        const manager = await newUser()
        const viewer = await newUser()
        await join(who, calendar, manager, 'manager')
        await join(who, calendar, viewer, 'viewer')
        await update(who, EVENTS, event.id, { visibility: 'private' })
        expect((await selfDelete(who)).status).toBe(200)
        expect(await row(calendar)).toMatchObject({ owner: manager.id })
        await expectPrivate(event, { reader: manager, viewer, outsiders: [admin] })
    })

    test('a private event after a removal with a new owner: a viewer who gets it reads it', async () => {
        const { who, calendar, event } = await leaver()
        const heir = await newUser()
        const viewer = await newUser()
        await join(who, calendar, heir, 'viewer')
        await join(who, calendar, viewer, 'viewer')
        await update(who, EVENTS, event.id, { visibility: 'private' })
        expect(await ids(heir, EVENTS)).not.toContain(event.id)
        expect((await removeUser(who, heir)).status).toBe(200)
        expect(await row(calendar)).toMatchObject({ owner: heir.id })
        await expectPrivate(event, { reader: heir, viewer, outsiders: [admin] })
    })

    test('a disabled manager does not count', async () => {
        const { who, calendar } = await leaver()
        const off = await newUser()
        await join(who, calendar, off, 'manager')
        await disable(off)
        const answer = await selfDelete(who)
        expect(answer.status).toBe(409)
        expect(answer.body.error.detail.reason).toBe('calendar_needs_owner')
        expect(await row(calendar)).toMatchObject({ owner: who.id })

        const on = await newUser()
        await join(who, calendar, on, 'manager')
        expect((await selfDelete(who)).status).toBe(200)
        expect(await row(calendar)).toMatchObject({ owner: on.id })
    })

    test('a personal calendar with a manager stays as it is', async () => {
        const { who, personal } = await leaver()
        const manager = await newUser()
        await join(who, personal, manager, 'manager')
        expect((await selfDelete(who)).status).toBe(200)
        expect(await row(personal)).toMatchObject({ owner: who.id, personal_for: null })
        expect(membersOf(personal)).toEqual([{ user: manager.id, role: 'manager' }])
    })

    test('the leaver leaves the calendars of others', async () => {
        const who = await newUser()
        const other = await newUser()
        const theirs = await insert(other, CALENDARS, calendarOf(other, { name: newId() }))
        await join(other, theirs, who, 'manager')
        expect(await emailOf(server, who)).toBeTruthy()
        expect((await selfDelete(who)).status).toBe(200)
        expect(membersOf(theirs)).toEqual([])
    })
})
