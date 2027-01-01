import { describe, expect, test } from 'vitest'
import { intlClock } from '../lib/intl-clock'
import { expand } from './recurrence'
import { recurrenceEnd } from './recurrence-end'
import { ruleCases } from './rrule-cases.fixture'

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
        // A day ends up to 16 hours later in a zone west of UTC, so its date needs two days
        expect(of('FREQ=DAILY;UNTIL=20270310')).toBe(Date.UTC(2027, 2, 12, 1))
        expect(of('FREQ=DAILY;UNTIL=20270310T090000')).toBe(Date.UTC(2027, 2, 11, 10))
        const day = { start: Date.UTC(2027, 2, 1), ends: Date.UTC(2027, 2, 2), all_day: true }
        expect(recurrenceEnd({ ...day, recurrence: 'FREQ=DAILY;UNTIL=20270310' })).toBe(
            Date.UTC(2027, 2, 11)
        )
    })

    test('the last instance of a date UNTIL in a zone west of UTC', () => {
        // 20:00 in Los Angeles, so the instance of 5 March ends on 6 March at 05:00 UTC
        const evening = { start: Date.parse('2027-03-02T04:00Z'), all_day: false }
        const end = recurrenceEnd({
            ...evening,
            ends: evening.start + 3_600_000,
            recurrence: 'FREQ=DAILY;UNTIL=20270305',
        })
        expect(end).toBeGreaterThanOrEqual(Date.parse('2027-03-06T05:00Z'))
    })

    // The start is always an instance
    test('an UNTIL before the start gives not less than the end of the event', () => {
        expect(of('FREQ=DAILY;UNTIL=20200101')).toBe(ends)
        expect(of('FREQ=DAILY;UNTIL=20200101T000000Z')).toBe(ends)
    })

    test('null for COUNT, for no end and for an UNTIL that does not parse', () => {
        expect(of('FREQ=DAILY;COUNT=3')).toBeNull()
        expect(of('FREQ=WEEKLY')).toBeNull()
        expect(of('FREQ=DAILY;UNTIL=soon')).toBeNull()
    })
})

// Each rule of `rrule-cases.fixture.ts` with an UNTIL in place of its end, in zones at both sides of UTC
describe('recurrenceEnd is never before the end of the last instance', () => {
    const DAY = 86_400_000
    const digits = (ms: number) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, '')
    const untils = (ms: number) => [digits(ms).slice(0, 8), digits(ms).slice(0, -1), digits(ms)]
    const zones = [
        'Etc/GMT+12',
        'America/Los_Angeles',
        'Europe/Berlin',
        'Pacific/Auckland',
        'Pacific/Kiritimati',
    ]
    const offsets = [-40 * DAY, 0, 4 * DAY, 400 * DAY, 800 * DAY]

    test.each(ruleCases)('$name', ({ rule, timezone, start: text, minutes }) => {
        const start = Date.parse(text)
        const open = rule
            .split(';')
            .filter(part => !/^(COUNT|UNTIL)=/.test(part))
            .join(';')
        const early: string[] = []
        for (const zone of zones) {
            for (const until of offsets.flatMap(offset => untils(start + offset))) {
                const series = {
                    start,
                    ends: start + minutes * 60_000,
                    all_day: timezone === null,
                    recurrence: `${open};UNTIL=${until}`,
                    timezone: zone,
                }
                const found = expand(
                    series,
                    { start: start - DAY, ends: start + 900 * DAY },
                    intlClock
                )
                const last = Math.max(...found.map(one => one.ends))
                const end = recurrenceEnd(series) ?? Number.POSITIVE_INFINITY
                if (end < last) early.push(`${zone} ${until}`)
            }
        }
        expect(early).toEqual([])
    })
})
