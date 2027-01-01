// The calendars over CalDAV, as a phone uses them: HTTP Basic with an app password
import { newId, type Row, type WriteOp } from '@ferrobase/client'
import {
    insert,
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
import { MOST_ROWS_DELETED_AT_ONCE } from '../shared/write-limits'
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
    type Role,
} from '../tests/server-helpers'

const DAY = 24 * HOUR
const START = Date.UTC(2027, 2, 1, 9)
/** A word that is in each text of a private event, and in no text that a viewer may get. */
const SECRET = 'Quillon'

type Role3 = 'owner' | 'member' | 'guest'

/** A user with a session for the web app and an app password for a phone. */
interface Phone extends SignedInClient {
    basic: string
}

let server: TestServer
let clients: ReturnType<typeof testClients>
let admin: Phone

beforeAll(async () => {
    server = await startWithJobs(() => startCoreServer())
    clients = testClients(server)
    admin = await newPhone('owner')
})

afterAll(async () => {
    clients?.close()
    await server?.stop()
})

async function newPhone(role: Role3 = 'member'): Promise<Phone> {
    const user = await clients.signIn(role)
    await settleJobs(server)
    const made = await user.fetch('/api/auth/app-passwords', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Phone', scopes: ['dav'] }),
    })
    expect(made.status).toBeLessThan(300)
    const { password } = (await made.json()) as { password: string }
    const email = await emailOf(server, user)
    const basic = `Basic ${Buffer.from(`${email}:${password}`).toString('base64')}`
    return { ...user, basic }
}

interface Request {
    headers?: Record<string, string>
    body?: string
}

async function dav(phone: Phone, method: string, path: string, { headers, body }: Request = {}) {
    const answer = await server.fetch(path, {
        method,
        headers: { authorization: phone.basic, ...headers },
        body,
        redirect: 'manual',
    })
    return { status: answer.status, etag: answer.headers.get('etag'), text: await answer.text() }
}

const homeOf = (user: { id: string }) => `/dav/cal/${user.id}/`
const pathOf = (user: { id: string }, calendar: { id: string }) =>
    `${homeOf(user)}calendar/${calendar.id}/`

const NS =
    'xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav" xmlns:A="http://apple.com/ns/ical/"'

const xml = (phone: Phone, method: string, path: string, body: string, depth = '1') =>
    dav(phone, method, path, {
        headers: { 'content-type': 'application/xml', depth },
        body,
    })

const LISTED = `<D:propfind ${NS}><D:prop><D:getetag/><D:displayname/><D:resourcetype/><D:current-user-privilege-set/><A:calendar-color/><C:calendar-data/></D:prop></D:propfind>`
const propfind = (phone: Phone, path: string, depth = '1') =>
    xml(phone, 'PROPFIND', path, LISTED, depth)

const report = (phone: Phone, path: string, body: string, depth = '1') =>
    xml(phone, 'REPORT', path, body, depth)

const multiget = (phone: Phone, path: string, hrefs: string[]) =>
    report(
        phone,
        path,
        `<C:calendar-multiget ${NS}><D:prop><D:getetag/><C:calendar-data/></D:prop>${hrefs.map(href => `<D:href>${href}</D:href>`).join('')}</C:calendar-multiget>`
    )

const query = (phone: Phone, path: string, filter = '') =>
    report(
        phone,
        path,
        `<C:calendar-query ${NS}><D:prop><D:getetag/><C:calendar-data/></D:prop><C:filter><C:comp-filter name="VCALENDAR"><C:comp-filter name="VEVENT">${filter}</C:comp-filter></C:comp-filter></C:filter></C:calendar-query>`
    )

const summaryHas = (text: string) =>
    `<C:prop-filter name="SUMMARY"><C:text-match>${text}</C:text-match></C:prop-filter>`

const freeBusy = (phone: Phone, path: string) =>
    report(
        phone,
        path,
        `<C:free-busy-query ${NS}><C:time-range start="20270101T000000Z" end="20271231T000000Z"/></C:free-busy-query>`
    )

async function sync(phone: Phone, path: string, token = '') {
    const answer = await report(
        phone,
        path,
        `<D:sync-collection ${NS}><D:sync-token>${token}</D:sync-token><D:sync-level>1</D:sync-level><D:prop><D:getetag/><C:calendar-data/></D:prop></D:sync-collection>`,
        '0'
    )
    expect(answer.status, answer.text).toBe(207)
    const next = /<D:sync-token>([^<]+)<\/D:sync-token>/.exec(answer.text)?.[1]
    if (next === undefined) throw new Error(`no sync token in ${answer.text}`)
    return { token: next, text: answer.text }
}

const put = (phone: Phone, path: string, body: string) =>
    dav(phone, 'PUT', path, { headers: { 'content-type': 'text/calendar' }, body })

const mkcalendar = (phone: Phone, path: string, name: string) =>
    xml(
        phone,
        'MKCALENDAR',
        path,
        `<C:mkcalendar ${NS}><D:set><D:prop><D:displayname>${name}</D:displayname></D:prop></D:set></C:mkcalendar>`,
        '0'
    )

const proppatch = (phone: Phone, path: string, prop: string) =>
    xml(
        phone,
        'PROPPATCH',
        path,
        `<D:propertyupdate ${NS}><D:set><D:prop>${prop}</D:prop></D:set></D:propertyupdate>`,
        '0'
    )

const colorPatch = (phone: Phone, path: string, color: string) =>
    proppatch(phone, path, `<A:calendar-color>${color}</A:calendar-color>`)

const transfer = (phone: Phone, method: 'MOVE' | 'COPY', from: string, to: string) =>
    dav(phone, method, from, { headers: { destination: to } })

const vcalendar = (...lines: string[]) =>
    ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//x//EN', ...lines, 'END:VCALENDAR', ''].join(
        '\r\n'
    )

