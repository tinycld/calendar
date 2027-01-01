// The values of the event form, and the columns that they give. The form has the days and times of the device. An
// all-day event is stored at midnight UTC, with the day after its last day.
import { toDateString } from '@tinycld/core/shared/lib/dates'
import { allDayRange, lastDayOf } from '../shared/all-day'
import { busyStatusOf } from '../shared/busy-status'
import type { EventFormValues } from './event-schema'
import { timedRange } from './timed-range'

const HOUR = 3_600_000
const HALF_HOUR = HOUR / 2

const timeText = (date: Date) =>
    `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`

export interface StoredEvent {
    title?: string | null
    description?: string | null
    location?: string | null
    start: number
    ends: number
    all_day: boolean
    recurrence?: string | null
    calendar: string
    busy_status?: string | null
    visibility: EventFormValues['visibility']
    reminder_minutes?: number | null
}

function timeValues(event: Pick<StoredEvent, 'start' | 'ends' | 'all_day'>) {
    if (event.all_day) {
        // The times are for a change to a timed event
        return {
            startDate: new Date(event.start).toISOString().slice(0, 10),
            startTime: '09:00',
            endDate: lastDayOf(event.ends),
            endTime: '10:00',
        }
    }
    const start = new Date(event.start)
    const end = new Date(event.ends)
    return {
        startDate: toDateString(start),
        startTime: timeText(start),
        endDate: toDateString(end),
        endTime: timeText(end),
    }
}

export function valuesOf(event: StoredEvent): EventFormValues {
    return {
        title: event.title ?? '',
        description: event.description ?? '',
        location: event.location ?? '',
        ...timeValues(event),
        all_day: event.all_day,
        recurrence: event.recurrence ?? '',
        calendar: event.calendar,
        busy_status: busyStatusOf(event.busy_status),
        visibility: event.visibility,
        reminder_minutes: event.reminder_minutes ?? 0,
        added: [],
        removed: [],
        storedStart: event.all_day ? null : event.start,
        storedEnds: event.all_day ? null : event.ends,
    }
}

export function newValues({
    calendar,
    start,
    title = '',
}: {
    calendar: string
    start: Date
    title?: string
}): EventFormValues {
    const from = start.getTime()
    const values = valuesOf({
        start: from,
        ends: from + HOUR,
        all_day: false,
        calendar,
        visibility: 'default',
        reminder_minutes: 30,
    })
    return { ...values, title }
}

export const nextHalfHour = (now: Date) =>
    new Date(Math.ceil(now.getTime() / HALF_HOUR) * HALF_HOUR)

/** `start` and `ends` as the form says them. */
export function storedTimes(values: EventFormValues): { start: number; ends: number } {
    if (values.all_day) return allDayRange(values.startDate, values.endDate)
    return timedRange(values)
}

// Only a side that the user changed is written: the form has no seconds, and the stored time can have them
function timeColumns(changes: Partial<EventFormValues>, values: EventFormValues) {
    const isNew = changes.all_day !== undefined
    const startChanged = isNew || changes.startDate !== undefined || changes.startTime !== undefined
    const endChanged = isNew || changes.endDate !== undefined || changes.endTime !== undefined
    if (!startChanged && !endChanged) return {}
    // The instants that the schema checked. One can move with the other side: at a change of the clocks, the later
    // instant of an unchanged end is then the one after the new start
    const { start, ends } = storedTimes(values)
    // No stored instant for an all-day event: its days say which side changed
    const isMoved = (now: number, stored: number | null) => stored !== null && now !== stored
    return {
        ...(isNew && { all_day: values.all_day }),
        ...((startChanged || isMoved(start, values.storedStart)) && { start }),
        ...((endChanged || isMoved(ends, values.storedEnds)) && { ends }),
    }
}

/** The columns of an update: what `changes` of the form says, and no more. */
export function columnsOf(changes: Partial<EventFormValues>, values: EventFormValues) {
    const { title, calendar, busy_status, visibility, reminder_minutes } = changes
    const { location, description, recurrence } = changes
    const columns = {
        title,
        calendar,
        busy_status,
        visibility,
        reminder_minutes,
        // A text that the user emptied is no value of the column
        location: location === '' ? null : location,
        description: description === '' ? null : description,
        recurrence: recurrence === '' ? null : recurrence,
        ...timeColumns(changes, values),
    }
    return Object.fromEntries(
        Object.entries(columns).filter(([, value]) => value !== undefined)
    ) as Partial<typeof columns>
}

/** The place of an IANA zone: `New York` of `America/New_York`. */
export const zoneName = (zone: string) => (zone.split('/').at(-1) ?? zone).replaceAll('_', ' ')
