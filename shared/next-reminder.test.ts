import { describe, expect, test } from 'vitest'
import {
    MOST_ROW_WORK,
    NOT_COMPUTED,
    nextReminder,
    nextReminderWithin,
    type ReminderEvent,
    remindersBetween,
} from './next-reminder.ts'
import { utcClock } from './zone-clock.ts'

const MINUTE = 60_000
const DAY = 86_400_000
const START = Date.UTC(2027, 2, 1, 9)

const event = (values: Partial<ReminderEvent> = {}): ReminderEvent => ({
    start: START,
    ends: START + 60 * MINUTE,
    all_day: false,
    recurrence: null,
    reminder_minutes: 10,
    ...values,
})

const next = (values: Partial<ReminderEvent>, after: number) =>
    nextReminder(event(values), after, utcClock)

describe('the next reminder', () => {
    test('a single event: its start minus the minutes', () => {
        expect(next({}, START - DAY)).toEqual({ at: START - 10 * MINUTE, occurrence: START })
    })

    test('a reminder whose time passed has no next one, also before the start', () => {
        expect(next({}, START - 5 * MINUTE)).toBeNull()
        expect(next({}, START + DAY)).toBeNull()
    })

    test('0 minutes, no value and a value below 0 mean no reminder', () => {
        for (const reminder_minutes of [0, null, -5]) {
            expect(next({ reminder_minutes }, START - DAY)).toBeNull()
        }
    })

    test('a daily series gives the first instance whose reminder is not past', () => {
        const recurrence = 'FREQ=DAILY'
        expect(next({ recurrence }, START - DAY)?.occurrence).toBe(START)
        expect(next({ recurrence }, START - 10 * MINUTE)?.occurrence).toBe(START)
        expect(next({ recurrence }, START - 10 * MINUTE + 1)?.occurrence).toBe(START + DAY)
        // A long event: the instances that started before are not the next ones
        const long = { recurrence, ends: START + 5000 * DAY }
        expect(next(long, START + 2000 * DAY)?.occurrence).toBe(START + 2001 * DAY)
    })

    test('the last instance has no next one', () => {
        for (const recurrence of ['FREQ=DAILY;COUNT=2', 'FREQ=DAILY;UNTIL=20270302T090000Z']) {
            expect(next({ recurrence }, START)?.occurrence).toBe(START + DAY)
            expect(next({ recurrence }, START + DAY)).toBeNull()
        }
    })

    test('a series that starts far in the future has its first instance', () => {
        const start = Date.UTC(2080, 0, 1)
        const found = next({ start, ends: start, recurrence: 'FREQ=YEARLY' }, START)
        expect(found?.occurrence).toBe(start)
    })

    // A rule with `COUNT` is walked from its start, and a person chooses the start: -8e15 is 250,000 years ago
    test('a series with COUNT that started more than 50 years ago has no reminder', () => {
        const recurrence = 'FREQ=YEARLY;COUNT=999999;BYDAY=MO'
        const yearsAgo = (years: number) => ({ start: START - years * 365 * DAY, ends: START })
        expect(next({ recurrence, ...yearsAgo(49) }, START)).not.toBeNull()
        expect(next({ recurrence, ...yearsAgo(51) }, START)).toBeNull()
        expect(next({ recurrence, start: -8e15, ends: -8e15 }, START)).toBeNull()
        // With no COUNT, the walk starts near the time that is asked
        expect(next({ recurrence: 'FREQ=YEARLY', ...yearsAgo(300) }, START)).not.toBeNull()
    })

    test('a day that no month has gives no reminder', () => {
        const recurrence = 'FREQ=DAILY;BYMONTH=2;BYMONTHDAY=30'
        expect(next({ recurrence }, START)).toBeNull()
    })
})

