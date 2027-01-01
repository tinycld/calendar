import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { focusDateOf, whenOf } from './view-dates'

const at = (day: number, hour = 0) => new Date(2027, 0, day, hour)
const lastOf = (day: number) => new Date(2027, 0, day, 23, 59, 59, 999)

describe('the day of a link, west of UTC', () => {
    const before = process.env.TZ
    beforeAll(() => {
        process.env.TZ = 'America/Los_Angeles'
    })
    afterAll(() => {
        process.env.TZ = before
    })

    // `at` of an all-day event is midnight UTC of its day, which is the evening of the day before here
    test('an all-day event opens its own day', () => {
        const instant = String(Date.UTC(2027, 0, 4))
        expect(focusDateOf(undefined, instant, true)).toEqual(at(4))
    })

    test('a timed event opens the day of the device', () => {
        const instant = String(Date.UTC(2027, 0, 4, 3))
        expect(focusDateOf(undefined, instant, false)).toEqual(at(3))
    })

    // While the event of a link loads, nothing says if it is all-day. An all-day `at` is always midnight UTC
    test('with no event yet, an instant at midnight UTC opens its UTC day', () => {
        const instant = String(Date.UTC(2027, 0, 4))
        expect(focusDateOf(undefined, instant)).toEqual(at(4))
    })

    test('with no event yet, another instant opens the day of the device', () => {
        const instant = String(Date.UTC(2027, 0, 4, 3))
        expect(focusDateOf(undefined, instant)).toEqual(at(3))
    })

    test('the date of the address wins', () => {
        const instant = String(Date.UTC(2027, 0, 4))
        expect(focusDateOf('2027-01-09', instant, true)).toEqual(at(9))
    })
})

describe('the days and times of an event', () => {
    test('an all-day event of one day has that day', () => {
        expect(whenOf({ start: at(4), end: lastOf(4) }, true)).toBe('Monday, January 4')
    })

    test('an all-day event of three days has its first and last day', () => {
        expect(whenOf({ start: at(4), end: lastOf(6) }, true)).toBe(
            'Monday, January 4 – Wednesday, January 6'
        )
    })

    test('a timed event of one day has its day and times', () => {
        expect(whenOf({ start: at(4, 9), end: at(4, 10) }, false)).toBe(
            'Monday, January 4\n9:00 AM – 10:00 AM'
        )
    })

    test('a timed event that ends at midnight is on one day', () => {
        expect(whenOf({ start: at(4, 23), end: at(5) }, false)).toBe(
            'Monday, January 4\n11:00 PM – 12:00 AM'
        )
    })

    test('a timed event over two days has both days', () => {
        expect(whenOf({ start: at(4, 23), end: at(5, 1) }, false)).toBe(
            'Monday, January 4, 11:00 PM –\nTuesday, January 5, 1:00 AM'
        )
    })
})
