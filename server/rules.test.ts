import { newId, type Row } from '@ferrobase/client'
import {
    denied,
    insert,
    remove,
    rows,
    type SignedInClient,
    startCoreServer,
    startWithJobs,
    type TestServer,
    taken,
    testClients,
    unseen,
    untilPasses,
    update,
} from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import schema from '../schema'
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
    queried,
    REMINDERS,
    search,
    stored,
    team,
} from '../tests/server-helpers'

const readOnly = { code: 'rejected', reason: 'package_read_only' }
const noAccess = { code: 'rejected', reason: 'package_no_access' }
const ownerFixed = { code: 'rejected', reason: 'owner_fixed' }
const reservedUid = { code: 'rejected', reason: 'reserved_uid' }
const wrongPerson = { code: 'rejected', reason: 'wrong_person' }
const ICS = 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:Secret\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n'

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

const record = (who: SignedInClient, address: string, id: string) =>
    who.fetch(`/api/ferrobase/v1/records/${address}/${id}`)

/** One private event and the busy copy that the server makes for it. A viewer of its own reads the copy. */
async function withCopy(calendar: { id: string }, creator: SignedInClient) {
    const event = eventIn(calendar, {
        title: 'Quillon plan',
        visibility: 'private',
        created_by: creator.id,
    })
    await server.records.create(EVENTS, event)
    const reader = await clients.signIn('member')
    const membership = await server.records.create(MEMBERS, memberOf(calendar, reader, 'viewer'))
    const copy = (await rows(reader, EVENTS)).find(row => row.busy_for === event.id)
    await server.records.delete(MEMBERS, String(membership.id))
    return { event, copy: { id: String(copy?.id ?? expect.fail('no busy copy')) } }
}

/** What the owner and a manager can do with the events and the guests of a calendar. */
async function expectAllEventsAndGuests(
    who: SignedInClient,
    { calendar, event }: Awaited<ReturnType<typeof team>>
) {
    const private_ = await insert(
        who,
        EVENTS,
        eventIn(calendar, { visibility: 'private', title: 'Mine' })
    )
    expect(await ids(who, EVENTS)).toEqual([event.id, private_.id].sort())
    await update(who, EVENTS, event.id, { title: 'Changed' })
    expect(await stored(who, EVENTS, event.id)).toMatchObject({ title: 'Changed' })

    const guest = await insert(who, GUESTS, guestOf(event, 'ann@example.test'))
    expect(await ids(who, GUESTS)).toEqual([guest.id])
    await update(who, GUESTS, guest.id, { answer: 'accepted', name: 'Ann' })
    expect(await stored(who, GUESTS, guest.id)).toMatchObject({ answer: 'accepted', name: 'Ann' })
    await remove(who, GUESTS, guest.id)
    await remove(who, EVENTS, event.id)
    await remove(who, EVENTS, private_.id)
    expect(await ids(who, EVENTS)).toEqual([])
}

async function expectNoWriteOfMembersOfOthers(
    who: SignedInClient,
    calendar: { id: string },
    other: { membership: string }
) {
    const newcomer = await clients.signIn('member')
    await expect(
        insert(who, MEMBERS, memberOf(calendar, newcomer, 'viewer'))
    ).rejects.toMatchObject(denied)
    await expect(update(who, MEMBERS, other.membership, { role: 'viewer' })).rejects.toMatchObject(
        denied
    )
    await expect(remove(who, MEMBERS, other.membership)).rejects.toMatchObject(denied)
}

describe('the owner', () => {
    test('calendar: all, and not the owner', async () => {
        const { owner, calendar } = await team(clients)
        const other = await clients.signIn('member')
        await update(owner, CALENDARS, calendar.id, { name: 'Renamed', color: '#112233' })
        expect(await stored(owner, CALENDARS, calendar.id)).toMatchObject({
            name: 'Renamed',
            color: '#112233',
        })
        await expect(
            update(owner, CALENDARS, calendar.id, { owner: other.id })
        ).rejects.toMatchObject(denied)
        await remove(owner, CALENDARS, calendar.id)
        expect(await server.records.get(CALENDARS, calendar.id)).toBeNull()
    })

    test('members: adds, changes and removes', async () => {
        const { owner, calendar, join } = await team(clients)
        const viewer = await join('viewer')
        await update(owner, MEMBERS, viewer.membership, { role: 'manager' })
        expect(await stored(owner, MEMBERS, viewer.membership)).toMatchObject({ role: 'manager' })
        await remove(owner, MEMBERS, viewer.membership)
        expect(await ids(owner, MEMBERS)).toEqual([])
        expect(await ids(viewer, CALENDARS)).not.toContain(calendar.id)
    })

    test('events and guests: all', async () => {
        const world = await team(clients)
        await expectAllEventsAndGuests(world.owner, world)
    })
})

