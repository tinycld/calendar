// A write of an event with many guests that does not end in time, until G199 of Ferrobase. This server gives a
// `beforeCommit` hook a fourth of its time. The client gives the refusal its own text (`lib/write-timeout.ts`)
import { newId, type Row, type WriteOp } from '@ferrobase/client'
import { insert, type SignedInClient, testClients } from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { type ServerWithDatabase, startWithDatabase } from '../tests/server-database'
import { CALENDARS, calendarOf, EVENTS, eventIn, GUESTS, guestOf } from '../tests/server-helpers'

let server: ServerWithDatabase['server']
let withDatabase: ServerWithDatabase['withDatabase']
let clients: ReturnType<typeof testClients>
let owner: SignedInClient

/** Far above what one write of the server takes in time. */
const MANY = 900
/** Of one write that makes the guests: below the limit of this server. */
const PART = 50
const TIMEOUT = { code: 'hook_timeout' }

beforeAll(async () => {
    ;({ server, withDatabase } = await startWithDatabase({
        'serverCode.beforeCommitLimitMs': '25',
    }))
    clients = testClients(server)
    owner = await clients.signIn('member')
})

afterAll(async () => {
    clients?.close()
    await server?.stop()
})

const guestsOf = (event: { id: string; calendar: string }, count: number) =>
    Array.from({ length: count }, () => guestOf(event, `${newId()}@example.com`))

const inserts = (rows: Row[]): WriteOp[] =>
    rows.map(row => ({ op: 'insert', collection: GUESTS, row }))

async function newEvent() {
    const calendar = await insert(owner, CALENDARS, calendarOf(owner))
    return eventIn(calendar, { visibility: 'private' })
}

/** The event, its busy copy and its guests, as one text. */
const stateOf = (event: { id: string }) =>
    withDatabase(database =>
        JSON.stringify([
            database
                .prepare('SELECT * FROM calendar_events WHERE id = ? OR busy_for = ? ORDER BY id')
                .all(event.id, event.id),
            database
                .prepare('SELECT * FROM calendar_guests WHERE event = ? ORDER BY id')
                .all(event.id),
        ])
    )

describe('a write of an event with many guests that does not end in time', () => {
    test('the write that makes the event leaves no event, no guest and no busy copy', async () => {
        const event = await newEvent()
        const ops: WriteOp[] = [
            { op: 'insert', collection: EVENTS, row: event },
            ...inserts(guestsOf(event, MANY)),
        ]
        await expect(owner.connection.write(ops)).rejects.toMatchObject(TIMEOUT)
        expect(stateOf(event)).toBe('[[],[]]')
    })

    test('a change of the visibility and a delete change nothing', async () => {
        const event = await newEvent()
        await insert(owner, EVENTS, event)
        const guests = guestsOf(event, MANY)
        for (let at = 0; at < guests.length; at += PART) {
            await owner.connection.write(inserts(guests.slice(at, at + PART)))
        }
        const before = stateOf(event)
        const [events, rows] = JSON.parse(before) as Row[][]
        // The event and its copy
        expect(events).toHaveLength(2)
        expect(rows).toHaveLength(MANY)

        const change: WriteOp = {
            op: 'update',
            collection: EVENTS,
            id: event.id,
            set: { visibility: 'public' },
        }
        await expect(owner.connection.write([change])).rejects.toMatchObject(TIMEOUT)
        expect(stateOf(event)).toBe(before)

        const remove: WriteOp = { op: 'delete', collection: EVENTS, id: event.id }
        await expect(owner.connection.write([remove])).rejects.toMatchObject(TIMEOUT)
        expect(stateOf(event)).toBe(before)
    })
})