const vevent = (uid: string, ...lines: string[]) => [
    'BEGIN:VEVENT',
    `UID:${uid}`,
    'DTSTAMP:20270101T000000Z',
    ...lines,
    'END:VEVENT',
]

const TIMES = ['DTSTART:20270301T090000Z', 'DTEND:20270301T100000Z']

const ics = (uid: string, summary = 'From phone', ...more: string[]) =>
    vcalendar(...vevent(uid, ...TIMES, `SUMMARY:${summary}`, ...more))

/** The property lines of a text, unfolded. */
const linesOf = (text: string) => text.replace(/\r\n[ \t]/g, '').split('\r\n')

const eventsOf = async (who: SignedInClient, calendar: { id: string }) =>
    (await rows(who, EVENTS)).filter(row => row.calendar === calendar.id)

const calendarRows = async (who: SignedInClient) => rows(who, CALENDARS)

const personalOf = async (who: SignedInClient) => {
    const found = (await calendarRows(who)).find(row => row.personal_for === who.id)
    if (found === undefined) throw new Error(`${who.id} has no personal calendar`)
    return { id: String(found.id) }
}

/** A new calendar of `owner`, and `join` for a member with each role. */
async function team(owner?: Phone) {
    const who = owner ?? (await newPhone())
    const calendar = await insert(who, CALENDARS, calendarOf(who, { color: '#101010' }))
    const join = async (role: Role, member?: Phone) => {
        const joined = member ?? (await newPhone())
        const { id } = await insert(who, MEMBERS, memberOf(calendar, joined, role))
        return { ...joined, membership: String(id) }
    }
    return { owner: who, calendar, join, path: pathOf(who, calendar) }
}

/** A PUT of a new event of the phone: its path and its row. */
async function fromPhone(
    phone: Phone,
    calendar: { id: string },
    body: (uid: string) => string = uid => ics(uid)
) {
    const uid = newId()
    const path = `${pathOf(phone, calendar)}${newId()}.ics`
    const answer = await put(phone, path, body(uid))
    expect(answer.status, answer.text).toBe(201)
    const row = (await eventsOf(phone, calendar)).find(found => found.ical_uid === uid)
    if (row === undefined) throw new Error(`no event has the UID ${uid}`)
    return { uid, path, id: String(row.id), row }
}

const eventRow = async (id: string) => (await server.records.get(EVENTS, id)) as Row

const setAccess = (user: { id: string }, access: 'readonly' | 'none') =>
    insert(admin, 'core/org_pkg_access', { id: newId(), user: user.id, pkg: 'calendar', access })

