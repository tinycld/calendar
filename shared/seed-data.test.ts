import { type DaySpec, dayAt } from '@ferrobase/client/seed'
import { describe, expect, test } from 'vitest'
import { parseRule } from './rrule'
import {
    CALENDARS,
    EVENTS,
    MANY_EVENTS,
    MEMBERS,
    manyEvent,
    PERSONAL,
    seedTimes,
} from './seed-data'

const START = { day: '2027-01-01', utcOffsetMinutes: 0 }
const DAY = 86_400_000

/** The first, the 15th and the last day of each month of 2027 and 2028, and 29 February 2028. */
const ANCHORS = [
    '2028-02-29',
    ...Array.from({ length: 24 }, (_, months) =>
        ([1, 15, 'end'] as const).map(day => dayAt({ months, day }, START))
    ).flat(),
]

const CALENDAR_KEYS = [PERSONAL, ...CALENDARS.map(calendar => calendar.key)]

describe.each(ANCHORS)('the events at the anchor %s', day => {
    const clock = { day, utcOffsetMinutes: 0 }
    const dayOf = (spec: DaySpec) => dayAt(spec, clock)
    const timed = EVENTS.filter(event => !event.all_day)

    test('no timed event of today starts before 09:00', () => {
        const today = timed
            .map(event => new Date(seedTimes(event, clock).start))
            .filter(start => start.toISOString().startsWith(dayOf({ days: 0 })))
        expect(today.length).toBeGreaterThan(0)
        for (const start of today) expect(start.getUTCHours()).toBeGreaterThanOrEqual(9)
    })

    // The server has no zones (G51), so the seed writes the hour in UTC and the browser of a spec uses UTC
    test('the standup is at 09:00 UTC of today', () => {
        const standup = EVENTS.find(event => event.title === 'Team Standup')
        expect(standup && seedTimes(standup, clock).start).toBe(
            Date.parse(`${dayOf({ days: 0 })}T09:00:00Z`)
        )
    })

    test('each event ends after its start, and an all-day event has whole days', () => {
        for (const event of EVENTS) {
            const { start, ends } = seedTimes(event, clock)
            expect(ends, event.key).toBeGreaterThan(start)
            if (event.all_day) expect([start % DAY, ends % DAY], event.key).toEqual([0, 0])
        }
    })
})

describe('the seed data of calendar', () => {
    test('each event is in a calendar of the list', () => {
        for (const event of EVENTS) expect(CALENDAR_KEYS, event.key).toContain(event.calendar)
        for (const { calendar } of MEMBERS) expect(CALENDAR_KEYS).toContain(calendar)
    })

    test('each event has a key of its own, and each guest of it an address of its own', () => {
        const keys = EVENTS.map(event => event.key)
        expect(new Set(keys).size).toBe(keys.length)
        for (const { key, guests } of EVENTS) {
            expect(new Set(guests.map(guest => guest.email)).size, key).toBe(guests.length)
        }
    })

    test('the app can read each repeat rule', () => {
        const rules = EVENTS.map(event => event.recurrence).filter(rule => rule !== '')
        expect(rules.length).toBeGreaterThan(0)
        for (const rule of rules) expect(parseRule(rule), rule).not.toBeNull()
    })

    test('Holidays has one private event, which its viewer sees as Busy', () => {
        const found = EVENTS.filter(
            event => event.calendar === 'holidays' && event.visibility === 'private'
        )
        expect(found).toHaveLength(1)
        expect(MEMBERS).toContainEqual({ calendar: 'holidays', role: 'viewer' })
        expect(MEMBERS).toContainEqual({ calendar: 'team', role: 'editor' })
    })

    // The shape of the baseline of the speed measure
    test('the many events fill two years, about 200 in a month', () => {
        const starts = Array.from({ length: MANY_EVENTS.count }, (_, index) =>
            new Date(seedTimes(manyEvent(index + 1), START).start).toISOString()
        )
        const months = Map.groupBy(starts, start => start.slice(0, 7))
        const sorted = starts.toSorted()
        const days = (Date.parse(sorted.at(-1) ?? '') - Date.parse(sorted[0] ?? '')) / 86_400_000
        expect(Math.round(days)).toBe(729)
        const thisMonth = months.get(START.day.slice(0, 7))
        expect(thisMonth?.length).toBeGreaterThan(180)
        expect(thisMonth?.length).toBeLessThan(230)
    })

    test('the many events are 5,000 in 5 calendars, and 200 of them repeat', () => {
        const many = Array.from({ length: MANY_EVENTS.count }, (_, index) => manyEvent(index + 1))
        expect(many).toHaveLength(5_000)
        const perCalendar = Map.groupBy(many, event => event.calendarNumber)
        expect([...perCalendar.keys()]).toEqual([0, 1, 2, 3, 4])
        for (const events of perCalendar.values()) expect(events).toHaveLength(1_000)
        expect(many.filter(event => event.recurrence !== '')).toHaveLength(200)
        expect(new Set(many.map(event => event.key)).size).toBe(5_000)
        for (const event of many) {
            const { start, ends } = seedTimes(event, START)
            expect(new Date(start).getUTCHours()).toBeGreaterThanOrEqual(9)
            expect(ends).toBeGreaterThan(start)
        }
    })
})
