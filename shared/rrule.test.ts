import { describe, expect, test } from 'vitest'
import { buildRule, parseRule, untilOf } from './rrule'

describe('parseRule', () => {
    test('each part', () => {
        expect(
            parseRule('FREQ=MONTHLY;INTERVAL=2;BYDAY=MO,-1FR;BYMONTH=3,9;BYSETPOS=-1;WKST=SU')
        ).toEqual({
            freq: 'MONTHLY',
            interval: 2,
            byDay: [
                { day: 1, position: null },
                { day: 5, position: -1 },
            ],
            byMonthDay: [],
            byMonth: [3, 9],
            bySetPos: [-1],
            weekStart: 0,
            count: null,
            until: null,
        })
        expect(parseRule('freq=daily;count=5;')).toMatchObject({ freq: 'DAILY', count: 5 })
        expect(parseRule('FREQ=MONTHLY;BYMONTHDAY=31,-1')?.byMonthDay).toEqual([31, -1])
    })

    test('a value that a rule names two times, also in two forms, is there one time', () => {
        expect(parseRule('FREQ=MONTHLY;BYDAY=MO,1MO,+1MO,01MO')?.byDay).toEqual([
            { day: 1, position: null },
            { day: 1, position: 1 },
        ])
        expect(parseRule('FREQ=MONTHLY;BYSETPOS=1,+1,01')?.bySetPos).toEqual([1])
    })

    test('a text longer than a rule can need is not readable', () => {
        const long = `FREQ=MONTHLY;BYDAY=${'MO,'.repeat(5_000)}MO`
        expect(parseRule(long)).toBeNull()
    })

    test('UNTIL as a date, as a local time and as an instant', () => {
        expect(parseRule('FREQ=DAILY;UNTIL=20270310')?.until).toEqual({
            ms: Date.UTC(2027, 2, 10),
            kind: 'date',
        })
        expect(parseRule('FREQ=DAILY;UNTIL=20270310T090000')?.until).toEqual({
            ms: Date.UTC(2027, 2, 10, 9),
            kind: 'local',
        })
        expect(parseRule('FREQ=DAILY;UNTIL=20270310T090000Z')?.until).toEqual({
            ms: Date.UTC(2027, 2, 10, 9),
            kind: 'utc',
        })
        expect(untilOf('FREQ=HOURLY;UNTIL=20270310')).toEqual({
            ms: Date.UTC(2027, 2, 10),
            kind: 'date',
        })
    })

    test.each([
        '',
        'daily',
        'RRULE:FREQ=DAILY',
        'FREQ=SECONDLY',
        'FREQ=MINUTELY',
        'FREQ=HOURLY',
        'INTERVAL=2',
        'FREQ=DAILY;INTERVAL=0',
        'FREQ=DAILY;INTERVAL=99999999999',
        'FREQ=DAILY;COUNT=0',
        'FREQ=DAILY;COUNT=2;UNTIL=20270101',
        'FREQ=DAILY;UNTIL=soon',
        'FREQ=DAILY;BYHOUR=9',
        'FREQ=YEARLY;BYWEEKNO=20',
        'FREQ=YEARLY;BYYEARDAY=1',
        'FREQ=WEEKLY;BYDAY=1MO',
        'FREQ=WEEKLY;BYMONTHDAY=1',
        'FREQ=MONTHLY;BYDAY=XX',
        'FREQ=MONTHLY;BYDAY=0MO',
        'FREQ=MONTHLY;BYMONTHDAY=32',
        'FREQ=MONTHLY;BYMONTH=13',
        'FREQ=MONTHLY;BYSETPOS=0',
        'FREQ=DAILY;FREQ=DAILY',
        'FREQ=DAILY;X-NEW=1',
        'FREQ=DAILY;INTERVAL',
    ])('cannot read %j', text => {
        expect(parseRule(text)).toBeNull()
    })
})

describe('buildRule', () => {
    test('the parts in one order, and no INTERVAL of 1', () => {
        expect(buildRule({ freq: 'DAILY', interval: 1 })).toBe('FREQ=DAILY')
        expect(buildRule({ freq: 'WEEKLY', interval: 2, byDay: ['MO', 'WE'], count: 4 })).toBe(
            'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=4'
        )
        expect(buildRule({ freq: 'MONTHLY', byMonthDay: [15], until: '20260706' })).toBe(
            'FREQ=MONTHLY;BYMONTHDAY=15;UNTIL=20260706'
        )
    })
})