describe('a manager', () => {
    test('calendar: name, color and description, and no delete and no owner', async () => {
        const { owner, calendar, join } = await team(clients)
        const manager = await join('manager')
        const values = { name: 'Renamed', color: '#112233', description: 'New' }
        await update(manager, CALENDARS, calendar.id, values)
        expect(await stored(manager, CALENDARS, calendar.id)).toMatchObject(values)
        await expect(remove(manager, CALENDARS, calendar.id)).rejects.toMatchObject(denied)
        await expect(
            update(manager, CALENDARS, calendar.id, { owner: manager.id })
        ).rejects.toMatchObject(ownerFixed)
        expect(await server.records.get(CALENDARS, calendar.id)).toMatchObject({ owner: owner.id })
    })

    test('members: adds, changes and removes others', async () => {
        const { calendar, join } = await team(clients)
        const manager = await join('manager')
        const editor = await join('editor')
        const newcomer = await clients.signIn('member')
        const added = await insert(manager, MEMBERS, memberOf(calendar, newcomer, 'viewer'))
        await update(manager, MEMBERS, editor.membership, { role: 'manager' })
        expect(await stored(manager, MEMBERS, editor.membership)).toMatchObject({ role: 'manager' })
        await remove(manager, MEMBERS, added.id)
        await remove(manager, MEMBERS, editor.membership)
        expect(await ids(manager, MEMBERS)).toEqual([manager.membership])
    })

    test('events and guests: all', async () => {
        const world = await team(clients)
        await expectAllEventsAndGuests(await world.join('manager'), world)
    })
})

describe('an editor', () => {
    test('calendar: reads', async () => {
        const { calendar, join } = await team(clients)
        const editor = await join('editor')
        expect(await ids(editor, CALENDARS)).toContain(calendar.id)
        await expect(update(editor, CALENDARS, calendar.id, { name: 'No' })).rejects.toMatchObject(
            denied
        )
        await expect(remove(editor, CALENDARS, calendar.id)).rejects.toMatchObject(denied)
    })

    test('members: reads, sets the own color and leaves', async () => {
        const { calendar, join } = await team(clients)
        const editor = await join('editor')
        const viewer = await join('viewer')
        expect(await ids(editor, MEMBERS)).toEqual([editor.membership, viewer.membership].sort())
        await expectNoWriteOfMembersOfOthers(editor, calendar, viewer)
        await update(editor, MEMBERS, editor.membership, { color: '#445566' })
        expect(await stored(editor, MEMBERS, editor.membership)).toMatchObject({ color: '#445566' })
        await remove(editor, MEMBERS, editor.membership)
        expect(await ids(editor, CALENDARS)).not.toContain(calendar.id)
        expect(await ids(editor, EVENTS)).toEqual([])
    })

    test('events and guests: all', async () => {
        const world = await team(clients)
        await expectAllEventsAndGuests(await world.join('editor'), world)
    })
})

describe('a viewer', () => {
    test('calendar: reads', async () => {
        const { calendar, join } = await team(clients)
        const viewer = await join('viewer')
        expect(await ids(viewer, CALENDARS)).toContain(calendar.id)
        await expect(update(viewer, CALENDARS, calendar.id, { name: 'No' })).rejects.toMatchObject(
            denied
        )
        await expect(remove(viewer, CALENDARS, calendar.id)).rejects.toMatchObject(denied)
    })

    test('members: reads, sets the own color and leaves', async () => {
        const { calendar, join } = await team(clients)
        const viewer = await join('viewer')
        const editor = await join('editor')
        expect(await ids(viewer, MEMBERS)).toEqual([editor.membership, viewer.membership].sort())
        await expectNoWriteOfMembersOfOthers(viewer, calendar, editor)
        await update(viewer, MEMBERS, viewer.membership, { color: '#445566' })
        expect(await stored(viewer, MEMBERS, viewer.membership)).toMatchObject({ color: '#445566' })
        await remove(viewer, MEMBERS, viewer.membership)
        expect(await ids(viewer, CALENDARS)).not.toContain(calendar.id)
    })

    test('events: reads, and writes none', async () => {
        const { calendar, event, join } = await team(clients)
        const viewer = await join('viewer')
        expect(await ids(viewer, EVENTS)).toEqual([event.id])
        await expect(insert(viewer, EVENTS, eventIn(calendar))).rejects.toMatchObject(denied)
        await expect(update(viewer, EVENTS, event.id, { title: 'No' })).rejects.toMatchObject(
            denied
        )
        await expect(remove(viewer, EVENTS, event.id)).rejects.toMatchObject(denied)
    })

    test('guests: reads, and answers for the own row only', async () => {
        const { event, join } = await team(clients)
        const viewer = await join('viewer')
        const other = await clients.signIn('member')
        const mine = await invite(server, event, viewer)
        const theirs = await invite(server, event, other)
        expect(await ids(viewer, GUESTS)).toEqual([mine.id, theirs.id].sort())
        await update(viewer, GUESTS, mine.id, { answer: 'tentative' })
        expect(await stored(viewer, GUESTS, mine.id)).toMatchObject({ answer: 'tentative' })
        await expect(
            update(viewer, GUESTS, theirs.id, { answer: 'declined' })
        ).rejects.toMatchObject(denied)
        await expect(remove(viewer, GUESTS, mine.id)).rejects.toMatchObject(denied)
        await expect(
            insert(viewer, GUESTS, guestOf(event, 'ann@example.test'))
        ).rejects.toMatchObject(denied)
    })
})

