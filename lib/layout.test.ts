import { strict as assert } from 'node:assert'
import { afterAll, beforeAll, describe, it } from 'vitest'
import {
    type LayoutEvent,
    layoutAllDayEvents,
    layoutMonthEvents,
    layoutTimedEvents,
} from './layout'

function makeEvent(
    id: string,
    startHour: number,
    endHour: number,
    opts?: { dayOffset?: number }
): LayoutEvent {
    const start = new Date(2026, 3, 5 + (opts?.dayOffset ?? 0), startHour)
    const end = new Date(2026, 3, 5 + (opts?.dayOffset ?? 0), endHour)
    return { id, start, end, allDay: false }
}

function makeAllDayEvent(id: string, dayOffset: number, durationDays = 1): LayoutEvent {
    const start = new Date(2026, 3, 5 + dayOffset)
    const end = new Date(2026, 3, 5 + dayOffset + durationDays - 1, 23, 59, 59, 999)
    return { id, start, end, allDay: true }
}

const HOUR_HEIGHT = 60
// Sunday 5 April
const weekStart = new Date(2026, 3, 5)

const found = <T extends { id: string }>(rows: T[], id: string) => {
    const row = rows.find(r => r.id === id)
    assert.ok(row)
    return row
}

describe('layoutTimedEvents', () => {
    it('gives a single event the full width', () => {
        const [row] = layoutTimedEvents([makeEvent('a', 9, 10)], 0, HOUR_HEIGHT)
        assert.deepEqual(row, { id: 'a', top: 9 * HOUR_HEIGHT, height: 60, left: 0, width: 100 })
    })

    it('puts two events of one time side by side, the longer first', () => {
        const rows = layoutTimedEvents(
            [makeEvent('a', 9, 10), makeEvent('b', 9, 11)],
            0,
            HOUR_HEIGHT
        )
        assert.equal(found(rows, 'b').left, 0)
        assert.equal(found(rows, 'a').left, 50)
        assert.equal(found(rows, 'a').width + found(rows, 'b').width, 100)
    })

    it('gives events of other times the full width', () => {
        const rows = layoutTimedEvents(
            [makeEvent('a', 9, 10), makeEvent('b', 11, 12)],
            0,
            HOUR_HEIGHT
        )
        assert.deepEqual(
            rows.map(row => [row.left, row.width]),
            [
                [0, 100],
                [0, 100],
            ]
        )
    })

    it('shares a column between two events that do not overlap', () => {
        const events = [makeEvent('a', 9, 11), makeEvent('b', 9, 10), makeEvent('c', 10, 11)]
        const rows = layoutTimedEvents(events, 0, HOUR_HEIGHT)
        assert.equal(new Set(rows.map(row => row.left)).size, 2)
        assert.deepEqual([found(rows, 'a').left, found(rows, 'a').width], [0, 50])
    })

    it('leaves out all-day events', () => {
        const events = [makeEvent('a', 9, 10), makeAllDayEvent('b', 0)]
        assert.deepEqual(
            layoutTimedEvents(events, 0, HOUR_HEIGHT).map(row => row.id),
            ['a']
        )
        assert.deepEqual(layoutTimedEvents([], 0, HOUR_HEIGHT), [])
    })

    it('gives an event with no length a least height', () => {
        const [row] = layoutTimedEvents([makeEvent('a', 9, 9)], 0, HOUR_HEIGHT)
        assert.deepEqual(row, { id: 'a', top: 9 * HOUR_HEIGHT, height: 20, left: 0, width: 100 })
    })

    it('puts two events with no length at one time side by side', () => {
        const rows = layoutTimedEvents([makeEvent('a', 9, 9), makeEvent('b', 9, 9)], 0, HOUR_HEIGHT)
        assert.deepEqual(
            rows.map(row => row.left),
            [0, 50]
        )
    })

    it('counts the top from the first hour of the grid', () => {
        const [row] = layoutTimedEvents([makeEvent('a', 9, 10)], 8, HOUR_HEIGHT)
        assert.equal(row?.top, HOUR_HEIGHT)
    })

    it('gives 10 events of one time 10 columns', () => {
        const events = Array.from({ length: 10 }, (_, i) => makeEvent(`e${i}`, 9, 10))
        const rows = layoutTimedEvents(events, 0, HOUR_HEIGHT)
        assert.deepEqual(
            rows.map(row => row.width),
            Array(10).fill(10)
        )
    })
})

