import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import { intlClock } from '../lib/intl-clock'
import {
    expand,
    isReadable,
    MAX_INSTANCES,
    occurrenceId,
    parseEventId,
    type SeriesEvent,
    walk,
} from './recurrence'
import { ruleCases } from './rrule-cases'
import { utcClock } from './zone-clock'

const HOUR = 3_600_000
const BERLIN = 'Europe/Berlin'

const at = (text: string) => Date.parse(text)
const range = (from: string, to: string) => ({ start: at(from), ends: at(to) })
const short = (ms: number) => `${new Date(ms).toISOString().slice(0, 16)}Z`

function event(recurrence: string, start: string, more: Partial<SeriesEvent> = {}): SeriesEvent {
    return {
        start: at(start),
        ends: at(start) + HOUR,
        all_day: false,
        recurrence,
        timezone: BERLIN,
        ...more,
    }
}

const startsOf = (series: SeriesEvent, from: string, to: string) =>
    expand(series, range(from, to), intlClock).map(found => short(found.start))
const datesOf = (series: SeriesEvent, from: string, to: string) =>
    expand(series, range(from, to), intlClock).map(found => found.date)

describe.each([
    { zone: 'Pacific/Auckland', offset: -780 },
    { zone: 'America/Los_Angeles', offset: 480 },
    { zone: 'UTC', offset: 0 },
])('with the process in $zone', ({ zone, offset }) => {
    beforeAll(() => {
        vi.stubEnv('TZ', zone)
        expect(new Date(Date.UTC(2027, 0, 15)).getTimezoneOffset()).toBe(offset)
    })
    afterAll(() => {
        vi.unstubAllEnvs()
    })

    test.each(ruleCases)('$name', ({ rule, timezone, start, minutes, from, to, starts }) => {
        const series = event(rule, start, {
            ends: at(start) + minutes * 60_000,
            all_day: timezone === null,
            timezone,
        })
        expect(startsOf(series, `${from}T00:00Z`, `${to}T00:00Z`)).toEqual(starts)
    })

    describe('a single event', () => {
        const single = event('', '2027-04-05T10:00Z')

        test('shows when it overlaps the range', () => {
            expect(
                expand(single, range('2027-04-05T10:30Z', '2027-04-06T00:00Z'), intlClock)
            ).toEqual([{ start: single.start, ends: single.ends, date: '2027-04-05' }])
            expect(startsOf(single, '2027-04-05T11:00Z', '2027-04-06T00:00Z')).toEqual([])
            expect(startsOf(single, '2027-04-05T00:00Z', '2027-04-05T10:00Z')).toEqual([])
        })

        test('an event of no length shows at the start of the range', () => {
            const point = { ...single, ends: single.start }
            expect(startsOf(point, '2027-04-05T10:00Z', '2027-04-06T00:00Z')).toHaveLength(1)
        })

        test('the date is the day in the zone of the event', () => {
            const late = event('', '2027-04-05T23:30Z')
            expect(datesOf(late, '2027-04-01T00:00Z', '2027-05-01T00:00Z')).toEqual(['2027-04-06'])
        })
    })

    test('a weekly event keeps 09:00 over the change of March', () => {
        const weekly = event('FREQ=WEEKLY', '2027-03-22T08:00Z')
        expect(startsOf(weekly, '2027-03-22T00:00Z', '2027-04-06T00:00Z')).toEqual([
            '2027-03-22T08:00Z',
            '2027-03-29T07:00Z',
            '2027-04-05T07:00Z',
        ])
    })

    test('the first instance keeps the second time of the double hour', () => {
        const second = event('FREQ=WEEKLY', '2027-10-31T01:30Z')
        expect(startsOf(second, '2027-10-31T00:00Z', '2027-11-08T00:00Z')).toEqual([
            '2027-10-31T01:30Z',
            '2027-11-07T01:30Z',
        ])
    })

    test('an instance that started before the range and ends in it shows', () => {
        const night = event('FREQ=DAILY', '2027-01-01T22:00Z', {
            ends: at('2027-01-02T02:00Z'),
        })
        expect(startsOf(night, '2027-03-10T00:00Z', '2027-03-11T00:00Z')).toEqual([
            '2027-03-09T22:00Z',
            '2027-03-10T22:00Z',
        ])
    })

    test('the start is an instance also when the rule does not name its day', () => {
        const tuesdays = event('FREQ=WEEKLY;BYDAY=TU;COUNT=3', '2027-03-01T08:00Z')
        expect(datesOf(tuesdays, '2027-03-01T00:00Z', '2027-05-01T00:00Z')).toEqual([
            '2027-03-01',
            '2027-03-02',
            '2027-03-09',
        ])
    })

    test('UNTIL as a local time', () => {
        const until = (time: string) =>
            datesOf(
                event(`FREQ=DAILY;UNTIL=20270303T${time}`, '2027-03-01T08:00Z'),
                '2027-03-01T00:00Z',
                '2027-04-01T00:00Z'
            )
        expect(until('090000')).toEqual(['2027-03-01', '2027-03-02', '2027-03-03'])
        expect(until('085959')).toEqual(['2027-03-01', '2027-03-02'])
    })

    test('an all-day series with UNTIL as an instant', () => {
        const days = event('FREQ=DAILY;UNTIL=20270303T000000Z', '2027-03-01T00:00Z', {
            ends: at('2027-03-02T00:00Z'),
            all_day: true,
        })
        expect(datesOf(days, '2027-02-01T00:00Z', '2027-04-01T00:00Z')).toEqual([
            '2027-03-01',
            '2027-03-02',
            '2027-03-03',
        ])
    })

    test('a series from 2016 with no end walks only near the range', () => {
        const old = (rule: string) => event(rule, '2016-01-01T08:00Z')
        const month = range('2027-03-01T00:00Z', '2027-04-01T00:00Z')
        const limits = { DAILY: 40, WEEKLY: 8, MONTHLY: 4, YEARLY: 3 }
        for (const [freq, limit] of Object.entries(limits)) {
            expect(walk(old(`FREQ=${freq}`), month, intlClock).steps).toBeLessThanOrEqual(limit)
        }
        const from = performance.now()
        const found = walk(old('FREQ=DAILY'), month, intlClock)
        console.log(
            `a daily series from 2016, one month: ${(performance.now() - from).toFixed(1)} ms`
        )
        expect(found.occurrences).toHaveLength(31)
    })

    test('a series that starts after the range gives nothing and no walk', () => {
        const later = event('FREQ=DAILY', '2030-01-01T08:00Z')
        const month = range('2027-03-01T00:00Z', '2027-04-01T00:00Z')
        expect(walk(later, month, intlClock)).toEqual({ occurrences: [], steps: 0 })
    })

    test('never more than a fixed number of instances', () => {
        const daily = event('FREQ=DAILY', '2016-01-01T08:00Z')
        const all = range('2016-01-01T00:00Z', '2100-01-01T00:00Z')
        expect(expand(daily, all, intlClock)).toHaveLength(MAX_INSTANCES)
    })

    test('a day that a rule names two times gives one instance', () => {
        const twice = event('FREQ=WEEKLY;BYDAY=MO,MO,MO', '2027-03-01T08:00Z')
        expect(datesOf(twice, '2027-03-01T00:00Z', '2027-03-15T00:00Z')).toEqual([
            '2027-03-01',
            '2027-03-08',
        ])
    })

    test('a rule that never matches ends', () => {
        const never = event('FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=30', '2027-01-01T08:00Z')
        const all = range('2027-01-01T00:00Z', '9999-01-01T00:00Z')
        expect(expand(never, all, intlClock)).toHaveLength(1)
        const huge = event('FREQ=YEARLY;INTERVAL=999999', '2027-01-01T08:00Z')
        expect(expand(huge, all, intlClock)).toHaveLength(1)
    })

    // The work of a walk has a limit in days that it looks at, so a rule of a phone cannot hold the server
    test('a hostile yearly rule walks not more than the limit', () => {
        const positions = Array.from({ length: 53 }, (_, i) => i + 1)
        const days = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'].flatMap(day =>
            positions.flatMap(position => [`${position}${day}`, `-${position}${day}`])
        )
        const hostile = event(
            `FREQ=YEARLY;COUNT=999999;BYSETPOS=366;BYDAY=${days.join(',')}`,
            '0100-01-01T08:00Z'
        )
        const late = range('9999-01-01T00:00Z', '9999-02-01T00:00Z')
        expect(walk(hostile, late, intlClock).steps).toBeLessThanOrEqual(300)
    })

    test('a walk that ends at the limit of days says that it is cut', () => {
        const daily = event('FREQ=DAILY;COUNT=999999', '1930-01-01T08:00Z')
        const all = range('1930-01-01T00:00Z', '9999-01-01T00:00Z')
        expect(walk(daily, all, intlClock, null, Number.POSITIVE_INFINITY).isCut).toBe(true)
        const short = range('1930-01-01T00:00Z', '1930-02-01T00:00Z')
        expect(walk(daily, short, intlClock).isCut).toBeUndefined()
    })

    test('a daily series with COUNT reaches 100 years', () => {
        const long = event('FREQ=DAILY;COUNT=999999', '1930-01-01T08:00Z')
        expect(datesOf(long, '2030-01-01T00:00Z', '2030-01-02T00:00Z')).toEqual(['2030-01-01'])
    })

    test('a position in a year with BYMONTHDAY and no BYMONTH counts in the year', () => {
        const first = event('FREQ=YEARLY;BYDAY=1MO;BYMONTHDAY=1,2,3,4,5,6,7', '2027-01-04T08:00Z')
        expect(datesOf(first, '2027-01-01T00:00Z', '2030-01-01T00:00Z')).toEqual([
            '2027-01-04',
            '2028-01-03',
            '2029-01-01',
        ])
    })

    test.each([
        'FREQ=SECONDLY',
        'FREQ=HOURLY',
        'FREQ=DAILY;BYHOUR=1,2',
        'daily',
    ])('%s is not readable and shows only the first instance', rule => {
        const series = event(rule, '2027-03-01T08:00Z')
        expect(isReadable(rule)).toBe(false)
        expect(startsOf(series, '2027-03-01T00:00Z', '2027-04-01T00:00Z')).toEqual([
            '2027-03-01T08:00Z',
        ])
        expect(startsOf(series, '2027-03-02T00:00Z', '2027-04-01T00:00Z')).toEqual([])
    })

    test('no rule and a rule that can be read are readable', () => {
        expect(isReadable('')).toBe(true)
        expect(isReadable(null)).toBe(true)
        expect(isReadable('FREQ=DAILY')).toBe(true)
    })

    test('a zone name that no clock knows: the zone of the calendar, then UTC', () => {
        const series = event('FREQ=WEEKLY', '2027-03-22T08:00Z', {
            timezone: 'W. Europe Standard Time',
        })
        const two = range('2027-03-22T00:00Z', '2027-03-30T00:00Z')
        const hours = (calendarZone?: string) =>
            expand(series, two, intlClock, calendarZone).map(found => short(found.start))
        expect(hours(BERLIN)).toEqual(['2027-03-22T08:00Z', '2027-03-29T07:00Z'])
        expect(hours('nonsense')).toEqual(['2027-03-22T08:00Z', '2027-03-29T08:00Z'])
        expect(hours()).toEqual(['2027-03-22T08:00Z', '2027-03-29T08:00Z'])
    })

    test('with utcClock the instances keep the time in UTC', () => {
        const weekly = event('FREQ=WEEKLY', '2027-03-22T08:00Z')
        const found = expand(weekly, range('2027-03-22T00:00Z', '2027-03-30T00:00Z'), utcClock)
        expect(found.map(one => short(one.start))).toEqual([
            '2027-03-22T08:00Z',
            '2027-03-29T08:00Z',
        ])
    })
})

describe('the id of an instance', () => {
    test('names the event and the day', () => {
        const id = occurrenceId('abc', '2027-03-01')
        expect(parseEventId(id)).toEqual({ baseId: 'abc', occurrenceDate: '2027-03-01' })
        expect(parseEventId('abc')).toEqual({ baseId: 'abc' })
    })
})