describe('an invited person', () => {
    async function invited() {
        const world = await team(clients)
        const second = await insert(world.owner, EVENTS, eventIn(world.calendar))
        const guest = await clients.signIn('member')
        const other = await clients.signIn('member')
        const mine = await invite(server, world.event, guest)
        const theirs = await invite(server, world.event, other)
        await invite(server, second, other)
        return { ...world, guest, mine, theirs }
    }

    test('calendar: nothing', async () => {
        const { calendar, guest } = await invited()
        expect(await ids(guest, CALENDARS)).not.toContain(calendar.id)
        await expect(update(guest, CALENDARS, calendar.id, { name: 'No' })).rejects.toMatchObject(
            unseen
        )
        await expect(remove(guest, CALENDARS, calendar.id)).rejects.toMatchObject(unseen)
    })

    test('members: nothing', async () => {
        const { calendar, guest, join } = await invited()
        const editor = await join('editor')
        expect(await ids(guest, MEMBERS)).toEqual([])
        await expect(
            insert(guest, MEMBERS, memberOf(calendar, guest, 'viewer'))
        ).rejects.toMatchObject(denied)
        await expect(remove(guest, MEMBERS, editor.membership)).rejects.toMatchObject(unseen)
    })

    test('events: reads the event, and writes none', async () => {
        const { calendar, event, guest } = await invited()
        expect(await ids(guest, EVENTS)).toEqual([event.id])
        await expect(insert(guest, EVENTS, eventIn(calendar))).rejects.toMatchObject(denied)
        await expect(update(guest, EVENTS, event.id, { title: 'No' })).rejects.toMatchObject(denied)
        await expect(remove(guest, EVENTS, event.id)).rejects.toMatchObject(denied)
    })

    test('guests: reads the list, and answers for the own row only', async () => {
        const { event, guest, mine, theirs } = await invited()
        expect(await ids(guest, GUESTS)).toEqual([mine.id, theirs.id].sort())
        await update(guest, GUESTS, mine.id, { answer: 'accepted' })
        expect(await stored(guest, GUESTS, mine.id)).toMatchObject({ answer: 'accepted' })
        await expect(
            update(guest, GUESTS, theirs.id, { answer: 'declined' })
        ).rejects.toMatchObject(denied)
        await expect(remove(guest, GUESTS, mine.id)).rejects.toMatchObject(denied)
        await expect(
            insert(guest, GUESTS, guestOf(event, 'ann@example.test'))
        ).rejects.toMatchObject(denied)
    })
})

describe('a person who is no member reads nothing, also an owner of the organization', () => {
    async function outsiders() {
        const world = await team(clients)
        const editor = await world.join('editor')
        const guest = await clients.signIn('member')
        const invitation = await invite(server, world.event, guest)
        const people = [
            await clients.signIn('member'),
            await clients.signIn('owner'),
            await clients.signIn('admin'),
        ]
        return { ...world, editor, invitation, people }
    }

    test('calendar: nothing', async () => {
        const { calendar, people } = await outsiders()
        for (const who of people) {
            expect(await ids(who, CALENDARS)).not.toContain(calendar.id)
            expect((await record(who, CALENDARS, calendar.id)).status).toBe(404)
            await expect(update(who, CALENDARS, calendar.id, { name: 'No' })).rejects.toMatchObject(
                unseen
            )
            await expect(remove(who, CALENDARS, calendar.id)).rejects.toMatchObject(unseen)
            await expect(
                insert(who, CALENDARS, calendarOf({ id: calendar.owner }))
            ).rejects.toMatchObject(denied)
        }
    })

    test('members: nothing', async () => {
        const { calendar, editor, people } = await outsiders()
        for (const who of people) {
            expect(await ids(who, MEMBERS)).toEqual([])
            await expect(
                insert(who, MEMBERS, memberOf(calendar, who, 'manager'))
            ).rejects.toMatchObject(denied)
            await expect(
                insert(who, MEMBERS, memberOf(calendar, admin, 'manager'))
            ).rejects.toMatchObject(denied)
            await expect(
                update(who, MEMBERS, editor.membership, { role: 'viewer' })
            ).rejects.toMatchObject(unseen)
            await expect(remove(who, MEMBERS, editor.membership)).rejects.toMatchObject(unseen)
        }
    })

    test('events: nothing', async () => {
        const { calendar, event, people } = await outsiders()
        await server.records.update(EVENTS, event.id, { title: 'Vesper' })
        for (const who of people) {
            expect(await ids(who, EVENTS)).toEqual([])
            expect(await search(who, 'Vesper')).toEqual([])
            expect((await record(who, EVENTS, event.id)).status).toBe(404)
            await expect(insert(who, EVENTS, eventIn(calendar))).rejects.toMatchObject(denied)
            await expect(update(who, EVENTS, event.id, { title: 'No' })).rejects.toMatchObject(
                unseen
            )
            await expect(remove(who, EVENTS, event.id)).rejects.toMatchObject(unseen)
        }
    })

    test('guests: nothing', async () => {
        const { event, invitation, people } = await outsiders()
        for (const who of people) {
            expect(await ids(who, GUESTS)).toEqual([])
            await expect(
                insert(who, GUESTS, guestOf(event, await emailOf(server, who)))
            ).rejects.toMatchObject(denied)
            await expect(
                update(who, GUESTS, invitation.id, { answer: 'accepted' })
            ).rejects.toMatchObject(unseen)
            await expect(remove(who, GUESTS, invitation.id)).rejects.toMatchObject(unseen)
        }
    })
})

