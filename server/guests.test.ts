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
    taken,
    testClients,
    unseen,
    untilPasses,
    update,
} from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import {
    CALENDARS,
    calendarOf,
    EVENTS,
    emailOf,
    eventIn,
    GUESTS,
    guestOf,
    held,
    ids,
    invite,
    MEMBERS,
    team,
} from '../tests/server-helpers'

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

const subscribedEvent = { code: 'rejected', reason: 'subscribed_event' }

const get = async (id: string) => (await server.records.get(GUESTS, id)) ?? expect.fail('no guest')

async function request(
    fetch: TestServer['fetch'],
    path: string,
    body: object,
    method = 'POST'
): Promise<Row> {
    const answer = await fetch(path, {
        method,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
    })
    const text = await answer.text()
    expect(answer.ok, text).toBe(true)
    return text === '' ? {} : JSON.parse(text)
}

/** Changes the email of a user as the user does it: with the link of a mail to the new address. */
async function changeEmail(who: SignedInClient, email: string) {
    await request(who.fetch, '/api/auth/email/change/request', { email })
    // `mail` waits until the queue of auth is empty. An address can have older mails
    const mail = (await server.mail({ to: email, kind: 'email_change' })).at(-1)
    const token = String(mail?.link ?? expect.fail('no mail')).split('#token=')[1]
    await request(server.fetch, '/api/auth/email/change/confirm', { token })
}

/** The state after the person used a link of a mail to the address. */
const setVerified = (who: { id: string }, email_verified = true) =>
    server.records.update('users', who.id, { email_verified })

/** A user whose address is proved, so an address alone links to the account. */
async function verified() {
    const who = await clients.signIn('member')
    await setVerified(who)
    await settleJobs(server)
    return who
}

const disable = (who: { id: string }) =>
    request(admin.fetch, `/api/auth/admin/users/${who.id}`, { disabled: true }, 'PATCH')

/** A team, one more event, and a person who is no member and a guest of the event of the team. */
async function invited() {
    const world = await team(clients)
    const other = await insert(world.owner, EVENTS, eventIn(world.calendar))
    const guest = await verified()
    const email = await emailOf(server, guest)
    const row = await insert(world.owner, GUESTS, guestOf(world.event, email))
    return { ...world, other, guest, email, row }
}

describe('the server fields of a guest row', () => {
    test('the server writes the address in lower case, the user and the mark', async () => {
        const { owner, event } = await team(clients)
        const who = await verified()
        const email = await emailOf(server, who)
        const row = await insert(owner, GUESTS, guestOf(event, ` ${email.toUpperCase()} `))
        expect(await get(row.id)).toMatchObject({ email, user: who.id, is_private: false })
        await expect(insert(owner, GUESTS, guestOf(event, email))).rejects.toMatchObject(taken)
        const nobody = await insert(owner, GUESTS, guestOf(event, 'nobody@example.test'))
        expect(await get(nobody.id)).toMatchObject({ user: null })
        await update(owner, EVENTS, event.id, { visibility: 'private' })
        for (const { id } of [row, nobody]) {
            expect(await get(id)).toMatchObject({ is_private: true })
        }
        const late = await insert(owner, GUESTS, guestOf(event, 'late@example.test'))
        expect(await get(late.id)).toMatchObject({ is_private: true })
    })

    test('a new address of a row with no user sets the user, and the row stays with its event', async () => {
        const { owner, event, join } = await team(clients)
        const editor = await join('editor')
        await setVerified(editor)
        const row = await insert(owner, GUESTS, guestOf(event, 'nobody@example.test'))
        const email = await emailOf(server, editor)
        await update(editor, GUESTS, row.id, { email: email.toUpperCase() })
        expect(await get(row.id)).toMatchObject({ email, user: editor.id })
        await expect(update(editor, GUESTS, row.id, { event: newId() })).rejects.toMatchObject(
            denied
        )
    })

    // The guest of a user cannot go to another event. A writer can move a row with no user only between own events
    test('a row with no user moves only between events that the writer writes', async () => {
        const { owner, calendar, event, join } = await team(clients)
        const editor = await join('editor')
        const secret = await insert(owner, EVENTS, eventIn(calendar, { visibility: 'private' }))
        const row = await insert(owner, GUESTS, guestOf(event, 'nobody@example.test'))
        const foreign = await team(clients)
        await expect(
            update(editor, GUESTS, row.id, {
                event: foreign.event.id,
                calendar: foreign.calendar.id,
            })
        ).rejects.toMatchObject(denied)
        await update(editor, GUESTS, row.id, { event: secret.id })
        expect(await get(row.id)).toMatchObject({ event: secret.id, is_private: true })
    })
})

