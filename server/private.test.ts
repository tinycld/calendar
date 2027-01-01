import type { Row } from '@ferrobase/client'
import {
    insert,
    remove,
    rows,
    type SignedInClient,
    startCoreServer,
    type TestServer,
    testClients,
    untilPasses,
    update,
} from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import schema from '../schema'
import { MOST_PRIVATE_EVENTS_IN_A_WRITE } from '../shared/write-limits'
import {
    CALENDARS,
    calendarOf,
    EVENTS,
    eventIn,
    GUESTS,
    guestOf,
    HOUR,
    held,
    ids,
    invite,
    MEMBERS,
    memberOf,
    queried,
    search,
    stored,
    team,
} from '../tests/server-helpers'

let server: TestServer
let clients: ReturnType<typeof testClients>

beforeAll(async () => {
    server = await startCoreServer()
    clients = testClients(server)
})

afterAll(async () => {
    clients?.close()
    await server?.stop()
})

const START = Date.UTC(2027, 2, 1, 9)

/** Each field of an event is in one list: a new field must get its place, so that no text of a private event leaks. */
const COPIED = [
    'calendar',
    'created_by',
    'start',
    'ends',
    'all_day',
    'timezone',
    'recurrence',
    'recurrence_end',
    'busy_status',
]
const OF_THE_COPY = ['id', 'title', 'ical_uid', 'is_busy_copy', 'busy_for', 'updated', 'dav_name']
const NOT_COPIED = [
    'description',
    'location',
    'status',
    'organizer_email',
    'visibility',
    'reminder_minutes',
    'kind',
    'ics',
    'ics_mark',
]

const SECRET = {
    title: 'Quillon title',
    description: 'Quillon text',
    location: 'Quillon place',
    status: 'tentative',
    organizer_email: 'quillon@example.test',
    reminder_minutes: 30,
    ics: 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:Quillon\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n',
    ics_mark: 'quillon',
    dav_name: 'quillon.ics',
}

/** A team with a viewer, and a private event of the owner. Its texts are written as the server writes them. */
async function hidden(values: Row = {}) {
    const world = await team(clients)
    const viewer = await world.join('viewer')
    const secret = eventIn(world.calendar, {
        visibility: 'private',
        created_by: world.owner.id,
        ...SECRET,
        ...values,
    })
    await server.records.create(EVENTS, secret)
    return { ...world, viewer, secret }
}

/** How many events an aggregate of this user counts on sync, as `ferrobaseAggregate` of the app reads them. */
function counted({ connection }: SignedInClient, title?: string): Promise<number> {
    return new Promise((resolve, reject) => {
        const end = connection.aggregate(
            EVENTS,
            {
                where: title ? { eq: [{ field: 'title' }, { value: title }] } : null,
                groupBy: [],
                measures: [{ fn: 'count', as: 'count' }],
            },
            {
                onSnapshot(groups) {
                    resolve(groups.reduce((sum, group) => sum + Number(group.values.count), 0))
                    queueMicrotask(() => end())
                },
                onChange() {},
                onError: reject,
            }
        )
    })
}

const copiesOf = async (viewer: SignedInClient, event: { id: string }) =>
    (await rows(viewer, EVENTS)).filter(row => row.busy_for === event.id)

const copyOf = async (viewer: SignedInClient, event: { id: string }) => {
    const [copy, ...more] = await copiesOf(viewer, event)
    expect(more).toEqual([])
    return copy ?? expect.fail('no busy copy')
}