describe('a busy copy', () => {
    test('a viewer reads the copy and not the event, and no creator of it', async () => {
        const { owner, calendar, event: first, join } = await team(clients)
        const viewer = await join('viewer')
        const { event, copy } = await withCopy(calendar, owner)
        expect(await ids(viewer, EVENTS)).toEqual([first.id, copy.id].sort())
        const seen = await stored(viewer, EVENTS, copy.id)
        expect(seen).toMatchObject({ title: 'Busy', busy_for: event.id })
        expect(seen).not.toHaveProperty('created_by')
        expect(await search(viewer, 'Quillon')).toEqual([])
        expect((await record(viewer, EVENTS, event.id)).status).toBe(404)
        // A filter on the hidden creator finds no copy
        expect(
            await queried(viewer, {
                where: {
                    and: [
                        { eq: [{ field: 'is_busy_copy' }, { value: true }] },
                        { eq: [{ field: 'created_by' }, { value: owner.id }] },
                    ],
                },
            })
        ).toEqual([])
    })

    test('the copy stays when the author of the event is gone', async () => {
        const { owner, calendar, join } = await team(clients)
        const viewer = await join('viewer')
        const { event, copy } = await withCopy(calendar, owner)
        await server.records.update(EVENTS, event.id, { created_by: null })
        expect(await server.records.get(EVENTS, copy.id)).toMatchObject({ created_by: null })
        expect(await ids(viewer, EVENTS)).toContain(copy.id)
        expect(await ids(viewer, EVENTS)).not.toContain(event.id)
    })

    test('the owner, a manager, an editor, the creator and a guest read no copy', async () => {
        const { owner, calendar, event: first, join } = await team(clients)
        const manager = await join('manager')
        const editor = await join('editor')
        const creator = await join('viewer')
        const guest = await join('viewer')
        const { event } = await withCopy(calendar, creator)
        await invite(server, event, guest)
        for (const who of [owner, manager, editor, creator, guest]) {
            expect(await ids(who, EVENTS)).toEqual([first.id, event.id].sort())
        }
    })

    test('a deleted event takes its copy', async () => {
        const { owner, calendar, join } = await team(clients)
        const viewer = await join('viewer')
        const { event, copy } = await withCopy(calendar, owner)
        await remove(owner, EVENTS, event.id)
        expect(await server.records.get(EVENTS, copy.id)).toBeNull()
        expect(await ids(viewer, EVENTS)).not.toContain(copy.id)
    })

    test('no client writes a busy copy', async () => {
        const { owner, calendar, join } = await team(clients)
        const manager = await join('manager')
        const editor = await join('editor')
        const viewer = await join('viewer')
        const { copy } = await withCopy(calendar, owner)
        for (const who of [owner, manager, editor]) {
            await expect(update(who, EVENTS, copy.id, { title: 'x' })).rejects.toMatchObject(unseen)
            await expect(remove(who, EVENTS, copy.id)).rejects.toMatchObject(unseen)
        }
        await expect(update(viewer, EVENTS, copy.id, { title: 'x' })).rejects.toMatchObject(denied)
        await expect(remove(viewer, EVENTS, copy.id)).rejects.toMatchObject(denied)
        expect(await server.records.get(EVENTS, copy.id)).toMatchObject({ title: 'Busy' })
    })
})