describe('a guest who is no member', () => {
    test('reads the event and the list, and not the calendar', async () => {
        const { owner, calendar, event, guest, row } = await invited()
        const second = await insert(owner, GUESTS, guestOf(event, 'ann@example.test'))
        expect(await ids(guest, EVENTS)).toEqual([event.id])
        expect(await ids(guest, GUESTS)).toEqual([row.id, second.id].sort())
        expect(await ids(guest, CALENDARS)).not.toContain(calendar.id)
        await expect(update(guest, CALENDARS, calendar.id, { name: 'x' })).rejects.toMatchObject(
            unseen
        )
    })

    test('a similar address reads nothing', async () => {
        const { owner, event } = await team(clients)
        const ann = await clients.signIn('member')
        const joann = await clients.signIn('member')
        await changeEmail(ann, 'ann@x.org')
        await changeEmail(joann, 'joann@x.org')
        await settleJobs(server)
        await insert(owner, GUESTS, guestOf(event, 'joann@x.org'))
        expect(await ids(joann, EVENTS)).toEqual([event.id])
        expect(await ids(ann, EVENTS)).toEqual([])
        expect(await ids(ann, GUESTS)).toEqual([])
    })

    test('changes only the own answer', async () => {
        const { owner, event, other, guest, row } = await invited()
        const second = await insert(owner, GUESTS, guestOf(event, 'ann@example.test'))
        await update(guest, GUESTS, row.id, { answer: 'accepted' })
        expect(await get(row.id)).toMatchObject({ answer: 'accepted' })
        const others: Row[] = [
            { name: 'x' },
            { email: 'b@example.test' },
            { role: 'organizer' },
            { event: other.id },
            { calendar: newId() },
            { user: null },
            { is_private: true },
        ]
        for (const values of others) {
            await expect(update(guest, GUESTS, row.id, values)).rejects.toMatchObject(denied)
        }
        await expect(
            update(guest, GUESTS, second.id, { answer: 'declined' })
        ).rejects.toMatchObject(denied)
        await expect(remove(guest, GUESTS, row.id)).rejects.toMatchObject(denied)
    })

    test('a guest of a subscribed calendar cannot answer', async () => {
        const { calendar, guest, row } = await invited()
        await server.records.update(CALENDARS, calendar.id, { is_subscribed: true })
        await expect(update(guest, GUESTS, row.id, { answer: 'accepted' })).rejects.toMatchObject(
            subscribedEvent
        )
        await server.records.update(GUESTS, row.id, { answer: 'declined' })
        expect(await get(row.id)).toMatchObject({ answer: 'declined' })
    })

    test('two answers at one time both stay', async () => {
        const { owner, event, guest, row } = await invited()
        const other = await verified()
        const theirs = await insert(owner, GUESTS, guestOf(event, await emailOf(server, other)))
        await Promise.all([
            update(guest, GUESTS, row.id, { answer: 'accepted' }),
            update(other, GUESTS, theirs.id, { answer: 'declined' }),
        ])
        expect(await get(row.id)).toMatchObject({ answer: 'accepted' })
        expect(await get(theirs.id)).toMatchObject({ answer: 'declined' })
    })

    test('a removed guest loses the event on an open subscription', async () => {
        const { owner, event, guest, row } = await invited()
        const events = await held(guest, EVENTS)
        const guests = await held(guest, GUESTS)
        expect([...events.keys()]).toEqual([event.id])
        await remove(owner, GUESTS, row.id)
        await untilPasses(() => {
            expect(events.size).toBe(0)
            expect(guests.size).toBe(0)
        })
    })
})