describe('the next reminder with a bound of work', () => {
    const within = (values: Partial<ReminderEvent>, after: number, left: number) =>
        nextReminderWithin(event(values), after, utcClock, { left })

    test('a rule that must walk above the bound is not computed', () => {
        const recurrence = 'FREQ=MONTHLY;BYDAY=MO;COUNT=9999'
        const later = START + 3000 * DAY
        expect(within({ recurrence }, later, 100)).toBe(NOT_COMPUTED)
        expect(within({ recurrence }, later, 1_000_000)).toEqual(
            nextReminder(event({ recurrence }), later, utcClock)
        )
    })

    test('the events of one write share the bound', () => {
        const work = { left: 400 }
        const found = () =>
            nextReminderWithin(
                event({ recurrence: 'FREQ=MONTHLY;BYDAY=MO' }),
                START + DAY,
                utcClock,
                work
            )
        expect(found()).not.toBe(NOT_COMPUTED)
        for (let i = 0; i < 20; i++) found()
        expect(found()).toBe(NOT_COMPUTED)
        // A single event needs no work
        expect(nextReminderWithin(event(), START - DAY, utcClock, work)).not.toBe(NOT_COMPUTED)
    })

    test('the first instance needs no walk', () => {
        const recurrence = 'FREQ=MONTHLY;BYDAY=MO'
        expect(within({ recurrence }, START - DAY, 0)).toMatchObject({ occurrence: START })
    })

    test('a simple series of many years needs little work', () => {
        const recurrence = 'FREQ=DAILY;COUNT=99999'
        expect(within({ recurrence }, START + 17_000 * DAY - DAY / 2, 20)).toMatchObject({
            occurrence: START + 17_000 * DAY,
        })
    })
})

// The bound of one row of the job must not take the reminder of a rule that a calendar app makes
describe('the bound of one row', () => {
    test.each([
        'FREQ=DAILY',
        'FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR',
        'FREQ=WEEKLY',
        'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
        'FREQ=MONTHLY',
        'FREQ=MONTHLY;BYDAY=2TU',
        'FREQ=MONTHLY;BYDAY=-1FR',
        'FREQ=MONTHLY;BYDAY=1SA,3SA',
        'FREQ=MONTHLY;BYMONTHDAY=-1',
        'FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1',
        'FREQ=MONTHLY;BYDAY=SU,MO,TU,WE,TH,FR,SA;BYSETPOS=-1',
        'FREQ=YEARLY',
        'FREQ=YEARLY;BYMONTH=11;BYDAY=4TH',
        'FREQ=YEARLY;BYDAY=20MO',
    ])('%s with COUNT, 50 years old, is computed', rule => {
        const start = START - 50 * 365 * DAY
        const series = event({ start, ends: start, recurrence: `${rule};COUNT=999999` })
        const found = nextReminderWithin(series, START, utcClock, { left: MOST_ROW_WORK })
        expect(found).toMatchObject({ occurrence: expect.any(Number) })
    })
})

describe('the reminders of an open page', () => {
    const row = { id: 'e1', title: 'Plan', calendarZone: null, ...event() }

    test('each instance whose reminder is in the window, with its text and link', () => {
        const rows = [{ ...row, recurrence: 'FREQ=DAILY' }]
        const found = remindersBetween(rows, START - DAY, START + DAY, utcClock)
        expect(found).toEqual([
            {
                identifier: `calendar-reminder-e1-${START}-10`,
                title: 'Plan',
                body: 'Starts in 10 minutes',
                path: `/a/calendar?view=day&event=e1&at=${START}`,
                triggerAt: new Date(START - 10 * MINUTE),
            },
            expect.objectContaining({ identifier: `calendar-reminder-e1-${START + DAY}-10` }),
        ])
    })

    test('no reminder outside the window or with no minutes, and an event with no title has a name', () => {
        expect(remindersBetween([row], START, START + DAY, utcClock)).toEqual([])
        const none = [{ ...row, reminder_minutes: 0 }]
        expect(remindersBetween(none, START - DAY, START, utcClock)).toEqual([])
        const untitled = [{ ...row, title: '  ' }]
        expect(remindersBetween(untitled, START - DAY, START, utcClock)[0]?.title).toBe(
            'Untitled event'
        )
    })
})