describe('the fields of the server', () => {
    test('no client sets personal_for, is_deleting, is_busy_copy, busy_for, created_by, user or is_private', async () => {
        const { owner, calendar, event, join } = await team(clients)
        const manager = await join('manager')
        const editor = await join('editor')
        const guest = await insert(owner, GUESTS, guestOf(event, 'ann@example.test'))
        const ofCalendar = (id: string): Row[] => [
            { personal_for: id },
            { is_subscribed: true },
            { is_deleting: true },
        ]
        for (const who of [owner, manager]) {
            for (const values of ofCalendar(who.id)) {
                await expect(update(who, CALENDARS, calendar.id, values)).rejects.toMatchObject(
                    denied
                )
            }
        }
        for (const values of ofCalendar(owner.id)) {
            await expect(insert(owner, CALENDARS, calendarOf(owner, values))).rejects.toMatchObject(
                denied
            )
        }
        const computed: Row[] = [
            { is_busy_copy: true },
            { busy_for: event.id },
            { created_by: manager.id },
            { ics: ICS },
            { ics_mark: 'mark' },
            { dav_name: 'x.ics' },
        ]
        for (const who of [owner, editor]) {
            for (const values of computed) {
                await expect(insert(who, EVENTS, eventIn(calendar, values))).rejects.toMatchObject(
                    denied
                )
                await expect(update(who, EVENTS, event.id, values)).rejects.toMatchObject(denied)
            }
            const ofGuest: Row[] = [{ is_private: true }, { added_at: 1 }]
            for (const values of ofGuest) {
                await expect(
                    insert(who, GUESTS, guestOf(event, 'bo@example.test', values))
                ).rejects.toMatchObject(denied)
                await expect(update(who, GUESTS, guest.id, values)).rejects.toMatchObject(denied)
            }
            // A create can name the person of the address (`guests.test.ts`), and no later write can
            await expect(
                insert(who, GUESTS, guestOf(event, 'bo@example.test', { user: who.id }))
            ).rejects.toMatchObject(wrongPerson)
            await expect(update(who, GUESTS, guest.id, { user: who.id })).rejects.toMatchObject(
                denied
            )
        }
    })

    test('no client gets the stored text of an event', async () => {
        const { owner, event } = await team(clients)
        await server.records.update(EVENTS, event.id, { ics: ICS, ics_mark: 'mark' })
        const seen = await stored(owner, EVENTS, event.id)
        expect(seen).not.toHaveProperty('ics')
        expect(seen).not.toHaveProperty('ics_mark')
    })

    test('no client sets the time of a membership', async () => {
        const { owner, join } = await team(clients)
        const editor = await join('editor')
        for (const who of [owner, editor]) {
            await expect(
                update(who, MEMBERS, editor.membership, { added_at: 1 })
            ).rejects.toMatchObject(denied)
        }
        const other = await clients.signIn('member')
        const made = memberOf(await insert(owner, CALENDARS, calendarOf(owner)), other, 'viewer')
        await expect(insert(owner, MEMBERS, { ...made, added_at: 1 })).rejects.toMatchObject(denied)
    })

    test('the server writes the creator of an event', async () => {
        const { event, join } = await team(clients)
        const editor = await join('editor')
        const made = await insert(editor, EVENTS, eventIn({ id: event.calendar }))
        expect(await server.records.get(EVENTS, made.id)).toMatchObject({ created_by: editor.id })
    })

    test('no client uses the UID of a busy copy', async () => {
        const { owner, calendar, event } = await team(clients)
        const uid = `busy:${event.id}`
        await expect(
            insert(owner, EVENTS, eventIn(calendar, { ical_uid: uid }))
        ).rejects.toMatchObject(reservedUid)
        await expect(update(owner, EVENTS, event.id, { ical_uid: uid })).rejects.toMatchObject(
            reservedUid
        )
    })

    test('one UID is there one time in a calendar', async () => {
        const { owner, calendar, event } = await team(clients)
        await expect(
            insert(owner, EVENTS, eventIn(calendar, { ical_uid: event.ical_uid }))
        ).rejects.toMatchObject(taken)
        const second = await insert(owner, CALENDARS, calendarOf(owner))
        await insert(owner, EVENTS, eventIn(second, { ical_uid: event.ical_uid }))
    })
})

describe('the row of a guest', () => {
    test('a guest row cannot name an event of another calendar', async () => {
        const { event } = await team(clients)
        const attacker = await clients.signIn('member')
        const own = await insert(attacker, CALENDARS, calendarOf(attacker))
        await expect(
            insert(attacker, GUESTS, guestOf({ id: event.id, calendar: own.id }, 'a@example.test'))
        ).rejects.toMatchObject(denied)
    })

    test('a guest changes only the own answer, and cannot move the row to another event', async () => {
        const { owner, calendar, event, join } = await team(clients)
        const viewer = await join('viewer')
        const secret = await insert(owner, EVENTS, eventIn(calendar, { visibility: 'private' }))
        const other = await team(clients)
        const mine = await invite(server, other.event, viewer)
        const stranger = await clients.signIn('member')
        const theirs = await invite(server, event, stranger)
        const changes: [SignedInClient, string, Row][] = [
            [viewer, mine.id, { event: secret.id, calendar: calendar.id }],
            [viewer, mine.id, { event: event.id }],
            [viewer, mine.id, { email: 'else@example.test' }],
            [viewer, mine.id, { role: 'organizer' }],
            [viewer, mine.id, { name: 'Else' }],
            [stranger, theirs.id, { event: secret.id }],
        ]
        for (const [who, id, set] of changes) {
            await expect(update(who, GUESTS, id, set)).rejects.toMatchObject(denied)
        }
        expect(await server.records.get(GUESTS, mine.id)).toMatchObject({
            event: other.event.id,
            role: 'attendee',
        })
    })

    test('an editor cannot move the own guest row to an event that they cannot write', async () => {
        const target = await team(clients)
        const { owner, event } = await team(clients)
        const mine = await invite(server, event, owner)
        await expect(
            update(owner, GUESTS, mine.id, {
                event: target.event.id,
                calendar: target.calendar.id,
            })
        ).rejects.toMatchObject(denied)
    })

    test('one write holds an event and its guest', async () => {
        const { owner, calendar } = await team(clients)
        const event = eventIn(calendar)
        const guest = guestOf(event, 'ann@example.test')
        await owner.connection.write([
            { op: 'insert', collection: EVENTS, row: event },
            { op: 'insert', collection: GUESTS, row: guest },
        ])
        expect(await ids(owner, GUESTS)).toEqual([guest.id])
    })

    test('a viewer reads no guest of a private event', async () => {
        const { event, join } = await team(clients)
        const viewer = await join('viewer')
        const other = await clients.signIn('member')
        await invite(server, event, other)
        await server.records.update(EVENTS, event.id, { visibility: 'private' })
        expect(await ids(viewer, GUESTS)).toEqual([])
    })
})