async function disable(who: SignedInClient) {
    const answer = await admin.fetch(`/api/auth/admin/users/${who.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ disabled: true }),
    })
    expect(answer.status).toBe(200)
}

describe('the home', () => {
    test('the address of a phone set-up works', async () => {
        const answer = await server.fetch('/.well-known/caldav', { redirect: 'manual' })
        expect(answer.status).toBe(301)
        expect(answer.headers.get('location')).toBe('/dav/')
    })

    test('the home lists the own, the shared and no other calendar', async () => {
        const me = await newPhone()
        const mine = await personalOf(me)
        const shared = await team()
        const viewer = await shared.join('viewer', me)
        await update(me, MEMBERS, viewer.membership, { color: '#abcdef' })
        const other = await team()

        const answer = await propfind(me, homeOf(me))
        expect(answer.status, answer.text).toBe(207)
        expect(answer.text).toContain(pathOf(me, mine))
        expect(answer.text).toContain(pathOf(me, shared.calendar))
        expect(answer.text).not.toContain(other.calendar.id)

        const own = await propfind(me, pathOf(me, shared.calendar), '0')
        expect(own.text).toContain('#abcdef')
        expect(own.text).not.toContain('#101010')
        const theirs = await propfind(shared.owner, shared.path, '0')
        expect(theirs.text).toContain('#101010')
    })

    test('the home of another user is refused', async () => {
        const me = await newPhone()
        const other = await team()
        const answer = await propfind(me, homeOf(other.owner))
        expect([403, 404]).toContain(answer.status)
        expect(answer.text).not.toContain(other.calendar.id)
    })

    test('a wrong password gives 401', async () => {
        const me = await newPhone()
        const wrong = { ...me, basic: `Basic ${Buffer.from('a@b.test:no').toString('base64')}` }
        expect((await propfind(wrong, homeOf(me))).status).toBe(401)
        expect((await server.fetch(homeOf(me), { method: 'PROPFIND' })).status).toBe(401)
    })
})

describe('the events', () => {
    test('a PUT makes an event, a second PUT changes it, a DELETE takes it away', async () => {
        const { owner, calendar } = await team()
        const { uid, path, id, row } = await fromPhone(owner, calendar)
        expect(row).toMatchObject({
            title: 'From phone',
            start: START,
            ends: START + HOUR,
            recurrence_end: START + HOUR,
            visibility: 'default',
            created_by: owner.id,
        })
        const changed = await put(owner, path, ics(uid, 'Changed'))
        expect(changed.status, changed.text).toBe(204)
        expect(await eventRow(id)).toMatchObject({ title: 'Changed', created_by: owner.id })
        expect((await dav(owner, 'DELETE', path)).status).toBe(204)
        expect(await server.records.get(EVENTS, id)).toBeNull()
        expect((await dav(owner, 'GET', path)).status).toBe(404)
    })

    test('a PUT of an editor keeps the creator of the event', async () => {
        const { owner, calendar, join } = await team()
        const editor = await join('editor')
        const { uid, id, path } = await fromPhone(owner, calendar)
        const name = path.slice(path.lastIndexOf('/') + 1)
        const answer = await put(editor, `${pathOf(editor, calendar)}${name}`, ics(uid, 'Changed'))
        expect(answer.status, answer.text).toBe(204)
        expect(await eventRow(id)).toMatchObject({ title: 'Changed', created_by: owner.id })
    })

    test('the stored text is for the phone only', async () => {
        const { owner, calendar } = await team()
        const { id, path } = await fromPhone(owner, calendar)
        expect(await eventRow(id)).toMatchObject({ dav_name: path.split('/').at(-1) })
        const seen = (await eventsOf(owner, calendar))[0]
        expect(seen).not.toHaveProperty('ics')
        expect(seen).not.toHaveProperty('ics_mark')
    })

    test('an event of the web has a text', async () => {
        const { owner, calendar, path } = await team()
        const add = (values: Row) => insert(owner, EVENTS, eventIn(calendar, values))
        const textOf = async (event: { id: string }) => {
            const answer = await dav(owner, 'GET', `${path}${event.id}.ics`)
            expect(answer.status, answer.text).toBe(200)
            return linesOf(answer.text)
        }

        const timed = await add({ title: 'Timed' })
        expect(await textOf(timed)).toEqual(
            expect.arrayContaining([
                'SUMMARY:Timed',
                'DTSTART:20270301T090000Z',
                'DTEND:20270301T100000Z',
            ])
        )
        // `ends` of an all-day event is the day after its last day
        const first = Date.UTC(2027, 2, 1)
        const days = await add({
            title: 'Days',
            start: first,
            ends: first + 2 * DAY,
            all_day: true,
        })
        expect(await textOf(days)).toEqual(
            expect.arrayContaining(['DTSTART;VALUE=DATE:20270301', 'DTEND;VALUE=DATE:20270303'])
        )
        const series = await add({ title: 'Series', recurrence: 'FREQ=WEEKLY;BYDAY=MO' })
        expect(await textOf(series)).toEqual(
            expect.arrayContaining(['SUMMARY:Series', 'RRULE:FREQ=WEEKLY;BYDAY=MO'])
        )
    })

    test('a web edit keeps the alarm, the guests and the changed instances', async () => {
        const { owner, calendar } = await team()
        const { path, id } = await fromPhone(owner, calendar, uid =>
            vcalendar(
                ...vevent(
                    uid,
                    ...TIMES,
                    'SUMMARY:Standup',
                    'RRULE:FREQ=DAILY;COUNT=10',
                    'EXDATE:20270303T090000Z',
                    'ATTENDEE;CN=Ann:mailto:ann@example.test',
                    'X-CUSTOM:kept',
                    'BEGIN:VALARM',
                    'ACTION:DISPLAY',
                    'DESCRIPTION:Reminder',
                    'TRIGGER:-PT15M',
                    'END:VALARM'
                ),
                ...vevent(
                    uid,
                    'RECURRENCE-ID:20270302T090000Z',
                    'DTSTART:20270302T110000Z',
                    'DTEND:20270302T120000Z',
                    'SUMMARY:Standup moved'
                )
            )
        )
        await update(owner, EVENTS, id, { title: 'Renamed', location: 'Room 2' })
        const lines = linesOf((await dav(owner, 'GET', path)).text)
        expect(lines).toEqual(
            expect.arrayContaining([
                'SUMMARY:Renamed',
                'LOCATION:Room 2',
                'RRULE:FREQ=DAILY;COUNT=10',
                'EXDATE:20270303T090000Z',
                'ATTENDEE;CN=Ann:mailto:ann@example.test',
                'X-CUSTOM:kept',
                'TRIGGER:-PT15M',
                'RECURRENCE-ID:20270302T090000Z',
                'DTSTART:20270302T110000Z',
                'SUMMARY:Standup moved',
            ])
        )
    })

    test('a description and a place that the web removes leave the text', async () => {
        const { owner, calendar } = await team()
        const { path, id } = await fromPhone(owner, calendar, uid =>
            ics(
                uid,
                'Notes',
                'DESCRIPTION:First text',
                'LOCATION:First place',
                'DESCRIPTION;LANGUAGE=en:Second text',
                'LOCATION;LANGUAGE=en:Second place'
            )
        )
        await update(owner, EVENTS, id, { description: '', location: null })
        const answer = await dav(owner, 'GET', path)
        expect(answer.text).not.toMatch(/First|Second|DESCRIPTION|LOCATION/)
        expect((await multiget(owner, pathOf(owner, calendar), [path])).text).not.toMatch(
            /First|Second/
        )
    })

    test('an event that a phone marks as private is private in the app', async () => {
        const { owner, calendar } = await team()
        const marked = async (line: string[]) =>
            (await fromPhone(owner, calendar, uid => ics(uid, 'Class', ...line))).row.visibility
        expect(await marked(['CLASS:PRIVATE'])).toBe('private')
        expect(await marked(['CLASS:CONFIDENTIAL'])).toBe('private')
        expect(await marked(['CLASS:PUBLIC'])).toBe('public')
        expect(await marked([])).toBe('default')
    })

    // So a reader of `busy_status` compares with the words of `shared/busy-status.ts` only
    test('the TRANSP word of a phone is the status of the row, in capitals', async () => {
        const { owner, calendar } = await team()
        const status = async (line: string) =>
            (await fromPhone(owner, calendar, uid => ics(uid, 'Walk', line))).row.busy_status
        expect(await status('TRANSP:TRANSPARENT')).toBe('TRANSPARENT')
        expect(await status('TRANSP:transparent')).toBe('TRANSPARENT')
    })

    test('a phone edit of an event that the web made private stays private', async () => {
        const { owner, calendar, path } = await team()
        const made = await insert(owner, EVENTS, eventIn(calendar, { title: 'Web' }))
        await update(owner, EVENTS, made.id, { visibility: 'private' })
        const marked = await fromPhone(owner, calendar, uid => ics(uid, 'Phone', 'CLASS:PUBLIC'))
        await update(owner, EVENTS, marked.id, { visibility: 'private' })

        const href = `${path}${made.id}.ics`
        const text = (await dav(owner, 'GET', href)).text
        const edited = await put(owner, href, text.replace('SUMMARY:Web', 'SUMMARY:Edited'))
        expect(edited.status, edited.text).toBe(204)
        expect(await eventRow(String(made.id))).toMatchObject({
            title: 'Edited',
            visibility: 'private',
        })
        // Some apps add the default class to each text that they send
        const again = (await dav(owner, 'GET', href)).text
        const withClass = again.replace('SUMMARY:Edited', 'CLASS:PUBLIC\r\nSUMMARY:Twice')
        expect((await put(owner, href, withClass)).status).toBe(204)
        expect(await eventRow(String(made.id))).toMatchObject({
            title: 'Twice',
            visibility: 'private',
        })
        const old = (await dav(owner, 'GET', marked.path)).text
        expect((await put(owner, marked.path, old.replace('Phone', 'Later'))).status).toBe(204)
        expect(await eventRow(marked.id)).toMatchObject({ title: 'Later', visibility: 'private' })
    })

    test('a move to another calendar keeps a private event private, and its creator', async () => {
        const { owner, calendar, join, path } = await team()
        const editor = await join('editor')
        const second = await insert(editor, CALENDARS, calendarOf(editor))
        const made = await insert(owner, EVENTS, eventIn(calendar, { visibility: 'private' }))
        const from = `${pathOf(editor, calendar)}${made.id}.ics`
        const moved = await transfer(editor, 'MOVE', from, `${pathOf(editor, second)}moved.ics`)
        expect(moved.status, moved.text).toBe(201)
        expect(await eventRow(String(made.id))).toMatchObject({
            calendar: second.id,
            visibility: 'private',
            created_by: owner.id,
        })
        expect((await dav(owner, 'GET', `${path}${made.id}.ics`)).status).toBe(404)
    })

    test('a viewer moves no event out, and no event goes into a calendar of which one is a viewer', async () => {
        const { owner, calendar, event, join } = await team().then(async world => ({
            ...world,
            event: await insert(world.owner, EVENTS, eventIn(world.calendar)),
        }))
        const viewer = await join('viewer')
        const mine = await personalOf(viewer)
        const own = await fromPhone(viewer, mine)
        const out = await transfer(
            viewer,
            'MOVE',
            `${pathOf(viewer, calendar)}${event.id}.ics`,
            `${pathOf(viewer, mine)}out.ics`
        )
        expect(out.status, out.text).toBe(403)
        const into = await transfer(viewer, 'MOVE', own.path, `${pathOf(viewer, calendar)}in.ics`)
        expect(into.status, into.text).toBe(403)
        expect(await eventRow(String(event.id))).toMatchObject({ calendar: calendar.id })
        expect(await eventRow(own.id)).toMatchObject({ calendar: mine.id })
        expect(await eventsOf(owner, calendar)).toHaveLength(1)
    })
})

/** A team with a viewer, and a private event that the phone of the owner made. */
async function hidden() {
    const world = await team()
    const viewer = await world.join('viewer')
    const view = pathOf(viewer, world.calendar)
    const secret = await fromPhone(world.owner, world.calendar, uid =>
        ics(
            uid,
            `${SECRET} title`,
            `DESCRIPTION:${SECRET} text`,
            `LOCATION:${SECRET} place`,
            'CLASS:PRIVATE'
        )
    )
    const copy = (await eventsOf(viewer, world.calendar)).find(row => row.busy_for === secret.id)
    if (copy === undefined) throw new Error('no busy copy')
    return {
        ...world,
        viewer,
        view,
        secret,
        copy: String(copy.id),
        copyPath: `${view}${copy.dav_name}`,
        secretPath: `${view}${secret.path.split('/').at(-1)}`,
    }
}

describe('a viewer of a private event', () => {
    test('gets Busy in the listing and in GET', async () => {
        const { viewer, view, copyPath, secretPath } = await hidden()
        const listed = await propfind(viewer, view)
        expect(listed.status, listed.text).toBe(207)
        // A PROPFIND of `dav` gives no `calendar-data`, so it has no text at all
        expect(listed.text).toContain(copyPath)
        expect(listed.text).not.toContain('BEGIN:VCALENDAR')
        expect(listed.text).not.toContain(secretPath)
        expect(listed.text).not.toContain(SECRET)
        const got = await dav(viewer, 'GET', copyPath)
        expect(got.status).toBe(200)
        expect(linesOf(got.text)).toContain('SUMMARY:Busy')
        expect(got.text).not.toContain(SECRET)
        const other = await dav(viewer, 'GET', secretPath)
        expect(other.status).toBe(404)
        expect(other.text).not.toContain(SECRET)
    })

    test('gets no text by a report', async () => {
        const { viewer, view, copyPath, secretPath } = await hidden()
        const many = await multiget(viewer, view, [copyPath, secretPath])
        expect(many.status, many.text).toBe(207)
        expect(many.text).toContain('SUMMARY:Busy')
        expect(many.text).toContain('404 Not Found')
        const all = await query(viewer, view)
        expect(all.status, all.text).toBe(207)
        expect(all.text).toContain('SUMMARY:Busy')
        const found = await query(viewer, view, summaryHas(SECRET))
        expect(found.status, found.text).toBe(207)
        expect(found.text).not.toContain('<D:href>')
        // The same filter finds the copy by its own word
        expect((await query(viewer, view, summaryHas('Busy'))).text).toContain(copyPath)
        // `dav` names this report in the properties of a calendar and refuses it, so it gives nothing
        const busy = await freeBusy(viewer, view)
        expect(busy.status, busy.text).toBe(403)
        expect(busy.text).toContain('supported_report')
        const synced = await sync(viewer, view)
        expect(synced.text).toContain('SUMMARY:Busy')
        for (const answer of [many, all, found, busy, synced]) {
            expect(answer.text).not.toContain(SECRET)
        }
    })

    test('the owner finds the text by the same query', async () => {
        const { owner, path } = await hidden()
        expect((await query(owner, path, summaryHas(SECRET))).text).toContain(SECRET)
    })

    test('an event that becomes private goes away on the phone of a viewer, and Busy comes', async () => {
        const { owner, calendar, join } = await team()
        const viewer = await join('viewer')
        const view = pathOf(viewer, calendar)
        const made = await fromPhone(owner, calendar, uid => ics(uid, `${SECRET} plan`))
        const href = `${view}${made.path.split('/').at(-1)}`
        const first = await sync(viewer, view)
        expect(first.text).toContain(SECRET)

        await update(owner, EVENTS, made.id, { visibility: 'private' })
        const next = await sync(viewer, view, first.token)
        expect(next.text).toContain(href)
        expect(next.text).toContain('404 Not Found')
        expect(next.text).toContain('SUMMARY:Busy')
        expect(next.text).not.toContain(SECRET)
        expect((await dav(viewer, 'GET', href)).status).toBe(404)
        const [copy] = await eventsOf(viewer, calendar)

        await update(owner, EVENTS, made.id, { visibility: 'default' })
        const back = await sync(viewer, view, next.token)
        expect(back.text).toContain(SECRET)
        expect(back.text).toContain(`${view}${copy.dav_name}`)
        expect(back.text).not.toContain('SUMMARY:Busy')
    })

    test('a series with one private instance gives no text of it', async () => {
        const { owner, calendar, join } = await team()
        const viewer = await join('viewer')
        const view = pathOf(viewer, calendar)
        const { path } = await fromPhone(owner, calendar, uid =>
            vcalendar(
                ...vevent(uid, ...TIMES, 'SUMMARY:Public series', 'RRULE:FREQ=DAILY;COUNT=5'),
                ...vevent(
                    uid,
                    'RECURRENCE-ID:20270302T090000Z',
                    'DTSTART:20270302T110000Z',
                    'DTEND:20270302T120000Z',
                    `SUMMARY:${SECRET} instance`,
                    'CLASS:PRIVATE'
                )
            )
        )
        const href = `${view}${path.split('/').at(-1)}`
        const answers = [
            await propfind(viewer, view),
            await multiget(viewer, view, [href]),
            await query(viewer, view),
            await freeBusy(viewer, view),
            await dav(viewer, 'GET', href),
        ]
        for (const answer of answers) {
            expect(answer.text).not.toContain(SECRET)
            expect(answer.text).not.toContain('Public series')
        }
        expect((await sync(viewer, view)).text).not.toContain(SECRET)
        expect((await query(viewer, view)).text).toContain('SUMMARY:Busy')
    })

    test('cannot PUT, and learns nothing by a UID', async () => {
        const { viewer, view, secret, copyPath } = await hidden()
        const mine = await personalOf(viewer)
        // The viewer reads the copy, so `dav` names it for its own UID. The UID of the private event is no conflict for
        // a viewer, so its answer is the same as for each other new event
        const known = await put(viewer, `${view}${newId()}.ics`, ics(`busy:${secret.id}`))
        expect(known.status, known.text).toBe(409)
        expect(known.text).toContain(`<D:href>${copyPath}</D:href>`)
        const attempts = [
            await put(viewer, `${view}${newId()}.ics`, ics(newId())),
            await put(viewer, copyPath, ics(`busy:${secret.id}`)),
            await put(viewer, `${view}${newId()}.ics`, ics(secret.uid)),
            await dav(viewer, 'DELETE', copyPath),
        ]
        for (const answer of attempts) {
            expect(answer.status, answer.text).toBe(403)
        }
        for (const answer of [known, ...attempts]) {
            expect(answer.text).not.toContain(secret.path.split('/').at(-1))
            expect(answer.text).not.toContain(SECRET)
        }
        // A copy of a busy copy would be an event with its reserved UID
        const copied = await transfer(viewer, 'COPY', copyPath, `${pathOf(viewer, mine)}copy.ics`)
        expect(copied.status, copied.text).toBe(403)
        expect(await eventsOf(viewer, mine)).toEqual([])
        expect(await eventRow(secret.id)).toMatchObject({ title: `${SECRET} title` })
    })

    test('the calendar of a viewer is read-only in its properties', async () => {
        const { calendar, join, owner, path } = await team()
        const viewer = await join('viewer')
        const editor = await join('editor')
        const privileges = async (who: Phone, at: string) => {
            const answer = await propfind(who, at, '0')
            return [...answer.text.matchAll(/<D:privilege><D:([a-z-]+)\/>/g)].map(found => found[1])
        }
        const ofViewer = await privileges(viewer, pathOf(viewer, calendar))
        expect(ofViewer).toContain('read')
        for (const right of ['write', 'write-content', 'bind', 'unbind']) {
            expect(ofViewer).not.toContain(right)
        }
        expect(await privileges(editor, pathOf(editor, calendar))).toContain('bind')
        expect(await privileges(owner, path)).toContain('bind')
    })
})

describe('the address of a busy copy', () => {
    const hrefsOf = (text: string) =>
        [...text.matchAll(/<D:href>([^<]+\.ics)<\/D:href>/g)].map(found => found[1]).sort()

    test('a PUT of an editor at the id of the copy gives no second resource there', async () => {
        const { calendar, join, viewer, view, copy } = await hidden()
        const editor = await join('editor')
        const atId = await put(
            editor,
            `${pathOf(editor, calendar)}${copy}.ics`,
            ics(newId(), 'At the id')
        )
        expect(atId.status, atId.text).toBe(201)
        const hrefs = hrefsOf((await propfind(viewer, view)).text)
        expect(hrefs).toHaveLength(2)
        expect(new Set(hrefs).size).toBe(2)
    })

    test('a PUT of an editor at the name of the copy is refused', async () => {
        const { calendar, join, viewer, view, copy } = await hidden()
        const editor = await join('editor')
        const name = String((await eventRow(copy)).dav_name)
        expect(name).not.toBe(`${copy}.ics`)
        const atName = await put(
            editor,
            `${pathOf(editor, calendar)}${name}`,
            ics(newId(), 'At the name')
        )
        // The unique index on the name of a calendar: `dav` says only that there is a conflict
        expect(atName.status, atName.text).toBe(409)
        expect(atName.text).not.toContain(SECRET)
        expect(hrefsOf((await propfind(viewer, view)).text)).toEqual([`${view}${name}`])
        expect((await dav(viewer, 'GET', `${view}${name}`)).text).toContain('SUMMARY:Busy')
    })
})

describe('the writes of a phone', () => {
    test('an editor cannot use a reserved UID', async () => {
        const { calendar, join, secret } = await hidden()
        const editor = await join('editor')
        const answer = await put(
            editor,
            `${pathOf(editor, calendar)}${newId()}.ics`,
            ics(`busy:${secret.id}`)
        )
        expect(answer.status, answer.text).toBe(403)
    })

    test('a subscribed calendar is read-only for its owner', async () => {
        const { owner, calendar, path } = await team()
        const { uid, path: href, id } = await fromPhone(owner, calendar)
        await server.records.update(CALENDARS, calendar.id, { is_subscribed: true })
        expect((await put(owner, `${path}new.ics`, ics(newId()))).status).toBe(403)
        expect((await put(owner, href, ics(uid, 'Changed'))).status).toBe(403)
        expect((await dav(owner, 'DELETE', href)).status).toBe(403)
        expect((await dav(owner, 'GET', href)).status).toBe(200)
        expect(await eventRow(id)).toMatchObject({ title: 'From phone' })
    })

    test('a calendar that is being deleted takes no event', async () => {
        const { owner, calendar, path } = await team()
        await server.records.update(CALENDARS, calendar.id, { is_deleting: true })
        const answer = await put(owner, `${path}new.ics`, ics(newId()))
        expect(answer.status, answer.text).toBe(403)
        expect(await eventsOf(owner, calendar)).toEqual([])
    })

    test('MKCALENDAR makes a calendar of the user', async () => {
        const me = await newPhone()
        const answer = await mkcalendar(me, `${homeOf(me)}calendar/${newId()}/`, 'Work')
        expect(answer.status, answer.text).toBe(201)
        const made = (await calendarRows(me)).find(row => row.name === 'Work')
        expect(made).toMatchObject({ owner: me.id, personal_for: null, is_subscribed: false })
    })

    test('MKCALENDAR of a guest of the organization is refused', async () => {
        const guest = await newPhone('guest')
        const answer = await mkcalendar(guest, `${homeOf(guest)}calendar/${newId()}/`, 'Work')
        expect(answer.status, answer.text).toBe(403)
        expect(await calendarRows(guest)).toEqual([])
    })

    test('a PROPPATCH of the color by a member changes only the own color', async () => {
        const { calendar, join } = await team()
        const viewer = await join('viewer')
        const answer = await colorPatch(viewer, pathOf(viewer, calendar), '#222222')
        expect(answer.status, answer.text).toBe(207)
        expect(answer.text).toContain('200 OK')
        expect(await server.records.get(MEMBERS, viewer.membership)).toMatchObject({
            color: '#222222',
        })
        expect(await server.records.get(CALENDARS, calendar.id)).toMatchObject({
            color: '#101010',
        })
    })

    test('a DELETE of a small calendar works for its owner only', async () => {
        const { owner, calendar, join, path } = await team()
        const manager = await join('manager')
        await fromPhone(owner, calendar)
        const other = await dav(manager, 'DELETE', pathOf(manager, calendar))
        expect(other.status, other.text).toBe(403)
        const answer = await dav(owner, 'DELETE', path)
        expect(answer.status, answer.text).toBe(204)
        expect(await server.records.get(CALENDARS, calendar.id)).toBeNull()
    })

    test('a DELETE of a large or a personal calendar is refused, and all stays', async () => {
        const { owner, calendar, path } = await team()
        const large = MOST_ROWS_DELETED_AT_ONCE + 1
        const ops: WriteOp[] = Array.from({ length: large }, () => ({
            op: 'insert',
            collection: EVENTS,
            row: eventIn(calendar),
        }))
        for (let first = 0; first < ops.length; first += 100) {
            await owner.connection.write(ops.slice(first, first + 100))
        }
        const refusal = await dav(owner, 'DELETE', path)
        expect(refusal.status, refusal.text).toBe(403)
        expect(await server.records.get(CALENDARS, calendar.id)).not.toBeNull()
        expect(await eventsOf(owner, calendar)).toHaveLength(large)

        const personal = await personalOf(owner)
        const { id } = await fromPhone(owner, personal)
        const own = await dav(owner, 'DELETE', pathOf(owner, personal))
        expect(own.status, own.text).toBe(403)
        expect(await server.records.get(CALENDARS, personal.id)).not.toBeNull()
        expect(await server.records.get(EVENTS, id)).not.toBeNull()
    })
})

describe('an invited guest who is no member', () => {
    test('gets nothing of the calendar and of the event', async () => {
        const { owner, calendar, path } = await team()
        const guest = await newPhone('guest')
        const made = await fromPhone(owner, calendar, uid => ics(uid, `${SECRET} plan`))
        await insert(
            owner,
            GUESTS,
            guestOf({ id: made.id, calendar: calendar.id }, await emailOf(server, guest), {
                user: guest.id,
            })
        )
        // The app shows this event to the guest
        expect(await rows(guest, EVENTS)).toHaveLength(1)
        const view = pathOf(guest, calendar)
        const href = `${view}${made.path.split('/').at(-1)}`
        const home = await propfind(guest, homeOf(guest))
        expect(home.text).not.toContain(calendar.id)
        const answers = [
            await propfind(guest, view),
            await dav(guest, 'GET', href),
            await dav(guest, 'GET', `${path}${made.path.split('/').at(-1)}`),
            await multiget(guest, view, [href]),
            await query(guest, view),
            await dav(guest, 'DELETE', href),
        ]
        for (const answer of answers) {
            expect([403, 404], answer.text).toContain(answer.status)
            expect(answer.text).not.toContain(SECRET)
        }
    })
})

/** Each method of a phone, in an own calendar and in one where the user is a viewer. */
async function statusesAfter(limit: (user: Phone) => Promise<unknown>) {
    const { owner, calendar, path } = await team()
    const shared = await team()
    await shared.join('viewer', owner)
    const second = await insert(owner, CALENDARS, calendarOf(owner, { name: 'Second' }))
    const event = await fromPhone(owner, calendar)
    const next = await fromPhone(owner, calendar)
    await limit(owner)
    const to = () => `${pathOf(owner, second)}${newId()}.ics`
    const inner = async (answer: Promise<{ status: number; text: string }>) => {
        const { status, text } = await answer
        const found = /<D:status>HTTP\/1\.1 (\d+)/.exec(text)?.[1]
        return status === 207 && found !== undefined ? `207/${found}` : status
    }
    const statuses = {
        propfind: (await propfind(owner, path)).status,
        get: (await dav(owner, 'GET', event.path)).status,
        multiget: (await multiget(owner, path, [event.path])).status,
        query: (await query(owner, path)).status,
        freeBusy: (await freeBusy(owner, path)).status,
        sync: (
            await report(
                owner,
                path,
                `<D:sync-collection ${NS}><D:sync-token/><D:sync-level>1</D:sync-level><D:prop><D:getetag/></D:prop></D:sync-collection>`,
                '0'
            )
        ).status,
        putNew: (await put(owner, `${path}${newId()}.ics`, ics(newId()))).status,
        putOver: (await put(owner, event.path, ics(event.uid, 'Changed'))).status,
        copy: (await transfer(owner, 'COPY', event.path, to())).status,
        move: (await transfer(owner, 'MOVE', next.path, to())).status,
        delete: (await dav(owner, 'DELETE', event.path)).status,
        mkcalendar: (await mkcalendar(owner, `${homeOf(owner)}calendar/${newId()}/`, 'New')).status,
        rename: await inner(proppatch(owner, path, '<D:displayname>Renamed</D:displayname>')),
        ownColor: await inner(colorPatch(owner, pathOf(owner, shared.calendar), '#333333')),
        deleteCalendar: (await dav(owner, 'DELETE', pathOf(owner, second))).status,
    }
    return statuses
}

const READS = {
    propfind: 207,
    get: 200,
    multiget: 207,
    query: 207,
    // No level has it: `dav` refuses the report
    freeBusy: 403,
    sync: 207,
}

describe('the access to the package', () => {
    test('full access does each write', async () => {
        expect(await statusesAfter(async () => {})).toEqual({
            ...READS,
            putNew: 201,
            putOver: 204,
            copy: 201,
            move: 201,
            delete: 204,
            mkcalendar: 201,
            rename: '207/200',
            ownColor: '207/200',
            deleteCalendar: 204,
        })
    })

    const REFUSED = {
        ...READS,
        putNew: 403,
        putOver: 403,
        copy: 403,
        move: 403,
        delete: 403,
        mkcalendar: 403,
        rename: '207/403',
        ownColor: '207/403',
        deleteCalendar: 403,
    }

    const NO_ACCESS = {
        propfind: 404,
        get: 404,
        multiget: 404,
        query: 404,
        freeBusy: 404,
        sync: 404,
        putNew: 404,
        putOver: 404,
        copy: 404,
        move: 404,
        delete: 404,
        mkcalendar: 403,
        rename: 404,
        ownColor: 404,
        deleteCalendar: 404,
    }

    test('read-only access refuses each write', async () => {
        expect(await statusesAfter(user => setAccess(user, 'readonly'))).toEqual(REFUSED)
    })

    // As in the app (CONVERSION.md "Package access"): the rules refuse the reads, and the writes find nothing
    test('no access refuses each read and each write', async () => {
        expect(await statusesAfter(user => setAccess(user, 'none'))).toEqual(NO_ACCESS)
    })

    test('with no access the home lists no calendar, and no text of an event comes', async () => {
        const { owner, calendar, path } = await team()
        const mine = await personalOf(owner)
        const event = await fromPhone(owner, calendar, uid => ics(uid, `${SECRET} plan`))
        const shared = await team()
        await shared.join('editor', owner)
        const before = await propfind(owner, homeOf(owner))
        for (const found of [mine, calendar, shared.calendar]) {
            expect(before.text).toContain(found.id)
        }
        const { token } = await sync(owner, path)

        await setAccess(owner, 'none')

        const home = await propfind(owner, homeOf(owner))
        expect(home.status, home.text).toBe(207)
        for (const found of [mine, calendar, shared.calendar]) {
            expect(home.text).not.toContain(found.id)
        }
        const answers = [
            await dav(owner, 'GET', event.path),
            await multiget(owner, path, [event.path]),
            await query(owner, path),
            await report(
                owner,
                path,
                `<D:sync-collection ${NS}><D:sync-token>${token}</D:sync-token><D:sync-level>1</D:sync-level><D:prop><D:getetag/><C:calendar-data/></D:prop></D:sync-collection>`,
                '0'
            ),
        ]
        for (const answer of answers) expect(answer.text).not.toContain(SECRET)
        // A read makes no new calendar for the phone
        expect((await server.records.get(CALENDARS, mine.id))?.owner).toBe(owner.id)
        expect((await server.records.get(EVENTS, event.id))?.title).toBe(`${SECRET} plan`)
    })

    test('with no access a guest of an event and a member lose them', async () => {
        const { owner, calendar, path, join } = await team()
        const viewer = await join('viewer')
        const made = await fromPhone(owner, calendar)
        const view = `${pathOf(viewer, calendar)}${made.path.split('/').at(-1)}`
        expect((await dav(viewer, 'GET', view)).status).toBe(200)
        await setAccess(viewer, 'none')
        expect((await dav(viewer, 'GET', view)).status).toBe(404)
        expect((await propfind(viewer, homeOf(viewer))).text).not.toContain(calendar.id)
        expect((await dav(owner, 'GET', `${path}${view.split('/').at(-1)}`)).status).toBe(200)
    })

    test('a disabled user gets nothing', async () => {
        const statuses = await statusesAfter(disable)
        expect(new Set(Object.values(statuses))).toEqual(new Set([401]))
    })
})

// A guest of the organization with no level writes by a phone what a share permits, as in `guest-shares.test.ts`
describe('a guest with no level', () => {
    async function invited(role: Role, guest?: Phone) {
        const world = await team()
        const me = guest ?? (await newPhone('guest'))
        await world.join(role, me)
        const made = await fromPhone(world.owner, world.calendar)
        const path = pathOf(me, world.calendar)
        const event = `${path}${made.path.split('/').at(-1)}`
        return { ...world, guest: me, made, path, event }
    }

    const writesOf = async (guest: Phone, path: string, event: string, uid: string) => ({
        putNew: (await put(guest, `${path}${newId()}.ics`, ics(newId()))).status,
        putOver: (await put(guest, event, ics(uid, 'Changed'))).status,
        delete: (await dav(guest, 'DELETE', event)).status,
    })

    const writesIn = ({ guest, path, event, made }: Awaited<ReturnType<typeof invited>>) =>
        writesOf(guest, path, event, made.uid)

    test('an editor makes, changes and deletes an event', async () => {
        const world = await invited('editor')
        expect(await writesIn(world)).toEqual({ putNew: 201, putOver: 204, delete: 204 })
    })

    test('a viewer writes nothing', async () => {
        const world = await invited('viewer')
        expect(await writesIn(world)).toEqual({ putNew: 403, putOver: 403, delete: 403 })
        expect(await eventRow(world.made.id)).toMatchObject({ title: 'From phone' })
    })

    test('an editor of a subscribed calendar writes nothing', async () => {
        const world = await invited('editor')
        await server.records.update(CALENDARS, world.calendar.id, { is_subscribed: true })
        expect(await writesIn(world)).toEqual({ putNew: 403, putOver: 403, delete: 403 })
    })

    test('a calendar that is not shared takes nothing', async () => {
        const world = await team()
        const guest = await newPhone('guest')
        const made = await fromPhone(world.owner, world.calendar)
        const path = pathOf(guest, world.calendar)
        const event = `${path}${made.path.split('/').at(-1)}`
        expect(await writesOf(guest, path, event, made.uid)).toEqual({
            putNew: 404,
            putOver: 404,
            delete: 404,
        })
    })

    test('an event moves only between the calendars where the guest is an editor', async () => {
        const first = await invited('editor')
        const second = await invited('editor', first.guest)
        const seen = await invited('viewer', first.guest)
        const { guest, event } = first
        const to = (path: string) => `${path}${newId()}.ics`
        for (const method of ['MOVE', 'COPY'] as const) {
            expect((await transfer(guest, method, event, to(seen.path))).status).toBe(403)
        }
        expect((await transfer(guest, 'MOVE', seen.event, to(first.path))).status).toBe(403)
        expect((await transfer(guest, 'MOVE', event, to(second.path))).status).toBe(201)
        expect(await eventRow(first.made.id)).toMatchObject({ calendar: second.calendar.id })
    })

    test.each([
        'full',
        'shared',
    ] as const)('a member who became a guest is an editor of the own and of a managed calendar (%s)', async level => {
        const me = await newPhone()
        const own = await team(me)
        const theirs = await team()
        await theirs.join('manager', me)
        await server.records.update('users', me.id, { role: 'guest' })
        if (level === 'full') {
            const row = { id: newId(), user: me.id, pkg: 'calendar', access: 'full' }
            await insert(admin, 'core/org_pkg_access', row)
        }
        for (const { calendar } of [own, theirs]) {
            const path = pathOf(me, calendar)
            const event = `${path}${newId()}.ics`
            const uid = newId()
            expect((await put(me, event, ics(uid))).status).toBe(201)
            expect((await put(me, event, ics(uid, 'Changed'))).status).toBe(204)
            expect((await dav(me, 'DELETE', event)).status).toBe(204)
            const renamed = await proppatch(me, path, '<D:displayname>Mine</D:displayname>')
            expect(renamed.text).toContain('403 Forbidden')
            expect((await dav(me, 'DELETE', path)).status).toBe(403)
            expect(await server.records.get(CALENDARS, calendar.id)).toMatchObject({
                name: 'Team',
                color: '#101010',
            })
        }
        // The color of the own calendar is the one of the calendar. In the other one it is the own color
        const own403 = await colorPatch(me, pathOf(me, own.calendar), '#222222')
        expect(own403.text).toContain('403 Forbidden')
        const mine = await colorPatch(me, pathOf(me, theirs.calendar), '#222222')
        expect(mine.text).toContain('200 OK')
        expect(await server.records.get(CALENDARS, theirs.calendar.id)).toMatchObject({
            color: '#101010',
        })
        const made = await mkcalendar(me, `${homeOf(me)}calendar/${newId()}/`, 'New')
        expect(made.status, made.text).toBe(403)
    })

    test('the calendar is not made, renamed or deleted, and the color is the own one', async () => {
        const { guest, calendar, path } = await invited('editor')
        const made = await mkcalendar(guest, `${homeOf(guest)}calendar/${newId()}/`, 'Mine')
        expect(made.status, made.text).toBe(403)
        const renamed = await proppatch(guest, path, '<D:displayname>Mine</D:displayname>')
        expect(renamed.text).toContain('403 Forbidden')
        expect((await dav(guest, 'DELETE', path)).status).toBe(403)
        const colored = await colorPatch(guest, path, '#222222')
        expect(colored.text).toContain('200 OK')
        expect(await server.records.get(CALENDARS, calendar.id)).toMatchObject({
            name: 'Team',
            color: '#101010',
        })
        const members = await rows(guest, MEMBERS)
        expect(members.find(row => row.user === guest.id)).toMatchObject({ color: '#222222' })
    })
})