describe('layoutAllDayEvents', () => {
    it('places an event by its days', () => {
        const rows = layoutAllDayEvents([makeAllDayEvent('a', 1, 3)], weekStart, 7)
        assert.deepEqual(rows, [{ id: 'a', row: 0, startCol: 1, span: 3 }])
    })

    it('puts events of one day in two rows, and others in one', () => {
        const overlap = [makeAllDayEvent('a', 0, 3), makeAllDayEvent('b', 1, 2)]
        const rows = layoutAllDayEvents(overlap, weekStart, 7)
        assert.notEqual(found(rows, 'a').row, found(rows, 'b').row)
        const apart = [makeAllDayEvent('a', 0), makeAllDayEvent('b', 3)]
        const other = layoutAllDayEvents(apart, weekStart, 7)
        assert.equal(found(other, 'a').row, found(other, 'b').row)
    })

    it('cuts an event at the first day of the week', () => {
        const rows = layoutAllDayEvents([makeAllDayEvent('a', -2, 4)], weekStart, 7)
        assert.deepEqual([rows[0]?.startCol, rows[0]?.span], [0, 2])
    })

    it('leaves out timed events', () => {
        assert.deepEqual(layoutAllDayEvents([makeEvent('a', 9, 10)], weekStart, 7), [])
        assert.deepEqual(layoutAllDayEvents([], weekStart, 7), [])
    })
})

describe('layoutMonthEvents', () => {
    it('puts a timed event in the cell of its day', () => {
        const cells = layoutMonthEvents([makeEvent('a', 9, 10, { dayOffset: 2 })], weekStart, 3)
        assert.deepEqual(
            cells.get(2)?.layouts.map(l => [l.id, l.isAllDay]),
            [['a', false]]
        )
    })

    it('puts an event of three days in three cells', () => {
        const cells = layoutMonthEvents([makeAllDayEvent('a', 1, 3)], weekStart, 3)
        assert.deepEqual(
            [0, 1, 2, 3, 4].map(col => cells.get(col)?.layouts.length),
            [0, 1, 1, 1, 0]
        )
        assert.equal(cells.get(1)?.layouts[0]?.isStart, true)
    })

    it('counts the events that do not fit', () => {
        const events = [9, 10, 11, 13].map(hour => makeEvent(`${hour}`, hour, hour + 1))
        const cell = layoutMonthEvents(events, weekStart, 2).get(0)
        assert.equal(cell?.layouts.length, 2)
        assert.equal(cell?.overflowCount, 2)
    })

    it('says on each day how many events are hidden there', () => {
        const events = [
            makeAllDayEvent('a', 0, 2),
            makeAllDayEvent('b', 0, 2),
            makeAllDayEvent('c', 0, 2),
            makeAllDayEvent('d', 1, 2),
        ]
        const cells = layoutMonthEvents(events, weekStart, 3)
        assert.deepEqual(
            [0, 1, 2].map(col => cells.get(col)?.overflowCount),
            [0, 1, 1]
        )
    })

    it('keeps an event that ends at midnight on one day', () => {
        const cells = layoutMonthEvents([makeEvent('a', 23, 24)], weekStart, 3)
        assert.deepEqual(
            [0, 1].map(col => cells.get(col)?.layouts.map(l => l.isAllDay)),
            [[false], []]
        )
    })

    it('gives empty cells for no events', () => {
        const cells = layoutMonthEvents([], weekStart, 3)
        assert.deepEqual([...cells.values()], Array(7).fill({ layouts: [], overflowCount: 0 }))
    })
})

describe('a week with a change of the clocks', () => {
    const before = process.env.TZ
    beforeAll(() => {
        process.env.TZ = 'America/New_York'
    })
    afterAll(() => {
        process.env.TZ = before
    })

    // 8 March 2026 has 23 hours in New York
    it('keeps an event in its column', () => {
        const sunday = new Date(2026, 2, 8)
        const event = {
            id: 'a',
            start: new Date(2026, 2, 10),
            end: new Date(2026, 2, 10, 23, 59, 59, 999),
            allDay: true,
        }
        assert.deepEqual(layoutAllDayEvents([event], sunday, 7), [
            { id: 'a', row: 0, startCol: 2, span: 1 },
        ])
        assert.deepEqual(
            [1, 2, 3].map(col => layoutMonthEvents([event], sunday, 3).get(col)?.layouts.length),
            [0, 1, 0]
        )
    })
})