describe('the calendar of an event', () => {
    test('an event cannot move into a calendar where the user is a viewer', async () => {
        const from = await team(clients)
        const to = await team(clients)
        const who = await from.join('editor')
        await insert(to.owner, MEMBERS, memberOf(to.calendar, who, 'viewer'))
        await expect(
            update(who, EVENTS, from.event.id, { calendar: to.calendar.id })
        ).rejects.toMatchObject(denied)
    })

    test('an event cannot move out of a calendar where the user is a viewer', async () => {
        const from = await team(clients)
        const to = await team(clients)
        const who = await from.join('viewer')
        await insert(to.owner, MEMBERS, memberOf(to.calendar, who, 'editor'))
        await expect(
            update(who, EVENTS, from.event.id, { calendar: to.calendar.id })
        ).rejects.toMatchObject(denied)
    })

    test('an editor of both calendars moves an event', async () => {
        const from = await team(clients)
        const to = await team(clients)
        const who = await from.join('editor')
        await insert(to.owner, MEMBERS, memberOf(to.calendar, who, 'editor'))
        await update(who, EVENTS, from.event.id, { calendar: to.calendar.id })
        expect(await ids(to.owner, EVENTS)).toContain(from.event.id)
        expect(await ids(from.owner, EVENTS)).toEqual([])
    })

    test('a subscribed calendar takes no event of a user', async () => {
        const { owner, calendar, event, join } = await team(clients)
        const manager = await join('manager')
        const editor = await join('editor')
        const second = await insert(owner, CALENDARS, calendarOf(owner))
        const moving = await insert(owner, EVENTS, eventIn(second))
        await server.records.update(CALENDARS, calendar.id, { is_subscribed: true })
        for (const who of [owner, manager, editor]) {
            expect(await ids(who, EVENTS)).toContain(event.id)
            await expect(insert(who, EVENTS, eventIn(calendar))).rejects.toMatchObject(denied)
            await expect(update(who, EVENTS, event.id, { title: 'No' })).rejects.toMatchObject(
                denied
            )
            await expect(remove(who, EVENTS, event.id)).rejects.toMatchObject(denied)
            await expect(
                insert(who, GUESTS, guestOf(event, 'ann@example.test'))
            ).rejects.toMatchObject(denied)
        }
        await expect(
            update(owner, EVENTS, moving.id, { calendar: calendar.id })
        ).rejects.toMatchObject(denied)
    })
})

describe('the collections of the server', () => {
    test('feeds and event_reminders refuse each client, also the owner', async () => {
        const { owner, calendar, event, join } = await team(clients)
        const manager = await join('manager')
        const editor = await join('editor')
        const feed = { id: newId(), calendar: calendar.id, url: 'https://example.test/a.ics' }
        const reminder = { id: newId(), event: event.id, at: 1, occurrence: 2 }
        await server.records.create(FEEDS, feed)
        await server.records.create(REMINDERS, reminder)
        expect(await ids(owner, FEEDS)).toEqual([feed.id])
        expect(await ids(manager, FEEDS)).toEqual([feed.id])
        for (const who of [editor, admin]) expect(await ids(who, FEEDS)).toEqual([])
        for (const who of [owner, manager]) {
            await expect(insert(who, FEEDS, { ...feed, id: newId() })).rejects.toMatchObject(denied)
            await expect(
                update(who, FEEDS, feed.id, { url: 'https://example.test/b.ics' })
            ).rejects.toMatchObject(denied)
            await expect(remove(who, FEEDS, feed.id)).rejects.toMatchObject(denied)
            expect(await rows(who, REMINDERS)).toEqual([])
            await expect(
                insert(who, REMINDERS, { ...reminder, id: newId() })
            ).rejects.toMatchObject(denied)
            await expect(update(who, REMINDERS, reminder.id, { at: 3 })).rejects.toMatchObject(
                unseen
            )
            await expect(remove(who, REMINDERS, reminder.id)).rejects.toMatchObject(unseen)
        }
    })
})

