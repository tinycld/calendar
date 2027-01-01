import { startOfDay } from '@tinycld/core/shared/lib/dates'
import { lastInstantOf } from './view-dates'

export interface LayoutEvent {
    id: string
    start: Date
    /** For an all-day event: a time in its last day */
    end: Date
    allDay: boolean
}

export interface TimedEventLayout {
    id: string
    top: number
    height: number
    left: number
    width: number
}

export interface AllDayEventLayout {
    id: string
    row: number
    startCol: number
    span: number
}

export interface MonthEventLayout extends AllDayEventLayout {
    isStart: boolean
    isAllDay: boolean
}

export interface MonthCellLayout {
    layouts: MonthEventLayout[]
    overflowCount: number
}

const DAY = 24 * 60 * 60 * 1000
// The length that an event with no length takes in the time grid, so that it can be seen and pressed
const LEAST_MINUTES = 20

function eventsOverlap(a: LayoutEvent, b: LayoutEvent): boolean {
    return a.start < b.end && a.end > b.start
}

/** Events that overlap in time, directly or through others */
function clustersOf(sorted: LayoutEvent[]): LayoutEvent[][] {
    const clusters: LayoutEvent[][] = []
    let clusterEnd = 0
    for (const event of sorted) {
        const current = clusters.at(-1)
        if (current && event.start.getTime() < clusterEnd) current.push(event)
        else clusters.push([event])
        clusterEnd = Math.max(clusterEnd, event.end.getTime())
    }
    return clusters
}

/** Each event in the first column that is free at its start */
function columnsOf(cluster: LayoutEvent[]): LayoutEvent[][] {
    const columns: LayoutEvent[][] = []
    for (const event of cluster) {
        const free = columns.find(column => {
            const last = column.at(-1)
            return last !== undefined && last.end <= event.start
        })
        if (free) free.push(event)
        else columns.push([event])
    }
    return columns
}

const minuteOfDay = (date: Date) => date.getHours() * 60 + date.getMinutes()
const lengthOf = (event: LayoutEvent) => event.end.getTime() - event.start.getTime()

const withLeastLength = (event: LayoutEvent): LayoutEvent =>
    lengthOf(event) > 0
        ? event
        : { ...event, end: new Date(event.start.getTime() + LEAST_MINUTES * 60_000) }

export function layoutTimedEvents(
    events: LayoutEvent[],
    startHour: number,
    hourHeight: number
): TimedEventLayout[] {
    const sorted = events
        .filter(e => !e.allDay)
        .map(withLeastLength)
        .sort((a, b) => a.start.getTime() - b.start.getTime() || lengthOf(b) - lengthOf(a))

    return clustersOf(sorted).flatMap(cluster => {
        const columns = columnsOf(cluster)
        const total = columns.length
        return columns.flatMap((column, col) =>
            column.map(event => {
                const blocked = columns.findIndex(
                    (other, i) => i > col && other.some(o => eventsOverlap(event, o))
                )
                const span = (blocked === -1 ? total : blocked) - col
                const top = (minuteOfDay(event.start) - startHour * 60) / 60
                // The least length can go past midnight: the grid has its own least height
                const height = Math.max(0, minuteOfDay(event.end) - minuteOfDay(event.start)) / 60
                return {
                    id: event.id,
                    top: top * hourHeight,
                    height: height * hourHeight,
                    left: (col / total) * 100,
                    width: (span / total) * 100,
                }
            })
        )
    })
}

// A round: a day with a change of the clocks has 23 or 25 hours
const daysBetween = (from: Date, to: Date) =>
    Math.round((startOfDay(to).getTime() - startOfDay(from).getTime()) / DAY)

/** The columns that an event covers in a row of `dayCount` days, or null when it is not in the row. */
function columnSpanOf(event: LayoutEvent, rowStart: Date, dayCount: number) {
    const first = daysBetween(rowStart, event.start)
    const last = daysBetween(rowStart, lastInstantOf(event))
    if (last < 0 || first >= dayCount) return null
    const startCol = Math.max(0, first)
    return { startCol, span: Math.max(1, Math.min(dayCount - 1, last) - startCol + 1) }
}

/** The first row where the columns are free. Marks them. */
function takeRow(rows: boolean[][], startCol: number, span: number): number {
    const columns = Array.from({ length: span }, (_, i) => startCol + i)
    let row = rows.findIndex(taken => columns.every(col => !taken[col]))
    if (row === -1) row = rows.push([]) - 1
    const taken = rows[row]
    if (taken) for (const col of columns) taken[col] = true
    return row
}

const longestFirst = (a: LayoutEvent, b: LayoutEvent) =>
    lengthOf(b) - lengthOf(a) || a.start.getTime() - b.start.getTime()

export function layoutAllDayEvents(
    events: LayoutEvent[],
    weekStart: Date,
    dayCount: number
): AllDayEventLayout[] {
    const rows: boolean[][] = []
    return events
        .filter(e => e.allDay)
        .sort(longestFirst)
        .flatMap(event => {
            const columns = columnSpanOf(event, weekStart, dayCount)
            if (!columns) return []
            const row = takeRow(rows, columns.startCol, columns.span)
            return [{ id: event.id, row, ...columns }]
        })
}

export function layoutMonthEvents(
    events: LayoutEvent[],
    weekRowStart: Date,
    maxVisible: number
): Map<number, MonthCellLayout> {
    const isBar = (event: LayoutEvent) =>
        event.allDay || daysBetween(event.start, lastInstantOf(event)) !== 0
    const rows: boolean[][] = []
    const place = (event: LayoutEvent, isAllDay: boolean): MonthEventLayout[] => {
        const columns = columnSpanOf(event, weekRowStart, 7)
        if (!columns) return []
        const row = takeRow(rows, columns.startCol, columns.span)
        const isStart = daysBetween(weekRowStart, event.start) >= 0
        return [{ id: event.id, row, ...columns, isStart, isAllDay }]
    }
    // The bars first, so that each keeps one row over its days
    const bars = events.filter(isBar).sort(longestFirst)
    const single = events
        .filter(e => !isBar(e))
        .sort((a, b) => a.start.getTime() - b.start.getTime())
    const layouts = [
        ...bars.flatMap(event => place(event, true)),
        ...single.flatMap(event => place(event, false)),
    ]

    return new Map(
        Array.from({ length: 7 }, (_, col) => {
            const inCell = layouts
                .filter(l => col >= l.startCol && col < l.startCol + l.span)
                .sort((a, b) => a.row - b.row)
            const cell = {
                layouts: inCell.filter(l => l.row < maxVisible),
                // Not the length less `maxVisible`: a row above the event can be empty on this day
                overflowCount: inCell.filter(l => l.row >= maxVisible).length,
            }
            return [col, cell]
        })
    )
}
