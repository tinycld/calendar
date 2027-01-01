import { type ByDay, parseRule, type Rule, type Until } from './rrule.ts'
import { utcWall, type WallTime, wallAsUtc, type ZoneClock, zoneFor } from './zone-clock.ts'

const DAY = 86_400_000
const SEPARATOR = '____'

/** The most instances of one event in one range. A rule gives one a day or less, so no view of the app reaches it */
export const MAX_INSTANCES = 1000
// The most periods of one walk: a daily series with COUNT reaches 270 years
const MAX_PERIODS = 100_000

export interface SeriesEvent {
    start: number
    ends: number
    all_day: boolean
    recurrence: string | null
    timezone?: string | null
}

export interface TimeRange {
    start: number
    ends: number
}

export interface Occurrence {
    start: number
    ends: number
    /** The day of the start in the zone of the event, as `2027-03-01` */
    date: string
}

// A day is its number from 1970-01-01, so that the walk is plain arithmetic
const dayNumber = (year: number, month: number, day: number) => Date.UTC(year, month - 1, day) / DAY
const dayOfInstant = (ms: number) => Math.floor(ms / DAY)
const modulo = (value: number, by: number) => ((value % by) + by) % by
// 1970-01-01 is a Thursday
const weekdayOf = (day: number) => modulo(day + 4, 7)
const dateText = (day: number) => new Date(day * DAY).toISOString().slice(0, 10)
const daysFrom = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i)

interface Anchor {
    wall: WallTime
    day: number
    /** The time of day of the start on the wall */
    time: number
}

function anchorOf(wall: WallTime): Anchor {
    const day = dayNumber(wall.year, wall.month, wall.day)
    return { wall, day, time: wallAsUtc(wall) - day * DAY }
}

interface Span {
    from: number
    to: number
}

const monthSpan = (year: number, month: number): Span => ({
    from: dayNumber(year, month, 1),
    to: dayNumber(year, month + 1, 1),
})

function isMonthDay(day: number, byMonthDay: number[]) {
    if (byMonthDay.length === 0) return true
    const { year, month, day: ofMonth } = utcWall(day * DAY)
    const { from, to } = monthSpan(year, month)
    return byMonthDay.includes(ofMonth) || byMonthDay.includes(ofMonth - (to - from) - 1)
}

// `span` is the month or the year in which a position counts
function isWeekDay(day: number, byDay: ByDay[], span: Span) {
    if (byDay.length === 0) return true
    const fromStart = Math.floor((day - span.from) / 7) + 1
    const fromEnd = -Math.floor((span.to - 1 - day) / 7) - 1
    return byDay.some(
        wanted =>
            wanted.day === weekdayOf(day) &&
            (wanted.position === null ||
                wanted.position === fromStart ||
                wanted.position === fromEnd)
    )
}

const isInMonths = (day: number, byMonth: number[]) =>
    byMonth.length === 0 || byMonth.includes(utcWall(day * DAY).month)

/** The days of one month. With no `BYDAY` and no `BYMONTHDAY`: the day of the start, when the month has it. */
function monthDays(rule: Rule, span: Span, dayOfStart: number) {
    if (rule.byDay.length === 0 && rule.byMonthDay.length === 0) {
        const day = span.from + dayOfStart - 1
        return day < span.to ? [day] : []
    }
    return daysFrom(span.from, span.to).filter(
        day => isMonthDay(day, rule.byMonthDay) && isWeekDay(day, rule.byDay, span)
    )
}

interface Period {
    /** The first day of the period */
    from: number
    days: number[]
}

function dailyPeriod(rule: Rule, anchor: Anchor, k: number): Period {
    const from = anchor.day + k * rule.interval
    const isWanted =
        isInMonths(from, rule.byMonth) &&
        isMonthDay(from, rule.byMonthDay) &&
        isWeekDay(from, rule.byDay, { from, to: from + 1 })
    return { from, days: isWanted ? [from] : [] }
}

const weekOf = (day: number, weekStart: number) => day - modulo(weekdayOf(day) - weekStart, 7)

function weeklyPeriod(rule: Rule, anchor: Anchor, k: number): Period {
    const from = weekOf(anchor.day, rule.weekStart) + 7 * k * rule.interval
    const weekdays = rule.byDay.length
        ? rule.byDay.map(wanted => wanted.day)
        : [weekdayOf(anchor.day)]
    const days = weekdays
        .map(weekday => from + modulo(weekday - rule.weekStart, 7))
        .sort((a, b) => a - b)
    return { from, days: days.filter(day => isInMonths(day, rule.byMonth)) }
}

function monthlyPeriod(rule: Rule, anchor: Anchor, k: number): Period {
    const span = monthSpan(anchor.wall.year, anchor.wall.month + k * rule.interval)
    const days = isInMonths(span.from, rule.byMonth) ? monthDays(rule, span, anchor.wall.day) : []
    return { from: span.from, days }
}