describe('a guest of the organization', () => {
    test('a user with the role guest cannot make a calendar', async () => {
        const guest = await clients.signIn('guest')
        await expect(insert(guest, CALENDARS, calendarOf(guest))).rejects.toMatchObject(noAccess)
        // With the access to the package, the rule refuses too
        await insert(admin, 'core/org_pkg_access', {
            id: newId(),
            user: guest.id,
            pkg: 'calendar',
            access: 'full',
        })
        await expect(insert(guest, CALENDARS, calendarOf(guest))).rejects.toMatchObject(denied)
    })

    // What such a guest writes: `guest-shares.test.ts`
    test('a guest with no level can be a member, and reads and writes with the role', async () => {
        const { owner, calendar, event } = await team(clients)
        const guest = await clients.signIn('guest')
        await insert(owner, MEMBERS, memberOf(calendar, guest, 'editor'))
        expect(await ids(guest, EVENTS)).toEqual([event.id])
        const made = await insert(guest, EVENTS, eventIn(calendar))
        expect(await ids(guest, EVENTS)).toEqual([event.id, made.id].sort())
    })
})

describe('package access', () => {
    async function withAccess(access: 'readonly' | 'none') {
        const world = await team(clients)
        const manager = await world.join('manager')
        const other = await world.join('viewer')
        const mine = await invite(server, world.event, manager)
        await insert(admin, 'core/org_pkg_access', {
            id: newId(),
            user: manager.id,
            pkg: 'calendar',
            access,
        })
        return { ...world, manager, other, mine }
    }

    async function expectNoWrite(
        { calendar, event, manager, other, mine }: Awaited<ReturnType<typeof withAccess>>,
        refusal: Row
    ) {
        const newcomer = await clients.signIn('member')
        const writes = [
            () => insert(manager, CALENDARS, calendarOf(manager)),
            () => update(manager, CALENDARS, calendar.id, { name: 'No' }),
            () => remove(manager, CALENDARS, calendar.id),
            () => insert(manager, MEMBERS, memberOf(calendar, newcomer, 'viewer')),
            () => update(manager, MEMBERS, manager.membership, { color: '#000000' }),
            () => update(manager, MEMBERS, other.membership, { role: 'editor' }),
            () => remove(manager, MEMBERS, manager.membership),
            () => insert(manager, EVENTS, eventIn(calendar)),
            () => update(manager, EVENTS, event.id, { title: 'No' }),
            () => remove(manager, EVENTS, event.id),
            () => insert(manager, GUESTS, guestOf(event, 'ann@example.test')),
            () => update(manager, GUESTS, mine.id, { answer: 'accepted' }),
            () => remove(manager, GUESTS, mine.id),
        ]
        for (const write of writes) await expect(write()).rejects.toMatchObject(refusal)
    }

    async function expectReads({
        calendar,
        event,
        manager,
        mine,
    }: Awaited<ReturnType<typeof withAccess>>) {
        expect(await ids(manager, CALENDARS)).toContain(calendar.id)
        expect(await ids(manager, MEMBERS)).toContain(manager.membership)
        expect(await ids(manager, EVENTS)).toEqual([event.id])
        expect(await ids(manager, GUESTS)).toEqual([mine.id])
    }

    test('read-only access refuses each write', async () => {
        const world = await withAccess('readonly')
        await expectNoWrite(world, readOnly)
        await expectReads(world)
    })

    // CONVERSION.md "Package access": the guard refuses the writes, and the rules of the schema refuse the reads
    test('the level none refuses each write and hides each row', async () => {
        const world = await withAccess('none')
        await expectNoWrite(world, noAccess)
        for (const address of [CALENDARS, MEMBERS, EVENTS, GUESTS]) {
            expect(await ids(world.manager, address)).toEqual([])
        }
    })
})

describe('a disabled user', () => {
    test('a disabled user reads nothing', async () => {
        const { event, join } = await team(clients)
        const editor = await join('editor')
        expect((await record(editor, EVENTS, event.id)).status).toBe(200)

        const answer = await admin.fetch(`/api/auth/admin/users/${editor.id}`, {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ disabled: true }),
        })
        expect(answer.status).toBe(200)

        await untilPasses(() => expect(editor.connection.status()).not.toBe('open'))
        expect((await record(editor, EVENTS, event.id)).status).toBe(401)
    })
})