describe('a member whose access ends', () => {
    test('a removed member loses the events on an open subscription', async () => {
        const { owner, event, join } = await team(clients)
        const viewer = await join('viewer')
        const seen = await held(viewer, EVENTS)
        expect([...seen.keys()]).toEqual([event.id])
        await remove(owner, MEMBERS, viewer.membership)
        await untilPasses(() => expect(seen.size).toBe(0))
    })

    test('an editor who becomes a viewer loses a private event on an open subscription', async () => {
        const { owner, calendar, event, join } = await team(clients)
        const editor = await join('editor')
        const secret = await insert(owner, EVENTS, eventIn(calendar, { visibility: 'private' }))
        const seen = await held(editor, EVENTS)
        expect([...seen.keys()].sort()).toEqual([event.id, secret.id].sort())
        await update(owner, MEMBERS, editor.membership, { role: 'viewer' })
        await untilPasses(() => {
            expect(seen.has(secret.id)).toBe(false)
            const busy = [...seen.values()].filter(row => row.is_busy_copy === true)
            expect(busy.map(row => row.busy_for)).toEqual([secret.id])
        })
    })
})

describe('the user of an address', () => {
    const invitation = async (email: string) => {
        const world = await team(clients)
        const row = await insert(world.owner, GUESTS, guestOf(world.event, email))
        return { ...world, row }
    }

    // The probe of the security review: an admin makes an account for an outside address, with no mail to it
    test('an account with an unproved address reads nothing until the address is verified', async () => {
        const { event, row } = await invitation('later@example.test')
        await server.records.update(EVENTS, event.id, { visibility: 'private' })
        expect(await get(row.id)).toMatchObject({ user: null })
        const id = newId()
        await request(admin.fetch, '/api/auth/admin/users', {
            id,
            email: 'Later@example.test',
            role: 'member',
            sendMail: false,
        })
        await settleJobs(server)
        const person = await server.signInAs('later@example.test')
        const read = () => person.fetch(`/api/ferrobase/v1/records/${EVENTS}/${event.id}`)
        expect((await read()).status).toBe(404)
        expect(await get(row.id)).toMatchObject({ user: null })
        // A new row finds no user either, also after a new address of the row
        const second = await invitation('other@example.test')
        await update(second.owner, GUESTS, second.row.id, { email: 'later@example.test' })
        expect(await get(second.row.id)).toMatchObject({ user: null })
        await setVerified({ id })
        await settleJobs(server)
        expect(await get(row.id)).toMatchObject({ user: id })
        expect(await get(second.row.id)).toMatchObject({ user: id })
        expect((await read()).status).toBe(200)
    })

    test('a verified user who is disabled gets no row by the address', async () => {
        const who = await verified()
        const email = await emailOf(server, who)
        who.connection.close()
        await disable(who)
        const { row } = await invitation(email)
        expect(await get(row.id)).toMatchObject({ user: null })
        await setVerified(who, false)
        await setVerified(who)
        await settleJobs(server)
        expect(await get(row.id)).toMatchObject({ user: null })
    })

    test('a new address of a user moves the access: the old rows are free', async () => {
        const who = await verified()
        const old = await emailOf(server, who)
        const before = await invitation(old)
        const after = await invitation('moved@example.test')
        expect(await ids(who, EVENTS)).toEqual([before.event.id])
        await changeEmail(who, 'moved@example.test')
        await settleJobs(server)
        expect(await get(before.row.id)).toMatchObject({ user: null, email: old })
        expect(await get(after.row.id)).toMatchObject({ user: who.id })
        expect(await ids(who, EVENTS)).toEqual([after.event.id])
        // A later owner of the old address gets the rows
        const next = await clients.signIn('member')
        await changeEmail(next, old)
        await settleJobs(server)
        expect(await get(before.row.id)).toMatchObject({ user: next.id })
        expect(await ids(next, EVENTS)).toEqual([before.event.id])
        expect(await ids(who, EVENTS)).toEqual([after.event.id])
    })

    test('150 rows of one address all get the user', async () => {
        const { owner, calendar } = await team(clients)
        const who = await clients.signIn('member')
        const events = Array.from({ length: 150 }, () => eventIn(calendar))
        await owner.connection.write(
            events.map(row => ({ op: 'insert' as const, collection: EVENTS, row }))
        )
        await owner.connection.write(
            events.map(event => ({
                op: 'insert' as const,
                collection: GUESTS,
                row: guestOf(event, 'many@example.test'),
            }))
        )
        await changeEmail(who, 'many@example.test')
        await settleJobs(server)
        const mine = (await rows(who, GUESTS)).filter(row => row.user === who.id)
        expect(mine).toHaveLength(150)
    })

    test('a deleted user has no row', async () => {
        const who = await verified()
        const { row } = await invitation(await emailOf(server, who))
        who.connection.close()
        await request(admin.fetch, `/api/auth/admin/users/${who.id}`, {}, 'DELETE')
        await settleJobs(server)
        expect(await get(row.id)).toMatchObject({ user: null })
    })
})