// The months in which a yearly rule looks for its days. Null: a `BYDAY` with no month counts in the whole year
function yearlyMonths(rule: Rule, anchor: Anchor): number[] | null {
    if (rule.byMonth.length) return rule.byMonth
    if (rule.byMonthDay.length) return daysFrom(1, 13)
    return rule.byDay.length ? null : [anchor.wall.month]
}

function yearlyPeriod(rule: Rule, anchor: Anchor, k: number): Period {
    const year = anchor.wall.year + k * rule.interval
    const span = { from: dayNumber(year, 1, 1), to: dayNumber(year + 1, 1, 1) }
    const months = yearlyMonths(rule, anchor)
    if (months === null) {
        const days = daysFrom(span.from, span.to).filter(day => isWeekDay(day, rule.byDay, span))
        return { from: span.from, days }
    }
    const days = months.flatMap(month => monthDays(rule, monthSpan(year, month), anchor.wall.day))
    return { from: span.from, days: days.sort((a, b) => a - b) }
}

const PERIODS = {
    DAILY: dailyPeriod,
    WEEKLY: weeklyPeriod,
    MONTHLY: monthlyPeriod,
    YEARLY: yearlyPeriod,
}

// `BYSETPOS` takes days out of the whole set of a period, also of days before the start
function setPositions(days: number[], positions: number[]) {
    if (positions.length === 0) return days
    const picked = positions
        .map(position => days.at(position > 0 ? position - 1 : position))
        .filter(day => day !== undefined)
    return [...new Set(picked)].sort((a, b) => a - b)
}

/** The number of the period that has the day, or of the one before it. A walk with no `COUNT` starts there. */
function periodOfDay(rule: Rule, anchor: Anchor, day: number) {
    const { year, month } = utcWall(day * DAY)
    const months = (year - anchor.wall.year) * 12 + month - anchor.wall.month
    const periods = {
        DAILY: day - anchor.day,
        WEEKLY: (day - weekOf(anchor.day, rule.weekStart)) / 7,
        MONTHLY: months,
        YEARLY: year - anchor.wall.year,
    }
    return Math.max(0, Math.floor(periods[rule.freq] / rule.interval))
}

/** The work that walks may still do, about one unit for each day that they look at. The walks of one write share it. */
export interface Work {
    left: number
}

// A large `BYDAY` or `BYSETPOS` of a hostile rule makes each period cost more
function periodCost(rule: Rule, anchor: Anchor): number {
    const perDay = Math.max(1, rule.byDay.length)
    const isChosen = rule.byDay.length > 0 || rule.byMonthDay.length > 0
    const perMonth = isChosen ? 31 * perDay : 1
    const months = rule.freq === 'YEARLY' ? yearlyMonths(rule, anchor) : []
    const days = {
        DAILY: perDay,
        WEEKLY: perDay,
        MONTHLY: perMonth,
        YEARLY: months === null ? 366 * perDay : months.length * perMonth,
    }
    return days[rule.freq] + rule.bySetPos.length
}

function spend(work: Work | undefined, cost: number) {
    if (work === undefined) return true
    if (cost > work.left) return false
    work.left -= cost
    return true
}

/** The number of periods after which the periods have the same numbers of instances again. Null: there is none. */
function cycleOf(rule: Rule, anchor: Anchor): number | null {
    if (rule.byMonth.length || rule.byMonthDay.length || rule.bySetPos.length) return null
    // The weekday of the day `k * interval` comes again after 7 periods
    if (rule.freq === 'DAILY') return rule.byDay.length ? 7 : 1
    // Each week after the first has each weekday of the rule
    if (rule.freq === 'WEEKLY') return 1
    if (rule.byDay.length) return null
    // Each month has one of the days 1 to 28, and each year has each date but 29 February
    if (rule.freq === 'MONTHLY') return anchor.wall.day <= 28 ? 1 : null
    return anchor.wall.month === 2 && anchor.wall.day === 29 ? null : 1
}

interface Place {
    /** The period to walk next */
    k: number
    /** The instances before it, the start included */
    count: number
}

const START_PLACE: Place = { k: 0, count: 1 }

/**
 * A rule with `COUNT` must know how many instances are before the range. This counts the whole cycles of periods before
 * `day` by arithmetic, and no more than `COUNT` permits. The walk reads the rest. Null: no work is left for it.
 */
