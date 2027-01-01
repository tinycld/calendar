import {
    addDays,
    addMonths,
    fromDateString,
    getMonthGrid,
    isSameDay,
    startOfDay,
    startOfWeek,
} from '@tinycld/core/shared/lib/dates'

export type ViewMode = 'day' | 'week' | 'month' | 'schedule'

export const SCHEDULE_DAYS = 30

const MONTHS = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
]
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export function viewModeOf(text: string | undefined): ViewMode {
    if (text === 'day' || text === 'month' || text === 'schedule') return text
    return 'week'
}

const DAY = 86_400_000

/**
 * The day that the views show: of `date`, else of the instant `at` of a link, else today. An all-day event is at
 * midnight UTC of its day, so its day is the UTC date of `at` and not the day of the device.
 *
 * `isAllDay` is undefined while the event of the link is not there. Then only an instant at midnight UTC has two days
 * that it can be: null while the event loads (`isLoading`), and today when it does not come.
 */
export function focusDateOf(
    date: string | undefined,
    at: string | undefined,
    isAllDay: boolean
): Date
export function focusDateOf(
    date: string | undefined,
    at: string | undefined,
    isAllDay: boolean | undefined,
    isLoading: boolean
): Date | null
export function focusDateOf(
    date: string | undefined,
    at: string | undefined,
    isAllDay: boolean | undefined,
    isLoading = false
): Date | null {
    const named = date ? fromDateString(date) : null
    if (named) return named
    const instant = new Date(Number(at || Number.NaN))
    if (Number.isNaN(instant.getTime())) return startOfDay(new Date())
    if (isAllDay) return fromDateString(instant.toISOString().slice(0, 10)) ?? startOfDay(instant)
    // An all-day `at` is always at midnight UTC, so each other instant is a time of the device
    const isEitherDay = isAllDay === undefined && instant.getTime() % DAY === 0
    if (!isEitherDay) return startOfDay(instant)
    return isLoading ? null : startOfDay(new Date())
}

/** The last instant that an event covers: one that ends at midnight does not reach the next day. */
export const lastInstantOf = ({ start, end }: { start: Date; end: Date }) =>
    new Date(Math.max(start.getTime(), end.getTime() - 1))

export function endOfDay(date: Date): Date {
    const result = new Date(date)
    result.setHours(23, 59, 59, 999)
    return result
}

/** The days of the week view. A phone shows 3 days from the day itself. */
export function columnDaysOf(view: ViewMode, focus: Date, isPhone: boolean): Date[] {
    if (view === 'day') return [focus]
    const first = isPhone ? focus : startOfWeek(focus)
    return Array.from({ length: isPhone ? 3 : 7 }, (_, i) => addDays(first, i))
}

export interface DateRange {
    start: Date
    /** The last instant of the last day */
    end: Date
}

export function rangeOf(view: ViewMode, focus: Date, isPhone: boolean): DateRange {
    if (view === 'month') {
        const grid = getMonthGrid(focus)
        const first = grid[0]?.date ?? focus
        return { start: first, end: endOfDay(addDays(first, grid.length - 1)) }
    }
    if (view === 'schedule') {
        return { start: focus, end: endOfDay(addDays(focus, SCHEDULE_DAYS - 1)) }
    }
    const days = columnDaysOf(view, focus, isPhone)
    return { start: days[0] ?? focus, end: endOfDay(days.at(-1) ?? focus) }
}

/** The day that Next (1) and Previous (-1) go to. */
export function stepOf(view: ViewMode, focus: Date, isPhone: boolean, direction: 1 | -1): Date {
    if (view === 'month') return addMonths(focus, direction)
    if (view === 'week') return addDays(focus, direction * (isPhone ? 3 : 7))
    return addDays(focus, direction)
}

export function dateLabelOf(date: Date, view: ViewMode): string {
    const month = MONTHS[date.getMonth()]
    if (view === 'day') return `${month} ${date.getDate()}, ${date.getFullYear()}`
    return `${month} ${date.getFullYear()}`
}

/** `Friday, January 1` */
export const longDayOf = (date: Date) =>
    `${DAYS[date.getDay()]}, ${MONTHS[date.getMonth()]} ${date.getDate()}`

export const shortDayName = (date: Date) => (DAYS[date.getDay()] ?? '').slice(0, 3).toUpperCase()

const clockHour = (hour: number) => hour % 12 || 12
const suffixOf = (hour: number) => (hour < 12 ? 'AM' : 'PM')
const minutesOf = (date: Date) => String(date.getMinutes()).padStart(2, '0')

/** `9 AM`, the label of a line of the time grid */
export const hourLabel = (hour: number) => `${clockHour(hour)} ${suffixOf(hour)}`

/** `9:00 AM` */
export const timeOf = (date: Date) =>
    `${clockHour(date.getHours())}:${minutesOf(date)} ${suffixOf(date.getHours())}`

/** The days and times of an event, with its last day when that is another one. */
export function whenOf(times: { start: Date; end: Date }, isAllDay: boolean): string {
    const { start, end } = times
    const first = longDayOf(start)
    const last = longDayOf(lastInstantOf(times))
    const isOneDay = isSameDay(start, lastInstantOf(times))
    if (isAllDay) return isOneDay ? first : `${first} – ${last}`
    if (isOneDay) return `${first}\n${timeOf(start)} – ${timeOf(end)}`
    return `${first}, ${timeOf(start)} –\n${last}, ${timeOf(end)}`
}

/** `9 AM` or `9:30 AM`, the time in a block of the time grid */
export function blockTimeOf(date: Date): string {
    const minutes = date.getMinutes() > 0 ? `:${minutesOf(date)}` : ''
    return `${clockHour(date.getHours())}${minutes} ${suffixOf(date.getHours())}`
}

/** `9` or `9:30`, the time in a cell of the month */
export function shortTimeOf(date: Date): string {
    const minutes = date.getMinutes() > 0 ? `:${minutesOf(date)}` : ''
    return `${clockHour(date.getHours())}${minutes}`
}
