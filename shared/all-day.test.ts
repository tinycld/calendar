import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import { allDayRange, lastDayOf } from './all-day'

// The offset of the process on 15 January, in minutes, proves that the zone is set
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

    test('an all-day event stays on its days', () => {
        const range = { start: Date.UTC(2027, 0, 2), ends: Date.UTC(2027, 0, 5) }
        expect(allDayRange('2027-01-02', '2027-01-04')).toEqual(range)
        expect(lastDayOf(range.ends)).toBe('2027-01-04')
        expect(allDayRange('2027-03-28', '2027-03-28')).toEqual({
            start: Date.UTC(2027, 2, 28),
            ends: Date.UTC(2027, 2, 29),
        })
    })
})