describe('the audit log', () => {
    // The fields that say nothing of the content. Each other field of the schema must not show its value
    const SHOWN: Record<string, readonly string[]> = {
        calendars: [
            'owner',
            'personal_for',
            'color',
            'timezone',
            'sort',
            'is_subscribed',
            'is_deleting',
        ],
        events: ['calendar', 'created_by', 'is_busy_copy', 'busy_for', 'kind', 'updated'],
        guests: ['event', 'calendar'],
    }
    const REDACTED = '[redacted]'

    const entriesOf = async (...all: string[]) =>
        (await rows(admin, 'core/audit_logs')).filter(entry =>
            all.includes(String(entry.resource_id))
        )

    const fieldsOf = (name: 'calendars' | 'events' | 'guests') =>
        Object.keys(schema[name].compiled.fields).filter(field => !SHOWN[name]?.includes(field))

    // The entry of a create has no values. The entry of a delete has each field of the record, and the entry of an update
    // has each field that changed
    function expectHidden(entry: Row, names: readonly string[]) {
        const changes = (entry.changes ?? null) as Record<string, unknown> | null
        const snapshot = (entry.snapshot ?? null) as Record<string, unknown> | null
        if (entry.verb === 'created') {
            expect({ changes, snapshot }).toEqual({ changes: null, snapshot: null })
            return
        }
        if (entry.verb === 'deleted') {
            expect(changes).toBeNull()
            const hidden = names.filter(name => snapshot?.[name] === REDACTED)
            expect(hidden).toEqual(names)
            return
        }
        expect(snapshot).toBeNull()
        const changed = names.filter(name => name in (changes ?? {}))
        expect(changed.length).toBeGreaterThan(0)
        for (const name of changed) {
            expect(changes?.[name], name).toMatchObject({ redacted: true })
        }
    }

    test('the audit log has the change of a private event, and no title, text or place', async () => {
        const { owner, calendar } = await team(clients)
        const texts = {
            title: 'Vesper title',
            description: 'Vesper text',
            location: 'Vesper place',
            organizer_email: 'vesper@example.test',
            status: 'Vesper status',
            busy_status: 'Vesper busy',
            timezone: 'Europe/Vesper',
            recurrence: 'FREQ=DAILY;INTERVAL=77',
            ical_uid: 'vesper-uid',
        }
        const event = await insert(
            owner,
            EVENTS,
            eventIn(calendar, { ...texts, visibility: 'private' })
        )
        await update(owner, EVENTS, event.id, {
            title: 'Vesper second',
            start: 1_234_567_000,
            ends: 1_234_568_000,
            reminder_minutes: 4321,
            all_day: true,
            visibility: 'public',
        })
        await remove(owner, EVENTS, event.id)
        const entries = await entriesOf(event.id)
        expect(entries.map(entry => entry.verb).sort()).toEqual(['created', 'deleted', 'updated'])
        const all = JSON.stringify(entries)
        for (const value of [
            'Vesper',
            'vesper',
            '1234567',
            '4321',
            'INTERVAL=77',
            'private',
            'public',
        ]) {
            expect(all, value).not.toContain(value)
        }
        for (const entry of entries) {
            expect(entry).toMatchObject({ actor: owner.id, resource_label: null })
            expectHidden(entry, fieldsOf('events'))
        }
    })

    test('the audit log has no entry for a busy copy', async () => {
        const { owner, calendar, join } = await team(clients)
        const viewer = await join('viewer')
        const event = await insert(owner, EVENTS, eventIn(calendar, { visibility: 'private' }))
        const copy = (await rows(viewer, EVENTS)).find(row => row.busy_for === event.id)
        const copyId = String(copy?.id ?? expect.fail('no busy copy'))
        await update(owner, EVENTS, event.id, { ends: Number(event.ends) + 1 })
        await remove(owner, EVENTS, event.id)
        expect((await entriesOf(copyId)).map(entry => entry.verb)).toEqual([])
        expect(await entriesOf(event.id)).toHaveLength(3)
    })

    test('the audit log has no name of a calendar and no person of a guest', async () => {
        const { owner, calendar, event, join } = await team(clients)
        await update(owner, CALENDARS, calendar.id, {
            name: 'Vesper calendar',
            description: 'Vesper text',
        })
        const editor = await join('editor')
        await update(owner, MEMBERS, editor.membership, { role: 'viewer' })
        const guest = await insert(
            owner,
            GUESTS,
            guestOf(event, 'vesper@example.test', { name: 'Vesper Person' })
        )
        await update(owner, GUESTS, guest.id, { answer: 'tentative' })
        await remove(owner, GUESTS, guest.id)
        const invited = await invite(server, event, editor)
        await update(editor, GUESTS, invited.id, { answer: 'declined' })
        await remove(owner, CALENDARS, calendar.id)

        const entries = await entriesOf(calendar.id, guest.id, invited.id, editor.membership)
        const all = JSON.stringify(entries)
        const email = await emailOf(server, editor)
        for (const value of ['Vesper', 'vesper', email, 'tentative', 'declined']) {
            expect(all, value).not.toContain(value)
        }
        for (const entry of entries) {
            expect(entry.resource_label).toBeNull()
            if (entry.resource_type === CALENDARS) expectHidden(entry, fieldsOf('calendars'))
            if (entry.resource_type === GUESTS) expectHidden(entry, fieldsOf('guests'))
        }
        const role = entries.find(
            entry => entry.resource_id === editor.membership && entry.verb === 'updated'
        )
        expect(role?.changes).toMatchObject({ role: { before: 'editor', after: 'viewer' } })
        expect(new Set(entries.map(entry => entry.resource_type))).toEqual(
            new Set([CALENDARS, MEMBERS, GUESTS])
        )
    })
})
