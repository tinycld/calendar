import { afterAll, describe, expect, it, vi } from 'vitest'
import { columnsOf, newValues, nextHalfHour, valuesOf, zoneName } from './event-form-seed'

// Not in a hook: the rows below are made before the first hook
vi.stubEnv('TZ', 'Pacific/Auckland')
afterAll(() => vi.unstubAllEnvs())

const row = {
    title: 'Standup',
    start: new Date(2027, 0, 13, 23, 30).getTime(),
    ends: new Date(2027, 0, 13, 23, 45).getTime() + 30_000,
    all_day: false,
    calendar: 'c1',
    visibility: 'default' as const,
}
// 13 to 15 January: midnight UTC, and the day after the last day
const allDay = {
    ...row,
    all_day: true,
    start: Date.UTC(2027, 0, 13),
    ends: Date.UTC(2027, 0, 16),
}

describe('valuesOf', () => {
    it('shows the days and times of the device', () => {
        expect(valuesOf(row)).toMatchObject({
            startDate: '2027-01-13',
            startTime: '23:30',
            endDate: '2027-01-13',
            endTime: '23:45',
        })
    })

    it('shows the last day of an all-day event, in each zone', () => {
        expect(valuesOf(allDay)).toMatchObject({ startDate: '2027-01-13', endDate: '2027-01-15' })
    })

    it('gives an empty value for a column that the row lacks', () => {
        expect(valuesOf(row)).toMatchObject({
            description: '',
            location: '',
            recurrence: '',
            busy_status: 'OPAQUE',
            reminder_minutes: 0,
            added: [],
            removed: [],
        })
    })

    it('shows Free for its word, and Busy for each other text', () => {
        expect(valuesOf({ ...row, busy_status: 'TRANSPARENT' }).busy_status).toBe('TRANSPARENT')
        expect(valuesOf({ ...row, busy_status: 'X-OTHER' }).busy_status).toBe('OPAQUE')
    })
})

describe('columnsOf', () => {
    const all = valuesOf(row)

    it('writes only what changed', () => {
        expect(columnsOf({ title: 'Other' }, { ...all, title: 'Other' })).toEqual({
            title: 'Other',
        })
        expect(columnsOf({}, all)).toEqual({})
    })

    // The stored end has seconds: a change of the start must not drop them
    it('writes only the side of the time that changed', () => {
        const next = { ...all, startTime: '22:00' }
        expect(columnsOf({ startTime: '22:00' }, next)).toEqual({
            start: new Date(2027, 0, 13, 22, 0).getTime(),
        })
    })

    it('stores midnight UTC and the day after the last day for all-day', () => {
        expect(columnsOf({ all_day: true }, { ...all, all_day: true })).toEqual({
            all_day: true,
            start: Date.UTC(2027, 0, 13),
            ends: Date.UTC(2027, 0, 14),
        })
        const stored = valuesOf(allDay)
        expect(columnsOf({ endDate: '2027-01-20' }, { ...stored, endDate: '2027-01-20' })).toEqual({
            ends: Date.UTC(2027, 0, 21),
        })
    })

    it('keeps the times over a change to all-day and back', () => {
        const back = { ...all, all_day: false }
        expect(columnsOf({ all_day: false }, back)).toMatchObject({
            start: new Date(2027, 0, 13, 23, 30).getTime(),
        })
    })

    // 4 April 2027 in Auckland: 02:00 to 03:00 comes two times, first with UTC+13
    it('stores the later instant of an end that the clocks repeat', () => {
        const night = { ...all, startDate: '2027-04-04', endDate: '2027-04-04' }
        const values = { ...night, startTime: '02:30', endTime: '02:10' }
        const changes = { startDate: '2027-04-04', startTime: '02:30', endTime: '02:10' }
        expect(columnsOf(changes, values)).toEqual({
            start: Date.UTC(2027, 3, 3, 13, 30),
            ends: Date.UTC(2027, 3, 3, 14, 10),
        })
    })

    // The stored 02:10 to 02:20 are the first of the two. With the start at 02:30, only the second 02:20 is after it
    it('writes the other side when its instant changes with the side that the user changed', () => {
        const stored = valuesOf({
            ...row,
            start: Date.UTC(2027, 3, 3, 13, 10),
            ends: Date.UTC(2027, 3, 3, 13, 20),
        })
        const values = { ...stored, startTime: '02:30' }
        expect(columnsOf({ startTime: '02:30' }, values)).toEqual({
            start: Date.UTC(2027, 3, 3, 13, 30),
            ends: Date.UTC(2027, 3, 3, 14, 20),
        })
    })

    it('stores no repeat and an empty text as null', () => {
        expect(columnsOf({ recurrence: '', location: '', description: '' }, all)).toEqual({
            recurrence: null,
            location: null,
            description: null,
        })
    })

    it('leaves the guest lists out', () => {
        expect(columnsOf({ added: [], removed: ['g1'] }, all)).toEqual({})
    })
})

describe('newValues', () => {
    it('starts at the given time and lasts one hour', () => {
        const values = newValues({ calendar: 'c1', start: new Date(2027, 0, 13, 23, 30) })
        expect(values).toMatchObject({
            title: '',
            startDate: '2027-01-13',
            startTime: '23:30',
            endDate: '2027-01-14',
            endTime: '00:30',
            calendar: 'c1',
            reminder_minutes: 30,
        })
    })

    it('rounds now to the next half hour', () => {
        expect(nextHalfHour(new Date(2027, 0, 1, 9, 0, 12))).toEqual(new Date(2027, 0, 1, 9, 30))
        expect(nextHalfHour(new Date(2027, 0, 1, 9, 45))).toEqual(new Date(2027, 0, 1, 10, 0))
    })
})

describe('zoneName', () => {
    it('names the place of a zone', () => {
        expect(zoneName('America/New_York')).toBe('New York')
        expect(zoneName('America/Argentina/Buenos_Aires')).toBe('Buenos Aires')
        expect(zoneName('UTC')).toBe('UTC')
    })
})
