// A series with `COUNT` jumps over most of its past instances by arithmetic. The proof here is the full walk: a range
// that starts at the start of the series has nothing to jump over
import { describe, expect, test } from 'vitest'
import { type SeriesEvent, walk } from './recurrence'
import { utcClock } from './zone-clock'

const DAY = 86_400_000

// Each form that jumps, and forms that must not jump
const FORMS = [
    'FREQ=DAILY',
    'FREQ=DAILY;BYDAY=MO',
    'FREQ=DAILY;BYDAY=MO,WE,SA,SU',
    'FREQ=WEEKLY',
    'FREQ=WEEKLY;BYDAY=MO',
    'FREQ=WEEKLY;BYDAY=SU,TU,FR',
    'FREQ=WEEKLY;BYDAY=SU,TU,FR;WKST=SU',
    'FREQ=MONTHLY',
    'FREQ=YEARLY',
    'FREQ=MONTHLY;BYDAY=MO',
    'FREQ=MONTHLY;BYMONTHDAY=31',
    'FREQ=DAILY;BYMONTH=2',
    'FREQ=WEEKLY;BYDAY=MO,TU;BYSETPOS=-1',
]
// A Monday, a Wednesday, a Sunday, the days at the end of a month, and the day that most years do not have
const STARTS = ['2027-03-01', '2027-03-03', '2027-03-07', '2027-01-28', '2027-01-31', '2028-02-29']
const INTERVALS = [1, 2, 3, 7]
const COUNTS = [1, 2, 5, 40, 500]
const AFTER_DAYS = [0, 1, 7, 45, 400, 3000]

function startsOf(series: SeriesEvent, start: number, from: number) {
    const range = { start, ends: from + 800 * DAY }
    const { occurrences } = walk(series, range, utcClock, null, Number.POSITIVE_INFINITY)
    return occurrences.map(found => found.start).filter(time => time >= from)
}

describe('the jump over the past of a series with COUNT', () => {
    test.each(FORMS)('%s gives the instances of the full walk', form => {
        for (const day of STARTS) {
            const start = Date.parse(`${day}T09:00Z`)
            for (const interval of INTERVALS) {
                for (const count of COUNTS) {
                    const recurrence = `${form};INTERVAL=${interval};COUNT=${count}`
                    // With no length, an instance is in a range only when it starts in it
                    const series = { start, ends: start, all_day: false, recurrence }
                    for (const days of AFTER_DAYS) {
                        const from = start + days * DAY
                        expect(
                            startsOf(series, from, from),
                            `${recurrence} ${day} ${days}`
                        ).toEqual(startsOf(series, start, from))
                    }
                }
            }
        }
    })

    test('a simple series of many years reads a few periods', () => {
        const start = Date.parse('1980-03-03T09:00Z')
        const month = { start: Date.parse('2027-03-01Z'), ends: Date.parse('2027-04-01Z') }
        for (const form of ['FREQ=DAILY;BYDAY=MO,FR', 'FREQ=WEEKLY;BYDAY=MO', 'FREQ=MONTHLY']) {
            const series = {
                start,
                ends: start,
                all_day: false,
                recurrence: `${form};COUNT=999999`,
            }
            expect(walk(series, month, utcClock).steps, form).toBeLessThanOrEqual(45)
        }
    })
})
