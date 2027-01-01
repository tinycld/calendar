import { describe, expect, it } from 'vitest'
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
    busy_status: 'busy' as const,
    visibility: 'default' as const,
    reminder_minutes: 30,
    added: [],
    removed: [],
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
