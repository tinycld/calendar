import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { eventSchema } from './event-schema'

const valid = {
    title: 'Standup',
    description: '',
    location: '',
    startDate: '2027-01-13',
    startTime: '09:00',
    endDate: '2027-01-13',
    endTime: '09:30',
    all_day: false,
    recurrence: '',
    calendar: 'cal1',
    busy_status: 'OPAQUE' as const,
    visibility: 'default' as const,
    reminder_minutes: 30,
    added: [],
    removed: [],
    storedStart: null,
    storedEnds: null,
}

function issuePaths(input: unknown) {
    const result = eventSchema.safeParse(input)
    return result.success ? [] : result.error.issues.map(issue => issue.path.join('.'))
}

describe('eventSchema', () => {
    it('accepts a valid event and trims the title', () => {
        expect(eventSchema.parse({ ...valid, title: '  Standup  ' }).title).toBe('Standup')
    })

    it('rejects a title of spaces and no calendar', () => {
        expect(issuePaths({ ...valid, title: '   ' })).toEqual(['title'])
        expect(issuePaths({ ...valid, calendar: '' })).toEqual(['calendar'])
    })

    it('rejects dates and times that do not exist', () => {
        expect(issuePaths({ ...valid, startDate: '2027-02-30' })).toEqual(['startDate'])
        expect(issuePaths({ ...valid, endDate: '2027-13-01' })).toEqual(['endDate'])
        expect(issuePaths({ ...valid, startTime: '24:00' })).toEqual(['startTime'])
        expect(issuePaths({ ...valid, endTime: '09:60' })).toEqual(['endTime'])
    })

    it('rejects a timed event that ends before it starts, and takes one of no length', () => {
        expect(issuePaths({ ...valid, endTime: '08:59' })).toEqual(['endTime'])
        expect(issuePaths({ ...valid, endDate: '2027-01-12', endTime: '23:00' })).toEqual([
            'endTime',
        ])
        expect(issuePaths({ ...valid, endTime: '09:00' })).toEqual([])
    })

    // 7 November 2027 in New York: 01:00 to 02:00 comes two times
    describe('at a change of the clocks', () => {
        const night = { ...valid, startDate: '2027-11-07', endDate: '2027-11-07' }
        beforeAll(() => vi.stubEnv('TZ', 'America/New_York'))
        afterAll(() => vi.unstubAllEnvs())

        it('compares the instants, not the texts', () => {
            expect(issuePaths({ ...night, startTime: '01:30', endTime: '01:10' })).toEqual([])
            expect(issuePaths({ ...night, startTime: '01:30', endTime: '00:50' })).toEqual([
                'endTime',
            ])
            expect(issuePaths({ ...night, startTime: '02:30', endTime: '02:10' })).toEqual([
                'endTime',
            ])
        })

        it('takes the stored instant of a text that did not change', () => {
            // The stored start is the second 01:10, so 01:45 after it is the second one too
            const stored = { ...night, storedStart: Date.UTC(2027, 10, 7, 6, 10) }
            expect(issuePaths({ ...stored, startTime: '01:10', endTime: '01:45' })).toEqual([])
        })
    })

    it('compares only the days of an all-day event, and needs no times', () => {
        const allDay = { ...valid, all_day: true, startTime: '', endTime: 'x' }
        expect(issuePaths(allDay)).toEqual([])
        expect(issuePaths({ ...allDay, endDate: '2027-01-12' })).toEqual(['endDate'])
    })

    it('reports a backwards range also with an empty title', () => {
        expect(issuePaths({ ...valid, title: '', endTime: '08:00' })).toEqual(['title', 'endTime'])
    })

    it('refuses a reminder that is no whole number from 0', () => {
        expect(issuePaths({ ...valid, reminder_minutes: -1 })).toEqual(['reminder_minutes'])
        expect(issuePaths({ ...valid, reminder_minutes: 1.5 })).toEqual(['reminder_minutes'])
    })
})
