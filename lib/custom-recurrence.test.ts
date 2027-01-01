import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import {
    buildCustomRRule,
    type CustomRecurrenceFormValues,
    customRecurrenceDefaults,
    customRecurrenceSchema,
} from './custom-recurrence'
import { intlClock } from './intl-clock'
import type { RuleStart } from './recurrence-text'

// A Tuesday, the second one of the month: 09:00 in Berlin
const start: RuleStart = {
    start: Date.parse('2026-10-13T07:00Z'),
    allDay: false,
    zone: 'Europe/Berlin',
    clock: intlClock,
}
const allDay: RuleStart = {
    start: Date.parse('2026-10-13T00:00Z'),
    allDay: true,
    zone: 'UTC',
    clock: intlClock,
}

const base: CustomRecurrenceFormValues = {
    freq: 'WEEKLY',
    interval: 1,
    byDay: ['TU'],
    endType: 'never',
    untilDate: '',
    count: 13,
    monthlyMode: 'dayOfMonth',
}

function issuePaths(input: CustomRecurrenceFormValues) {
    const result = customRecurrenceSchema.safeParse(input)
    return result.success ? [] : result.error.issues.map(issue => issue.path.join('.'))
}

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

    describe('customRecurrenceSchema', () => {
        test('accepts the defaults', () => {
            expect(issuePaths(customRecurrenceDefaults(start))).toEqual([])
        })

        test('bounds the interval to a whole number from 1 to 99', () => {
            expect(issuePaths({ ...base, interval: 0 })).toEqual(['interval'])
            expect(issuePaths({ ...base, interval: 100 })).toEqual(['interval'])
            expect(issuePaths({ ...base, interval: 1.5 })).toEqual(['interval'])
            expect(issuePaths({ ...base, interval: 99 })).toEqual([])
        })

        test('needs at least one day for a weekly rule', () => {
            expect(issuePaths({ ...base, byDay: [] })).toEqual(['byDay'])
            expect(issuePaths({ ...base, freq: 'MONTHLY', byDay: [] })).toEqual([])
        })

        test('validates the end date only when ending on a date', () => {
            expect(issuePaths({ ...base, untilDate: 'garbage' })).toEqual([])
            expect(issuePaths({ ...base, endType: 'on', untilDate: '' })).toEqual(['untilDate'])
            expect(issuePaths({ ...base, endType: 'on', untilDate: 'next friday' })).toEqual([
                'untilDate',
            ])
            expect(issuePaths({ ...base, endType: 'on', untilDate: '2026-02-30' })).toEqual([
                'untilDate',
            ])
            expect(issuePaths({ ...base, endType: 'on', untilDate: '2026-12-31' })).toEqual([])
        })

        test('bounds the count only when ending after a number of occurrences', () => {
            expect(issuePaths({ ...base, count: 0 })).toEqual([])
            expect(issuePaths({ ...base, endType: 'after', count: 0 })).toEqual(['count'])
            expect(issuePaths({ ...base, endType: 'after', count: 1000 })).toEqual(['count'])
            expect(issuePaths({ ...base, endType: 'after', count: 999 })).toEqual([])
        })
    })

    describe('buildCustomRRule', () => {
        const build = (values: CustomRecurrenceFormValues, from = start) =>
            buildCustomRRule(customRecurrenceSchema.parse(values), from)

        test('builds a weekly rule with its days', () => {
            expect(build({ ...base, interval: 2, byDay: ['TU', 'TH'] })).toBe(
                'FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,TH'
            )
        })

        // The picker shows the days only for a week. The one day that the form holds is not a choice of the user
        test('a daily rule does not keep the one day of the start', () => {
            expect(build({ ...base, freq: 'DAILY', interval: 2 })).toBe('FREQ=DAILY;INTERVAL=2')
            expect(build({ ...base, freq: 'DAILY', byDay: ['MO', 'TU'] })).toBe(
                'FREQ=DAILY;BYDAY=MO,TU'
            )
        })

        test('ends at the last second of the picked day in the zone of the event', () => {
            expect(build({ ...base, endType: 'on', untilDate: '2026-12-31' })).toBe(
                'FREQ=WEEKLY;BYDAY=TU;UNTIL=20261231T225959Z'
            )
        })

        test('an all-day event ends on a date', () => {
            expect(build({ ...base, endType: 'on', untilDate: '2026-12-31' }, allDay)).toBe(
                'FREQ=WEEKLY;BYDAY=TU;UNTIL=20261231'
            )
        })

        test('ends after the picked count and ignores a stale end date', () => {
            expect(build({ ...base, endType: 'after', count: 5, untilDate: 'garbage' })).toBe(
                'FREQ=WEEKLY;BYDAY=TU;COUNT=5'
            )
        })

        test('builds a monthly rule by day of month or weekday position', () => {
            expect(build({ ...base, freq: 'MONTHLY' })).toBe('FREQ=MONTHLY;BYMONTHDAY=13')
            expect(build({ ...base, freq: 'MONTHLY', monthlyMode: 'dayOfWeek' })).toBe(
                'FREQ=MONTHLY;BYDAY=2TU'
            )
        })

        test('the day is the day in the zone of the event', () => {
            // 00:30 on Wednesday the 14th in Berlin
            const late = { ...start, start: Date.parse('2026-10-13T22:30Z') }
            expect(build({ ...base, freq: 'MONTHLY' }, late)).toBe('FREQ=MONTHLY;BYMONTHDAY=14')
        })
    })

    describe('customRecurrenceDefaults', () => {
        test('starts weekly on the event weekday', () => {
            expect(customRecurrenceDefaults(start)).toEqual(base)
        })

        test('loads an existing rule', () => {
            expect(
                customRecurrenceDefaults(start, 'FREQ=WEEKLY;INTERVAL=3;BYDAY=MO,WE;COUNT=4')
            ).toEqual({ ...base, interval: 3, byDay: ['MO', 'WE'], endType: 'after', count: 4 })
            expect(
                customRecurrenceDefaults(start, 'FREQ=DAILY;UNTIL=20261231T225959Z')
            ).toMatchObject({ freq: 'DAILY', endType: 'on', untilDate: '2026-12-31' })
            expect(customRecurrenceDefaults(allDay, 'FREQ=DAILY;UNTIL=20261231')).toMatchObject({
                endType: 'on',
                untilDate: '2026-12-31',
            })
            expect(customRecurrenceDefaults(start, 'FREQ=MONTHLY;BYDAY=2TU')).toMatchObject({
                monthlyMode: 'dayOfWeek',
                byDay: ['TU'],
            })
        })

        test('a rule that cannot be read gives the defaults', () => {
            expect(customRecurrenceDefaults(start, 'FREQ=HOURLY')).toEqual(base)
        })
    })
})
