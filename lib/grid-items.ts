// What a view draws: one item for each instance of an event, and one for each item of another source
import type { EventSourceItem } from '@tinycld/core/client/lib/event-sources/types'
import { addDays, fromDateString, toDateString } from '@tinycld/core/shared/lib/dates'
import { lastDayOf } from '../shared/all-day'
import { expand, occurrenceId, type SeriesEvent } from '../shared/recurrence'
import type { ZoneClock } from '../shared/zone-clock'
import { canDrag } from './can-drag'
import { type DateRange, endOfDay } from './view-dates'

export interface GridItem {
    /** Its own for each instance: the key of a list and of a test id */
    key: string
    /** The row of the event. Not there for an item of another source */
    eventId?: string
    /** The page that a press opens, for an item of another source */
    href?: string
    title: string
    location: string
    start: Date
    /** For an all-day item: the last instant of its last day */
    end: Date
    allDay: boolean
    color: string
    /** The calendar of the event. Not there for an item of another source */
    calendar?: string
    /** True when a drag can change the event, for a user who can write its calendar */
    isMovable?: boolean
}

export interface EventRow extends Omit<SeriesEvent, 'recurrence'> {
    id: string
    calendar?: string
    is_busy_copy?: boolean
    title?: string | null
    location?: string | null
    recurrence?: string | null
}

export interface ItemContext {
    range: DateRange
    color: string
    calendarZone?: string | null
    clock: ZoneClock
}

const DAY = 86_400_000

const localDay = (day: string) => fromDateString(day) ?? new Date(Number.NaN)

/**
 * The local days of an all-day event. It is stored at midnight UTC: the dates of the row are the days, in each zone.
 */
export function allDayTimes(start: number, ends: number) {
    const first = localDay(new Date(start).toISOString().slice(0, 10))
    const last = localDay(lastDayOf(ends))
    return { start: first, end: endOfDay(last < first ? first : last) }
}

const touches = ({ start, end }: { start: Date; end: Date }, range: DateRange) =>
    start <= range.end && (end > range.start || start >= range.start)

export function itemsOfEvent(event: EventRow, context: ItemContext): GridItem[] {
    const { range, color, calendarZone, clock } = context
    const series = { ...event, recurrence: event.recurrence ?? null }
    // One day more at each side: the days of an all-day event are in UTC, and the range is of the device
    const wide = { start: range.start.getTime() - DAY, ends: range.end.getTime() + DAY }
    return expand(series, wide, clock, calendarZone).flatMap(instance => {
        const times = event.all_day
            ? allDayTimes(instance.start, instance.ends)
            : { start: new Date(instance.start), end: new Date(instance.ends) }
        if (!touches(times, range)) return []
        const key = event.recurrence ? occurrenceId(event.id, instance.date) : event.id
        const title = event.title ?? ''
        const location = event.location ?? ''
        const { calendar, all_day: allDay, recurrence, is_busy_copy = false } = event
        const isMovable = canDrag({ all_day: allDay, recurrence, is_busy_copy }, true)
        const item = { key, eventId: event.id, title, location, color, allDay, calendar, isMovable }
        return [{ ...item, ...times }]
    })
}

export function itemOfSource(
    source: { key: string; color?: string },
    item: EventSourceItem
): GridItem {
    const start = new Date(item.start)
    const end = new Date(item.end)
    return {
        key: `src:${source.key}:${item.id}`,
        href: item.href,
        title: item.title,
        location: '',
        start,
        end: item.allDay ? endOfDay(end) : end,
        allDay: item.allDay,
        color: source.color ?? '',
    }
}

/**
 * A viewer who made a private event, or who is invited to it, can get the event and its busy copy. The copy goes away
 * when the event is there.
 */
export function withoutReadCopies<T extends { id: string; busy_for?: string | null }>(
    events: T[]
): T[] {
    const ids = new Set(events.map(event => event.id))
    return events.filter(event => !event.busy_for || !ids.has(event.busy_for))
}

/** The part of a timed item that is in the day `day`. The time grid draws one day in a column. */
export function partOfDay(item: GridItem, day: Date): { start: Date; end: Date } | null {
    const dayEnd = endOfDay(day)
    const nextDay = addDays(day, 1)
    nextDay.setHours(0, 0, 0, 0)
    const first = new Date(day)
    first.setHours(0, 0, 0, 0)
    // An event that ends at midnight is not in the next day, but one with no length at midnight is
    const endsBefore = item.end <= first && item.start < first
    if (item.start >= nextDay || endsBefore) return null
    return {
        start: item.start < first ? first : item.start,
        end: item.end > dayEnd ? dayEnd : item.end,
    }
}

/** True for the day in whose column the item has its lower edge. An end at midnight belongs to the day before. */
export function endsInDay(item: { start: Date; end: Date }, day: Date) {
    const last = Math.max(item.start.getTime(), item.end.getTime() - 1)
    return toDateString(new Date(last)) === toDateString(day)
}

/** All-day items first, then by the start. */
export const byStart = (a: GridItem, b: GridItem) =>
    Number(b.allDay) - Number(a.allDay) || a.start.getTime() - b.start.getTime()
