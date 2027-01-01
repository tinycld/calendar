import { describe, expect, test } from 'vitest'
import { recurrenceEnd } from './recurrence-end'

const start = Date.UTC(2027, 2, 1, 9)
const ends = Date.UTC(2027, 2, 1, 10)
const of = (recurrence: string, allDay = false) =>
    recurrenceEnd({ start, ends, all_day: allDay, recurrence })

describe('recurrenceEnd', () => {
    test('a single event: its end', () => {
        expect(of('')).toBe(ends)
        expect(recurrenceEnd({ start, ends, all_day: false, recurrence: null })).toBe(ends)
    })

    test('UNTIL plus the length of the event', () => {
        expect(of('FREQ=DAILY;UNTIL=20270310T090000Z')).toBe(Date.UTC(2027, 2, 10, 10))
        expect(of('freq=daily;until=20270310T090000Z;interval=2')).toBe(Date.UTC(2027, 2, 10, 10))
    })

    // A date or a local time has no zone here, so the end is one day later: never before the last instance
    test('UNTIL with no zone', () => {
        expect(of('FREQ=DAILY;UNTIL=20270310')).toBe(Date.UTC(2027, 2, 11, 1))
        expect(of('FREQ=DAILY;UNTIL=20270310T090000')).toBe(Date.UTC(2027, 2, 11, 10))
        const day = { start: Date.UTC(2027, 2, 1), ends: Date.UTC(2027, 2, 2), all_day: true }
        expect(recurrenceEnd({ ...day, recurrence: 'FREQ=DAILY;UNTIL=20270310' })).toBe(
            Date.UTC(2027, 2, 11)
        )
    })

    test('null for COUNT, for no end and for an UNTIL that does not parse', () => {
        expect(of('FREQ=DAILY;COUNT=3')).toBeNull()
        expect(of('FREQ=WEEKLY')).toBeNull()
        expect(of('FREQ=DAILY;UNTIL=soon')).toBeNull()
    })
})
