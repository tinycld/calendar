import {
    addDays,
    addMonths,
    fromDateString,
    getMonthGrid,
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

/** The day that the views show: of `date`, else of the instant `at` of a link, else today. */
export function focusDateOf(date: string | undefined, at: string | undefined): Date {
    const named = date ? fromDateString(date) : null
    if (named) return named
    const instant = new Date(Number(at || Number.NaN))
    return startOfDay(Number.isNaN(instant.getTime()) ? new Date() : instant)
}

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
