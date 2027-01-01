import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import type { WallTime } from '../shared/zone-clock'
import { intlClock } from './intl-clock'

const wallText = ({ year, month, day, hour, minute }: WallTime) =>
    `${year}-${month}-${day} ${hour}:${minute}`

function wallOf(text: string): WallTime {
    const [year = 0, month = 0, day = 0, hour = 0, minute = 0] = text.split(/[- :]/).map(Number)
    return { year, month, day, hour, minute, second: 0 }
}

// The two changes of 2027 in some zones: the hour that is missing and the hour that comes two times. `back` is the wall
// time of the instant, when it is not `wall`
const CASES = [
    { zone: 'Pacific/Auckland', wall: '2027-4-4 2:30', instant: '2027-04-03T13:30Z' },
    {
        zone: 'Pacific/Auckland',
        wall: '2027-9-26 2:30',
        instant: '2027-09-25T14:30Z',
        back: '2027-9-26 3:30',
    },
    {
        zone: 'America/Los_Angeles',
        wall: '2027-3-14 2:30',
        instant: '2027-03-14T10:30Z',
        back: '2027-3-14 3:30',
    },
    { zone: 'America/Los_Angeles', wall: '2027-11-7 1:30', instant: '2027-11-07T08:30Z' },
    {
        zone: 'Europe/Berlin',
        wall: '2027-3-28 2:30',
        instant: '2027-03-28T01:30Z',
        back: '2027-3-28 3:30',
    },
    { zone: 'Europe/Berlin', wall: '2027-10-31 2:30', instant: '2027-10-31T00:30Z' },
    { zone: 'Asia/Kolkata', wall: '2027-3-28 2:30', instant: '2027-03-27T21:00Z' },
    { zone: 'Australia/Lord_Howe', wall: '2027-4-4 1:45', instant: '2027-04-03T14:45Z' },
    { zone: 'Asia/Kathmandu', wall: '2027-1-1 0:0', instant: '2026-12-31T18:15Z' },
    { zone: 'UTC', wall: '2027-1-1 0:0', instant: '2027-01-01T00:00Z' },
]

describe.each([
    { process: 'Pacific/Auckland', offset: -780 },
    { process: 'America/Los_Angeles', offset: 480 },
    { process: 'UTC', offset: 0 },
])('with the process in $process', ({ process, offset }) => {
    beforeAll(() => {
        vi.stubEnv('TZ', process)
        expect(new Date(Date.UTC(2027, 0, 15)).getTimezoneOffset()).toBe(offset)
    })
    afterAll(() => {
        vi.unstubAllEnvs()
    })

    test.each(CASES)('$zone $wall', ({ zone, wall, instant, back }) => {
        const got = intlClock.toInstant(wallOf(wall), zone)
        expect(got).toBe(Date.parse(instant))
        expect(wallText(intlClock.toWall(got, zone))).toBe(back ?? wall)
    })
})

describe('a zone name that Intl does not know', () => {
    test('is not known, and reads as UTC with no throw', () => {
        const ms = Date.UTC(2027, 5, 1, 12)
        for (const zone of ['', 'W. Europe Standard Time', 'Mars/Olympus']) {
            expect(intlClock.knows(zone)).toBe(false)
            expect(intlClock.toWall(ms, zone).hour).toBe(12)
            expect(intlClock.toInstant(wallOf('2027-6-1 12:0'), zone)).toBe(ms)
        }
        expect(intlClock.knows('Europe/Berlin')).toBe(true)
    })
})

test('makes one formatter for each zone, also for a name that it refuses', () => {
    const Real = Intl.DateTimeFormat
    let made = 0
    Intl.DateTimeFormat = class extends Real {
        constructor(locales?: Intl.LocalesArgument, options?: Intl.DateTimeFormatOptions) {
            made++
            super(locales, options)
        }
    } as typeof Real
    for (let i = 0; i < 100; i++) {
        intlClock.toWall(i * 3_600_000, 'America/Bogota')
        intlClock.knows('Not/AZone2')
    }
    Intl.DateTimeFormat = Real
    expect(made).toBe(2)
})
