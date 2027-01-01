import { eventPath, titleOf } from './links.ts'
import { expand, type SeriesEvent, walk } from './recurrence.ts'
import { parseRule } from './rrule.ts'
import type { ZoneClock } from './zone-clock.ts'

const MINUTE = 60_000
// A series has no reminder when its next instance is further away than this. It also ends the walk of a rule that names
// no day at all
const HORIZON = 10 * 366 * 86_400_000
// A rule with `COUNT` is walked from its start, which a person chooses. An older series has no reminder, so that the walk
// stays short: server code runs it inside the limit of a hook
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

/** The first reminder at or after `after`. Null when there is none. */
export function nextReminder(
    event: ReminderEvent,
    after: number,
    clock: ZoneClock,
    calendarZone?: string | null
): Reminder | null {
    const lead = leadOf(event.reminder_minutes)
    if (lead === 0) return null
    const from = after + lead
    const reminderOf = (occurrence: number) => ({ at: occurrence - lead, occurrence })
    if (!event.recurrence) return event.start >= from ? reminderOf(event.start) : null
    const isCounted = parseRule(event.recurrence)?.count != null
    if (isCounted && from - event.start > MOST_COUNTED_AGE) return null
    // With no length, the walk gives only instances that start at or after `from`, and it stops at the first one
    const range = { start: from, ends: Math.max(from, event.start) + HORIZON }
    const { occurrences } = walk({ ...event, ends: event.start }, range, clock, calendarZone, 1)
    const [first] = occurrences
    return first ? reminderOf(first.start) : null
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
                identifier: `calendar-reminder-${event.id}-${start}`,
                title: titleOf(event.title),
                body: reminderBody(lead / MINUTE),
                path: eventPath(event.id, start),
                triggerAt: new Date(start - lead),
            }))
    })
}
