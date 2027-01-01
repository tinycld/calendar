import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import { intlClock } from './intl-clock'
import { contextualPresets, describeRule, type RuleStart } from './recurrence-text'

// 09:00 in Berlin on the day
const on = (day: string): RuleStart => ({
    start: Date.parse(`${day}T07:00Z`),
    allDay: false,
    zone: 'Europe/Berlin',
    clock: intlClock,
})
const april5 = on('2026-04-05')
const april6 = on('2026-04-06')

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

    test.each([
        ['FREQ=DAILY', april5, 'Daily'],
        ['FREQ=DAILY;INTERVAL=3', april5, 'Every 3 days'],
        ['FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR', april5, 'Every weekday (Monday to Friday)'],
        ['FREQ=WEEKLY', april6, 'Weekly on Monday'],
        ['FREQ=WEEKLY;BYDAY=MO', april6, 'Weekly on Monday'],
        ['FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,FR', april6, 'Every 2 weeks on Monday, Friday'],
        ['FREQ=MONTHLY;BYDAY=1MO', april6, 'Monthly on the first Monday'],
        ['FREQ=MONTHLY;BYDAY=-1FR', april6, 'Monthly on the last Friday'],
        ['FREQ=MONTHLY;BYDAY=WE;BYSETPOS=3', april6, 'Monthly on the third Wednesday'],
        ['FREQ=MONTHLY', april6, 'Monthly on day 6'],
        ['FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=15', april6, 'Every 2 months on day 15'],
        ['FREQ=MONTHLY;BYMONTHDAY=-1', april6, 'Monthly on the last day'],
        ['FREQ=YEARLY', april5, 'Annually on April 5'],
        ['FREQ=DAILY;COUNT=10', april5, 'Daily, 10 times'],
        ['FREQ=DAILY;UNTIL=20261231T225959Z', april5, 'Daily, until December 31, 2026'],
        ['FREQ=DAILY;UNTIL=20261231', april5, 'Daily, until December 31, 2026'],
        // A phone can send these: the words do not name their parts
        ['FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1', april6, 'Custom repeat'],
        ['FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', april6, 'Custom repeat'],
        ['FREQ=DAILY;BYMONTH=1', april6, 'Custom repeat'],
        ['FREQ=DAILY;BYDAY=MO,TU', april6, 'Weekly on Monday, Tuesday'],
        ['FREQ=DAILY;INTERVAL=2;BYDAY=MO,TU,WE,TH,FR', april6, 'Custom repeat'],
        ['FREQ=DAILY;INTERVAL=2;BYDAY=MO', april6, 'Custom repeat'],
        ['FREQ=MONTHLY;BYDAY=-2FR', april6, 'Custom repeat'],
        ['FREQ=MONTHLY;BYDAY=FR;BYSETPOS=-2', april6, 'Custom repeat'],
        ['FREQ=HOURLY', april6, ''],
        ['', april6, ''],
    ])('%s', (rule, start, words) => {
        expect(describeRule(rule, start)).toBe(words)
    })

    test('the presets of a Monday', () => {
        expect(contextualPresets(april6).map(preset => preset.value)).toEqual([
            '',
            'FREQ=DAILY',
            'FREQ=WEEKLY;BYDAY=MO',
            'FREQ=MONTHLY;BYDAY=1MO',
            'FREQ=YEARLY',
            'FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR',
            '__custom__',
        ])
        expect(contextualPresets(april6)[4]?.label).toBe('Annually on April 6')
    })
})