function jumpTo(rule: Rule, anchor: Anchor, day: number, work?: Work): Place | null {
    const cycle = cycleOf(rule, anchor)
    if (rule.count === null || cycle === null) return START_PLACE
    // Period 0 has days before the start, so the cycles count from period 1
    const cycles = Math.floor((periodOfDay(rule, anchor, day) - 1) / cycle)
    if (cycles <= 0) return START_PLACE
    if (!spend(work, (cycle + 1) * periodCost(rule, anchor))) return null
    const instancesOf = (k: number) =>
        PERIODS[rule.freq](rule, anchor, k).days.filter(found => found > anchor.day).length
    const first = instancesOf(0)
    const perCycle = daysFrom(1, cycle + 1).reduce((sum, k) => sum + instancesOf(k), 0)
    const room = rule.count - 1 - first
    if (room < 0) return START_PLACE
    const full = perCycle === 0 ? cycles : Math.min(cycles, Math.floor(room / perCycle))
    return { k: 1 + full * cycle, count: 1 + first + full * perCycle }
}

interface Walk {
    anchor: Anchor
    instantOf: (day: number) => number
}

function isAfterUntil(day: number, { ms, kind }: Until, { anchor, instantOf }: Walk) {
    const untilDay = dayOfInstant(ms)
    if (kind === 'date') return day > untilDay
    if (kind === 'local') return day * DAY + anchor.time > ms
    // A wall day is at most one day from the UTC day of its instant
    if (Math.abs(day - untilDay) > 1) return day > untilDay
    return instantOf(day) > ms
}

interface Walked {
    occurrences: Occurrence[]
    /** The periods that the walk read */
    steps: number
    /** The walk stopped at the end of its `work`, so instances can be missing */
    isCut?: boolean
}

/**
 * The instances of `event` that touch `range`. The walk is in wall time of the zone, and changes to an instant at the
 * end: so an event keeps its local time over a change of the clocks. An all-day event walks in UTC days. The start is
 * always the first instance, also when the rule does not name its day.
 */
export function walk(
    event: SeriesEvent,
    range: TimeRange,
    clock: ZoneClock,
    calendarZone?: string | null,
    most = MAX_INSTANCES,
    work?: Work
): Walked {
    const zone = event.all_day ? 'UTC' : zoneFor(clock, event.timezone, calendarZone)
    const anchor = anchorOf(clock.toWall(event.start, zone))
    const length = event.ends - event.start
    const millis = modulo(event.start, 1000)
    const occurrences: Occurrence[] = []
    let steps = 0

    const add = (start: number, day: number) => {
        const ends = start + length
        if (start < range.ends && (ends > range.start || start >= range.start)) {
            occurrences.push({ start, ends, date: dateText(day) })
        }
    }

    add(event.start, anchor.day)
    const rule = event.recurrence ? parseRule(event.recurrence) : null
    if (rule === null) return { occurrences, steps }

    const instantOf = (day: number) => {
        const date = utcWall(day * DAY + anchor.time)
        return clock.toInstant(date, zone) + millis
    }
    const series: Walk = { anchor, instantOf }
    // One day of margin at each side: a wall day is at most one day from its UTC day
    const firstNear = dayOfInstant(range.start - length) - 1
    const lastNear = dayOfInstant(range.ends) + 1
    const place =
        rule.count === null
            ? { k: periodOfDay(rule, anchor, firstNear), count: 1 }
            : jumpTo(rule, anchor, firstNear, work)
    if (place === null) return { occurrences, steps, isCut: true }
    let { k, count } = place
    const cost = periodCost(rule, anchor)

    for (; steps < MAX_PERIODS; k++) {
        if (!spend(work, cost)) return { occurrences, steps, isCut: true }
        const period = PERIODS[rule.freq](rule, anchor, k)
        // `!(<=)` also stops at a date that is too far for `Date`
        if (!(period.from <= lastNear)) break
        steps++
        for (const day of setPositions(period.days, rule.bySetPos)) {
            if (day <= anchor.day) continue
            const isOver =
                count === rule.count ||
                day > lastNear ||
                occurrences.length >= most ||
                (rule.until !== null && isAfterUntil(day, rule.until, series))
            if (isOver) return { occurrences, steps }
            count++
            if (day >= firstNear) add(instantOf(day), day)
        }
    }
    return { occurrences, steps }
}

/** The instances of `event` that touch `range`. Also for a single event: then one instance or none. */
export function expand(
    event: SeriesEvent,
    range: TimeRange,
    clock: ZoneClock,
    calendarZone?: string | null
): Occurrence[] {
    return walk(event, range, clock, calendarZone).occurrences
}

/** False for a rule that this app cannot show: `expand` then gives only the first instance. */
export function isReadable(recurrence: string | null | undefined): boolean {
    return !recurrence || parseRule(recurrence) !== null
}

export function occurrenceId(eventId: string, date: string): string {
    return `${eventId}${SEPARATOR}${date}`
}

export function parseEventId(id: string): { baseId: string; occurrenceDate?: string } {
    const [baseId = id, occurrenceDate] = id.split(SEPARATOR)
    return occurrenceDate === undefined ? { baseId } : { baseId, occurrenceDate }
}