describe('the busy copy', () => {
    test('each field of an event is copied or not copied', () => {
        const fields = ['id', ...Object.keys(schema.events.compiled.fields)]
        const listed = new Set([...COPIED, ...OF_THE_COPY, ...NOT_COPIED])
        expect([...listed].sort()).toEqual([...new Set(fields)].sort())
    })

    test('a viewer gets the busy copy and no text', async () => {
        const values = {
            all_day: true,
            timezone: 'Europe/Riga',
            recurrence: 'FREQ=DAILY;UNTIL=20270310T090000Z',
            busy_status: 'tentative',
        }
        const { viewer, secret } = await hidden(values)
        const copy = await copyOf(viewer, secret)
        const source = (await server.records.get(EVENTS, secret.id)) as Row
        const whole = (await server.records.get(EVENTS, String(copy.id))) as Row
        for (const field of COPIED) expect(whole[field], field).toEqual(source[field])
        expect(whole).toMatchObject({
            title: 'Busy',
            ical_uid: `busy:${secret.id}`,
            is_busy_copy: true,
            busy_for: secret.id,
        })
        // Its own name: no other resource of the calendar has its address
        expect(whole.dav_name).toMatch(/^busy-.+\.ics$/)
        const defaults: Record<string, unknown> = { visibility: 'default', kind: 'VEVENT' }
        for (const field of NOT_COPIED) {
            const empty = defaults[field] ?? null
            expect(whole[field] || null, field).toEqual(empty)
        }
        expect(JSON.stringify(await rows(viewer, EVENTS))).not.toMatch(/quillon/i)
        expect(await ids(viewer, EVENTS)).not.toContain(secret.id)
    })

    test('a viewer learns no title by a filter, an order, a count, a search or an error', async () => {
        const { viewer, secret, event } = await hidden()
        const copy = await copyOf(viewer, secret)
        expect(await counted(viewer, SECRET.title)).toBe(0)
        // The copy and the other event, and not the private one
        expect(await counted(viewer)).toBe(2)
        const filtered = await queried(viewer, {
            where: { eq: [{ field: 'title' }, { value: SECRET.title }] },
        })
        expect(filtered).toEqual([])
        expect(await search(viewer, 'Quillon')).toEqual([])
        // The order and the count are those of the copy
        const ordered = await queried(viewer, {
            where: null,
            orderBy: [
                { field: 'title', direction: 'asc', nulls: 'last' },
                { field: 'id', direction: 'asc', nulls: 'last' },
            ],
            limit: 50,
        })
        expect(ordered.map(row => [row.id, row.title])).toEqual([
            [copy.id, 'Busy'],
            [event.id, 'Plan'],
        ])
        const refusals = await Promise.all(
            [
                update(viewer, EVENTS, secret.id, { title: 'x' }),
                remove(viewer, EVENTS, secret.id),
                insert(viewer, EVENTS, eventIn({ id: secret.calendar }, { ical_uid: 'x' })),
            ].map(write =>
                write.then(
                    () => expect.fail('the write passed'),
                    error => String(error)
                )
            )
        )
        expect(refusals.join()).not.toMatch(/quillon/i)
    })

    test('an open subscription of a viewer loses the event at the change', async () => {
        const { owner, event, join } = await team(clients)
        const viewer = await join('viewer')
        const seen = await held(viewer, EVENTS)
        expect([...seen.keys()]).toEqual([event.id])
        await update(owner, EVENTS, event.id, { visibility: 'private' })
        await untilPasses(() => {
            expect(seen.has(event.id)).toBe(false)
            expect([...seen.values()].map(row => row.title)).toEqual(['Busy'])
        })
    })

    test('the owner, a manager, an editor, the creator and a guest read the event and no copy', async () => {
        const { owner, calendar, event, join } = await team(clients)
        const manager = await join('manager')
        const editor = await join('editor')
        const creator = await join('viewer')
        const guest = await join('viewer')
        const secret = eventIn(calendar, { visibility: 'private', created_by: creator.id })
        await server.records.create(EVENTS, secret)
        await invite(server, secret, guest)
        for (const who of [owner, manager, editor, creator, guest]) {
            expect(await ids(who, EVENTS)).toEqual([event.id, secret.id].sort())
        }
    })

    test('a private event that a user makes has a copy, and a public event has none', async () => {
        const { owner, calendar, event, join } = await team(clients)
        const viewer = await join('viewer')
        const made = await insert(owner, EVENTS, eventIn(calendar, { visibility: 'private' }))
        await copyOf(viewer, made)
        const open = await insert(owner, EVENTS, eventIn(calendar, { visibility: 'public' }))
        expect(await copiesOf(viewer, open)).toEqual([])
        expect(await copiesOf(viewer, event)).toEqual([])
    })

    test('a new time moves the copy, and a new title does not write it', async () => {
        const { owner, viewer, secret } = await hidden()
        const before = await copyOf(viewer, secret)
        await update(owner, EVENTS, secret.id, { title: 'Quillon two' })
        expect(await copyOf(viewer, secret)).toEqual(before)
        const times = { start: START + HOUR, ends: START + 2 * HOUR }
        await update(owner, EVENTS, secret.id, times)
        expect(await copyOf(viewer, secret)).toMatchObject({ id: before.id, ...times })
    })

    test('an event that is not private any more loses its copy', async () => {
        const { owner, viewer, secret } = await hidden()
        const copy = await copyOf(viewer, secret)
        await update(owner, EVENTS, secret.id, { visibility: 'default' })
        expect(await server.records.get(EVENTS, String(copy.id))).toBeNull()
        expect(await ids(viewer, EVENTS)).toContain(secret.id)
    })

    test('the delete of a private event removes its copy', async () => {
        const { owner, viewer, secret } = await hidden()
        const copy = await copyOf(viewer, secret)
        await remove(owner, EVENTS, secret.id)
        expect(await server.records.get(EVENTS, String(copy.id))).toBeNull()
    })

    test('public and private again in one write: the copy and the guest rows stay private', async () => {
        const { owner, viewer, secret, join } = await hidden()
        const editor = await join('editor')
        const copy = await copyOf(viewer, secret)
        const early = guestOf(secret, 'early@example.test')
        await server.records.create(GUESTS, early)
        const late = guestOf(secret, 'late@example.test')
        const set = (visibility: string) => ({
            op: 'update' as const,
            collection: EVENTS,
            id: secret.id,
            set: { visibility },
        })
        await editor.connection.write([
            set('default'),
            { op: 'insert', collection: GUESTS, row: late },
            set('private'),
        ])
        expect(await copyOf(viewer, secret)).toMatchObject({ id: copy.id })
        expect(await ids(viewer, EVENTS)).not.toContain(secret.id)
        for (const { id } of [early, late]) {
            expect(await server.records.get(GUESTS, id)).toMatchObject({ is_private: true })
        }
        expect(await ids(viewer, GUESTS)).toEqual([])
        expect(await stored(owner, EVENTS, secret.id)).toMatchObject({ visibility: 'private' })
    })

    test('a private event with a guest in the write that makes it', async () => {
        const { owner, calendar, join } = await team(clients)
        const viewer = await join('viewer')
        const made = eventIn(calendar)
        const guest = guestOf(made, 'ann@example.test')
        await owner.connection.write([
            { op: 'insert', collection: EVENTS, row: made },
            { op: 'insert', collection: GUESTS, row: guest },
            { op: 'update', collection: EVENTS, id: made.id, set: { visibility: 'private' } },
        ])
        await copyOf(viewer, made)
        expect(await ids(viewer, GUESTS)).toEqual([])
    })

    test('a move to another calendar moves the copy and the guest rows', async () => {
        const { owner, viewer, secret } = await hidden()
        const other = await insert(owner, CALENDARS, calendarOf(owner))
        const reader = await clients.signIn('member')
        await insert(owner, MEMBERS, memberOf(other, reader, 'viewer'))
        const guest = await insert(owner, GUESTS, guestOf(secret, 'ann@example.test'))
        const copy = await copyOf(viewer, secret)
        await update(owner, EVENTS, secret.id, { calendar: other.id })
        expect(await ids(viewer, EVENTS)).not.toContain(copy.id)
        expect(await copyOf(reader, secret)).toMatchObject({ id: copy.id, calendar: other.id })
        expect(await server.records.get(GUESTS, guest.id)).toMatchObject({
            calendar: other.id,
            is_private: true,
        })
        expect(await ids(reader, GUESTS)).toEqual([])
    })

    test('the most private events of one write stay below the limit of the hook', async () => {
        const { owner, calendar, join } = await team(clients)
        const viewer = await join('viewer')
        // With a reminder, which is one more row for each event
        const start = Math.floor(Date.now() / HOUR) * HOUR + 24 * HOUR
        const all = Array.from({ length: MOST_PRIVATE_EVENTS_IN_A_WRITE }, () =>
            eventIn(calendar, {
                visibility: 'private',
                start,
                ends: start + HOUR,
                reminder_minutes: 10,
            })
        )
        await owner.connection.write(
            all.map(row => ({ op: 'insert' as const, collection: EVENTS, row }))
        )
        const copies = (await rows(viewer, EVENTS)).filter(row => row.is_busy_copy === true)
        expect(copies).toHaveLength(MOST_PRIVATE_EVENTS_IN_A_WRITE)
    })
})
