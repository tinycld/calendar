import type { Row } from '@ferrobase/client'
import {
    denied,
    insert,
    startCoreServer,
    type TestServer,
    testClients,
    update,
} from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { EVENTS, eventIn, HOUR, team } from '../tests/server-helpers'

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
const DAY = 24 * HOUR
const badRange = { code: 'rejected', reason: 'bad_range' }

const get = async (id: string) => {
    const row = await server.records.get(EVENTS, id)
    return row ?? expect.fail('no event')
}

const ics = (...lines: string[]) =>
    ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', ...lines, 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n')

/** A write of `dav`: the server writes the text of the phone. */
const phone = (id: string, values: Row) => server.records.update(EVENTS, id, values)

describe('the end of the series', () => {
    test('a single event has its end, and a series has UNTIL plus the length', async () => {
        const { owner, calendar } = await team(clients)
        const row = await insert(owner, EVENTS, eventIn(calendar))
        expect(await get(row.id)).toMatchObject({ recurrence_end: START + HOUR })
        const until = 'FREQ=DAILY;UNTIL=20270310T090000Z'
        await update(owner, EVENTS, row.id, { recurrence: until })
        expect(await get(row.id)).toMatchObject({ recurrence_end: Date.UTC(2027, 2, 10, 10) })
        await update(owner, EVENTS, row.id, { ends: START + 2 * HOUR })
        expect(await get(row.id)).toMatchObject({ recurrence_end: Date.UTC(2027, 2, 10, 11) })
        await update(owner, EVENTS, row.id, { recurrence: 'FREQ=DAILY;COUNT=3' })
        expect(await get(row.id)).toMatchObject({ recurrence_end: null })
        await update(owner, EVENTS, row.id, { recurrence: 'FREQ=DAILY' })
        expect(await get(row.id)).toMatchObject({ recurrence_end: null })
        await update(owner, EVENTS, row.id, { recurrence: '' })
        expect(await get(row.id)).toMatchObject({ recurrence_end: START + 2 * HOUR })
    })

    test('no client sets the end of the series', async () => {
        const { owner, calendar } = await team(clients)
        const row = await insert(owner, EVENTS, eventIn(calendar, { recurrence_end: 5 }))
        expect(await get(row.id)).toMatchObject({ recurrence_end: START + HOUR })
        await update(owner, EVENTS, row.id, { recurrence_end: 5 })
        expect(await get(row.id)).toMatchObject({ recurrence_end: START + HOUR })
    })

    test('a write of dav keeps the end of its series', async () => {
        const { owner, calendar } = await team(clients)
        const series = { recurrence: 'FREQ=DAILY;COUNT=3', recurrence_end: START + 3 * DAY }
        const row = eventIn(calendar, { ...series, ics: ics('SUMMARY:a') })
        await server.records.create(EVENTS, row)
        expect(await get(row.id)).toMatchObject(series)
        await phone(row.id, { ics: ics('SUMMARY:b'), recurrence_end: START + 4 * DAY })
        expect(await get(row.id)).toMatchObject({ recurrence_end: START + 4 * DAY })
        // A change of the web with the same times keeps it too: the web cannot compute it for COUNT
        await update(owner, EVENTS, row.id, { title: 'Other' })
        expect(await get(row.id)).toMatchObject({ recurrence_end: START + 4 * DAY })
        await update(owner, EVENTS, row.id, { start: START - HOUR })
        expect(await get(row.id)).toMatchObject({ recurrence_end: null })
    })

    // `dav` gives null for an event with no rule. The grid reads null as "no end"
    test('a single event of dav has its end', async () => {
        const { calendar } = await team(clients)
        const row = eventIn(calendar, { recurrence_end: null, ics: ics('SUMMARY:a') })
        await server.records.create(EVENTS, row)
        expect(await get(row.id)).toMatchObject({ recurrence_end: START + HOUR })
    })
})

describe('the range', () => {
    test('an end before the start is refused, and an end at the start passes', async () => {
        const { owner, calendar } = await team(clients)
        await expect(
            insert(owner, EVENTS, eventIn(calendar, { ends: START - 1 }))
        ).rejects.toMatchObject(badRange)
        // `dav` gives this for a timed event with no DTEND
        const row = await insert(owner, EVENTS, eventIn(calendar, { ends: START }))
        await expect(update(owner, EVENTS, row.id, { start: START + 1 })).rejects.toMatchObject(
            badRange
        )
        await expect(phone(row.id, { ends: START - 1 })).rejects.toThrow()
        expect(await get(row.id)).toMatchObject({ start: START, ends: START })
    })
})

describe('the fields of the server', () => {
    test('the creator cannot be another user', async () => {
        const { owner, calendar, join } = await team(clients)
        const editor = await join('editor')
        await expect(
            insert(editor, EVENTS, eventIn(calendar, { created_by: owner.id }))
        ).rejects.toMatchObject(denied)
        const row = await insert(editor, EVENTS, eventIn(calendar))
        await expect(
            update(editor, EVENTS, row.id, { created_by: owner.id })
        ).rejects.toMatchObject(denied)
        expect(await get(row.id)).toMatchObject({ created_by: editor.id })
    })

    test('`updated` changes with the event, and not with the fields of the server only', async () => {
        const { owner, calendar } = await team(clients)
        const row = await insert(owner, EVENTS, eventIn(calendar, { updated: 5 }))
        const first = Number((await get(row.id)).updated)
        expect(first).toBeGreaterThan(5)
        await update(owner, EVENTS, row.id, { title: 'Plan' })
        await phone(row.id, { ics_mark: 'mark' })
        await update(owner, EVENTS, row.id, { updated: 5 })
        expect(await get(row.id)).toMatchObject({ updated: first })
        await update(owner, EVENTS, row.id, { title: 'Other' })
        expect(Number((await get(row.id)).updated)).toBeGreaterThan(first)
    })
})

describe('the CLASS of a text of a phone', () => {
    const withText = async (values: Row = {}) => {
        const world = await team(clients)
        const row = await insert(world.owner, EVENTS, eventIn(world.calendar, values))
        return { ...world, row }
    }

    test('PRIVATE and CONFIDENTIAL give private, and a change to PUBLIC gives public', async () => {
        const { row } = await withText()
        await phone(row.id, { ics: ics('CLA', ' SS:private') })
        expect(await get(row.id)).toMatchObject({ visibility: 'private' })
        await phone(row.id, { ics: ics('CLASS:PUBLIC') })
        expect(await get(row.id)).toMatchObject({ visibility: 'public' })
        await phone(row.id, { ics: ics('CLASS:CONFIDENTIAL') })
        expect(await get(row.id)).toMatchObject({ visibility: 'private' })
    })

    test('a phone that edits a private event of the web keeps it private', async () => {
        const { row } = await withText({ visibility: 'private' })
        await phone(row.id, { ics: ics('SUMMARY:new'), title: 'new' })
        expect(await get(row.id)).toMatchObject({ visibility: 'private', title: 'new' })
    })

    test('an old PUBLIC line does not undo the private of the web', async () => {
        const { owner, row } = await withText()
        await phone(row.id, { ics: ics('CLASS:PUBLIC') })
        await update(owner, EVENTS, row.id, { visibility: 'private' })
        await phone(row.id, { ics: ics('CLASS:PUBLIC', 'SUMMARY:new') })
        expect(await get(row.id)).toMatchObject({ visibility: 'private' })
    })
})
