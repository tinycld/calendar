import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import {
    buildCustomRRule,
    type CustomRecurrenceFormValues,
    customRecurrenceDefaults,
    customRecurrenceSchema,
    isShownInFull,
    presetsWithRule,
} from './custom-recurrence'
import { intlClock } from './intl-clock'
import { contextualPresets, describeRule, type RuleStart } from './recurrence-text'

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

    // A phone can send a rule that the dialog cannot show in full. The dialog must not change it
    describe('a load and a save', () => {
        // The last Friday of October 2026, which is also the fourth one
        const friday = { ...start, start: Date.parse('2026-10-23T07:00Z') }
        const fourthAndLast = { ...start, start: Date.parse('2027-02-26T08:00Z') }
        const save = (rule: string, from: RuleStart, change = {}) => {
            const values = { ...customRecurrenceDefaults(from, rule), ...change }
            return buildCustomRRule(customRecurrenceSchema.parse(values), from, rule)
        }

        test.each([
            ['FREQ=YEARLY;BYMONTH=3;BYDAY=2SU', start],
            ['FREQ=MONTHLY;BYDAY=-1FR', fourthAndLast],
            ['FREQ=MONTHLY;BYDAY=-1FR', friday],
            ['FREQ=MONTHLY;BYMONTHDAY=-1', start],
            ['FREQ=MONTHLY;BYMONTHDAY=15', start],
            ['FREQ=MONTHLY;BYDAY=WE;BYSETPOS=3', start],
            ['FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,SU;WKST=SU', start],
            ['FREQ=WEEKLY;WKST=SU;BYDAY=TU', start],
            ['FREQ=DAILY;BYMONTH=1', start],
            ['FREQ=DAILY;BYDAY=MO', start],
            ['FREQ=DAILY;COUNT=5000', start],
            ['FREQ=DAILY;INTERVAL=400', start],
            ['FREQ=DAILY;UNTIL=20261231T090000Z', start],
            ['FREQ=HOURLY;INTERVAL=4', start],
            ['freq=weekly;byday=th,tu;', start],
        ])('with no change gives the same text: %s', (rule, from) => {
            expect(save(rule, from)).toBe(rule)
        })

        test.each([
            'FREQ=YEARLY;BYMONTH=3;BYDAY=2SU',
            'FREQ=MONTHLY;BYMONTHDAY=-1',
            'FREQ=MONTHLY;BYDAY=WE;BYSETPOS=3',
            'FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,SU;WKST=SU',
            'FREQ=DAILY;COUNT=5000',
            'FREQ=HOURLY',
        ])('is not shown in full: %s', rule => {
            expect(isShownInFull(rule, start)).toBe(false)
        })

        test.each([
            '',
            'FREQ=DAILY',
            'FREQ=WEEKLY',
            'FREQ=WEEKLY;BYDAY=TH,TU;WKST=SU',
            'FREQ=MONTHLY',
            'FREQ=MONTHLY;BYDAY=2TU',
            'FREQ=MONTHLY;BYMONTHDAY=13',
            'FREQ=YEARLY;INTERVAL=2;COUNT=4',
            'FREQ=DAILY;UNTIL=20261231T225959Z',
        ])('is shown in full: %s', rule => {
            expect(isShownInFull(rule, start)).toBe(true)
        })

        // With no entry of its own, a picker shows such a rule as no choice, and a save can drop it
        test('the presets keep a rule that the dialog cannot show, as Custom with its words', () => {
            const labelOf = (rule: string) =>
                presetsWithRule(start, rule).find(option => option.value === rule)?.label
            const rule = 'FREQ=MONTHLY;BYMONTHDAY=-1'
            expect(labelOf(rule)).toBe(`Custom: ${describeRule(rule, start)}`)
            expect(labelOf('FREQ=HOURLY')).toBe('Custom')
        })

        test('the presets show an unlisted rule of the dialog with its words', () => {
            expect(presetsWithRule(start, 'FREQ=DAILY;INTERVAL=3')).toContainEqual({
                label: 'Every 3 days',
                value: 'FREQ=DAILY;INTERVAL=3',
            })
            const plain = contextualPresets(start)
            for (const listed of ['', 'FREQ=DAILY']) {
                expect(presetsWithRule(start, listed)).toEqual(plain)
            }
        })

        test('a change of the user replaces the rule', () => {
            expect(save('FREQ=MONTHLY;BYMONTHDAY=-1', start, { interval: 2 })).toBe(
                'FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=13'
            )
            expect(save('FREQ=HOURLY', start, { freq: 'DAILY' })).toBe('FREQ=DAILY')
        })
    })
})
