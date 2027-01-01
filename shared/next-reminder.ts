import { eventPath, titleOf } from './links.ts'
import { expand, type SeriesEvent, type Work, walk } from './recurrence.ts'
import { parseRule } from './rrule.ts'
import type { ZoneClock } from './zone-clock.ts'

const MINUTE = 60_000
// A series has no reminder when its next instance is further away than this. It also ends the walk of a rule that names
// no day at all
const HORIZON = 10 * 366 * 86_400_000
// A rule with `COUNT` that cannot be counted by arithmetic is walked from its start, which a person chooses. An older
// series with `COUNT` has no reminder, so that the walk has an end
const MOST_COUNTED_AGE = 50 * 366 * 86_400_000

export interface ReminderEvent extends SeriesEvent {
    /** 0 or no value: no reminder. */
    reminder_minutes: number | null
}

export interface Reminder {
    /** When to tell the people. */
    at: number
    /** The start of the instance. */
    occurrence: number
}

export const leadOf = (minutes: number | null) => (minutes && minutes > 0 ? minutes * MINUTE : 0)

export const reminderBody = (minutes: number) => `Starts in ${minutes} minutes`

/**
 * The most work (`Work`) of the walk of one row in the reminder job. A walk with no bound can pass the 1 s of one turn of
 * a job, which ends the job. Only a hand-made rule needs more: a rule of a calendar app that is 50 years old needs at most
 * 130,000. A series above this gets no reminder.
 */
export const MOST_ROW_WORK = 200_000

/** The bound of work was too small to say what the next reminder is. */
export const NOT_COMPUTED = 'not_computed'

/** The first reminder at or after `after`. Null when there is none. */
export function nextReminder(
    event: ReminderEvent,
    after: number,
    clock: ZoneClock,
    calendarZone?: string | null
): Reminder | null {
    const unbounded = { left: Number.POSITIVE_INFINITY }
    const found = nextReminderWithin(event, after, clock, unbounded, calendarZone)
    return found === NOT_COMPUTED ? null : found
}

/** As `nextReminder`, with at most the work that is left in `work`. */
export function nextReminderWithin(
    event: ReminderEvent,
    after: number,
    clock: ZoneClock,
    work: Work,
    calendarZone?: string | null
): Reminder | null | typeof NOT_COMPUTED {
    const lead = leadOf(event.reminder_minutes)
    if (lead === 0) return null
    const from = after + lead
    const reminderOf = (occurrence: number) => ({ at: occurrence - lead, occurrence })
    if (!event.recurrence) return event.start >= from ? reminderOf(event.start) : null
    const isCounted = parseRule(event.recurrence)?.count != null
    if (isCounted && from - event.start > MOST_COUNTED_AGE) return null
    // With no length, the walk gives only instances that start at or after `from`, and it stops at the first one
    const range = { start: from, ends: Math.max(from, event.start) + HORIZON }
    const series = { ...event, ends: event.start }
    const { occurrences, isCut } = walk(series, range, clock, calendarZone, 1, work)
    // An instance that the walk found is the first one, also when the work ended after it
    const [first] = occurrences
    if (first) return reminderOf(first.start)
    return isCut ? NOT_COMPUTED : null
}

export interface PageEvent extends ReminderEvent {
    id: string
    title: string | null
    calendarZone: string | null
}

export interface PlannedReminder {
    identifier: string
    title: string
    body: string
    path: string
    triggerAt: Date
}

/** The reminders of these events that are due after `from` and up to `to`, for a page that is open. */
export function remindersBetween(
    events: readonly PageEvent[],
    from: number,
    to: number,
    clock: ZoneClock
): PlannedReminder[] {
    return events.flatMap(event => {
        const lead = leadOf(event.reminder_minutes)
        if (lead === 0) return []
        const range = { start: from + lead, ends: to + lead + 1 }
        return expand(event, range, clock, event.calendarZone)
            .filter(({ start }) => start - lead > from && start - lead <= to)
            .map(({ start }) => ({
                // With the minutes: a browser shows nothing new for an identifier that is still on the screen
                identifier: `calendar-reminder-${event.id}-${start}-${lead / MINUTE}`,
                title: titleOf(event.title),
                body: reminderBody(lead / MINUTE),
                path: eventPath(event.id, start),
                triggerAt: new Date(start - lead),
            }))
    })
}