// An organization with no mail: a normal account is never verified, so the writer names the person of the picker
describe('a person whom the writer names', () => {
    const wrongPerson = { code: 'rejected', reason: 'wrong_person' }

    async function named() {
        const world = await team(clients)
        const who = await clients.signIn('member')
        const email = await emailOf(server, who)
        return { ...world, who, email }
    }

    test('reads the event with no verified address', async () => {
        const { owner, event, who, email } = await named()
        await server.records.update(EVENTS, event.id, { visibility: 'private' })
        const row = await insert(
            owner,
            GUESTS,
            guestOf(event, email.toUpperCase(), { user: who.id })
        )
        expect(await get(row.id)).toMatchObject({ email, user: who.id })
        expect(await ids(who, EVENTS)).toEqual([event.id])
    })

    test('can be the writer', async () => {
        const { owner, event } = await team(clients)
        const email = await emailOf(server, owner)
        const row = await insert(owner, GUESTS, guestOf(event, email, { user: owner.id }))
        expect(await get(row.id)).toMatchObject({ user: owner.id })
    })

    test('stays linked when a job runs and the address is the same', async () => {
        const { owner, event, who, email } = await named()
        const row = await insert(owner, GUESTS, guestOf(event, email, { user: who.id }))
        await setVerified(who)
        await settleJobs(server)
        await setVerified(who, false)
        await settleJobs(server)
        expect(await get(row.id)).toMatchObject({ user: who.id })
    })

    test('is refused with another address, disabled, deleted or unknown', async () => {
        const { owner, event, who, email } = await named()
        const refused = (address: string, user: string) =>
            expect(insert(owner, GUESTS, guestOf(event, address, { user }))).rejects.toMatchObject(
                wrongPerson
            )
        await refused('else@example.test', who.id)
        await refused(email, newId())
        who.connection.close()
        await disable(who)
        await refused(email, who.id)
        await request(admin.fetch, `/api/auth/admin/users/${who.id}`, {}, 'DELETE')
        await refused(email, who.id)
        expect(await ids(owner, GUESTS)).toEqual([])
    })

    test('is refused on a row in a calendar that the user does not write', async () => {
        const { event } = await team(clients)
        const attacker = await clients.signIn('member')
        const own = await insert(attacker, CALENDARS, calendarOf(attacker))
        const email = await emailOf(server, attacker)
        for (const calendar of [event.calendar, own.id]) {
            const row = guestOf({ id: event.id, calendar }, email, { user: attacker.id })
            await expect(insert(attacker, GUESTS, row)).rejects.toMatchObject(denied)
        }
    })

    test('is set only at the create: no client writes `user` or the mark later', async () => {
        const { owner, event, who, email, join } = await named()
        const viewer = await join('viewer')
        const linked = await insert(owner, GUESTS, guestOf(event, email, { user: who.id }))
        const free = await insert(owner, GUESTS, guestOf(event, 'nobody@example.test'))
        const ofViewer = await invite(server, event, viewer)
        const attempts: [SignedInClient, string, Row][] = [
            [who, linked.id, { user: null }],
            [who, linked.id, { user: viewer.id }],
            [viewer, ofViewer.id, { user: who.id }],
            [viewer, free.id, { user: viewer.id }],
            [owner, linked.id, { user: null }],
            [owner, free.id, { user: owner.id }],
            [who, linked.id, { added_at: null }],
            [owner, linked.id, { added_at: null }],
        ]
        for (const [client, id, set] of attempts) {
            await expect(update(client, GUESTS, id, set)).rejects.toMatchObject(denied)
        }
        await expect(
            insert(owner, GUESTS, guestOf(event, 'late@example.test', { added_at: 1 }))
        ).rejects.toMatchObject(denied)
        expect(await get(linked.id)).toMatchObject({ user: who.id })
    })
})
