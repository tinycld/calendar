import { parseRule, type Rule, type Until } from './rrule.ts'
import { utcWall, type WallTime, wallAsUtc, type ZoneClock, zoneFor } from './zone-clock.ts'

const DAY = 86_400_000
const SEPARATOR = '____'

/** The most instances of one event in one range. A rule gives one a day or less, so no view of the app reaches it */
export const MAX_INSTANCES = 1000
// The most days that one walk looks at, so that no rule makes a long walk: a hook of the server has 100 ms. A daily
// series with COUNT reaches 100 years
const MAX_DAYS = 40_000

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

/** A rule with its lists as sets, so that a look at a day costs the same for a short and for a long list */
interface Keyed extends Rule {
    /** The weekdays of `BYDAY` with no position */
    each: Set<number>
    /** The weekdays of `BYDAY` with a position, each one as `positionKey` */
    positions: Set<number>
    monthDayKeys: Set<number>
    monthKeys: Set<number>
    setPosKeys: Set<number>
    monthOf: (day: number) => Month
    /** The days of a week of a weekly rule, from the first day of the week, in order */
    weekOffsets: number[]
}

const positionKey = (position: number, weekday: number) => position * 7 + weekday

function keyed(rule: Rule, anchor: Anchor): Keyed {
    const each = new Set<number>()
    const positions = new Set<number>()
    for (const { day, position } of rule.byDay) {
        if (position === null) each.add(day)
        else positions.add(positionKey(position, day))
    }
    return {
        ...rule,
        each,
        positions,
        monthDayKeys: new Set(rule.byMonthDay),
        monthKeys: new Set(rule.byMonth),
        setPosKeys: new Set(rule.bySetPos),
        monthOf: monthFinder(),
        weekOffsets: (rule.byDay.length
            ? rule.byDay.map(wanted => wanted.day)
            : [weekdayOf(anchor.day)]
        )
            .map(weekday => modulo(weekday - rule.weekStart, 7))
            .sort((a, b) => a - b),
    }
}

// `ofMonth` is the day of the month, from 1, and `length` the number of days of that month
function isMonthDay({ monthDayKeys }: Keyed, ofMonth: number, length: number) {
    if (monthDayKeys.size === 0) return true
    return monthDayKeys.has(ofMonth) || monthDayKeys.has(ofMonth - length - 1)
}

// `span` is the month or the year in which a position counts
function isWeekDay({ byDay, each, positions }: Keyed, day: number, span: Span) {
    if (byDay.length === 0) return true
    const weekday = weekdayOf(day)
    const fromStart = Math.floor((day - span.from) / 7) + 1
    const fromEnd = -Math.floor((span.to - 1 - day) / 7) - 1
    return (
        each.has(weekday) ||
        positions.has(positionKey(fromStart, weekday)) ||
        positions.has(positionKey(fromEnd, weekday))
    )
}

interface Month extends Span {
    /** 1 is January */
    month: number
}

/** The month of a day. It keeps the last one: a walk looks at many days of one month, and a `Date` is slow on the server */
function monthFinder() {
    let found: Month = { from: 0, to: 0, month: 0 }
    return (day: number): Month => {
        if (day < found.from || day >= found.to) {
            const { year, month } = utcWall(day * DAY)
            found = { ...monthSpan(year, month), month }
        }
        return found
    }
}

const isInMonths = ({ monthKeys, monthOf }: Keyed, day: number) =>
    monthKeys.size === 0 || monthKeys.has(monthOf(day).month)

interface Period {
    /** The first day of the period */
    from: number
    days: number[]
    /** The number of days that the period looked at */
    looked: number
}

/**
 * The days of one month. With no `BYDAY` and no `BYMONTHDAY`: the day of the start, when the month has it. A position of
 * `BYDAY` counts in `counted`, else in the month.
 */
function monthDays(rule: Keyed, month: Span, dayOfStart: number, counted = month) {
    if (rule.byDay.length === 0 && rule.byMonthDay.length === 0) {
        const day = month.from + dayOfStart - 1
        return { days: day < month.to ? [day] : [], looked: 1 }
    }
    const length = month.to - month.from
    const days = daysFrom(month.from, month.to).filter(
        day => isMonthDay(rule, day - month.from + 1, length) && isWeekDay(rule, day, counted)
    )
    return { days, looked: length }
}

function isDayOfMonth(rule: Keyed, day: number) {
    if (rule.monthDayKeys.size === 0) return true
    const { from, to } = rule.monthOf(day)
    return isMonthDay(rule, day - from + 1, to - from)
}

function dailyPeriod(rule: Keyed, anchor: Anchor, k: number): Period {
    const from = anchor.day + k * rule.interval
    const isWanted =
        isInMonths(rule, from) &&
        isDayOfMonth(rule, from) &&
        isWeekDay(rule, from, { from, to: from + 1 })
    return { from, days: isWanted ? [from] : [], looked: 1 }
}

const weekOf = (day: number, weekStart: number) => day - modulo(weekdayOf(day) - weekStart, 7)

function weeklyPeriod(rule: Keyed, anchor: Anchor, k: number): Period {
    const from = weekOf(anchor.day, rule.weekStart) + 7 * k * rule.interval
    const days: number[] = []
    for (const offset of rule.weekOffsets) {
        if (isInMonths(rule, from + offset)) days.push(from + offset)
    }
    return { from, days, looked: rule.weekOffsets.length }
}

function monthlyPeriod(rule: Keyed, anchor: Anchor, k: number): Period {
    const index = anchor.wall.month + k * rule.interval
    if (rule.monthKeys.size > 0 && !rule.monthKeys.has(modulo(index - 1, 12) + 1)) {
        return { from: dayNumber(anchor.wall.year, index, 1), days: [], looked: 1 }
    }
    const span = monthSpan(anchor.wall.year, index)
    return { from: span.from, ...monthDays(rule, span, anchor.wall.day) }
}

// The months in which a yearly rule looks for its days
function yearlyMonths(rule: Rule, anchor: Anchor): number[] {
    if (rule.byMonth.length) return rule.byMonth
    const isEachMonth = rule.byMonthDay.length > 0 || rule.byDay.length > 0
    return isEachMonth ? daysFrom(1, 13) : [anchor.wall.month]
}

function yearlyPeriod(rule: Keyed, anchor: Anchor, k: number): Period {
    const year = anchor.wall.year + k * rule.interval
    const span = { from: dayNumber(year, 1, 1), to: dayNumber(year + 1, 1, 1) }
    // RFC 5545: with no `BYMONTH`, a position of `BYDAY` counts in the whole year
    const counted = rule.byMonth.length ? undefined : span
    const months = yearlyMonths(rule, anchor).map(month =>
        monthDays(rule, monthSpan(year, month), anchor.wall.day, counted)
    )
    const days = months.flatMap(month => month.days).sort((a, b) => a - b)
    const looked = months.reduce((sum, month) => sum + month.looked, 0)
    return { from: span.from, days, looked }
}

const PERIODS = {
    DAILY: dailyPeriod,
    WEEKLY: weeklyPeriod,
    MONTHLY: monthlyPeriod,
    YEARLY: yearlyPeriod,
}

// `BYSETPOS` takes days out of the whole set of a period, also of days before the start
function setPositions(days: number[], { setPosKeys }: Keyed) {
    if (setPosKeys.size === 0) return days
    return days.filter((_, i) => setPosKeys.has(i + 1) || setPosKeys.has(i - days.length))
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
        YEARLY: months.length * perMonth,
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
function jumpTo(rule: Keyed, anchor: Anchor, day: number, work?: Work): Place | null {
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
    /** The walk stopped at the end of its `work` or of its days, so instances can be missing */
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
    const parsed = event.recurrence ? parseRule(event.recurrence) : null
    if (parsed === null) return { occurrences, steps }
    const rule = keyed(parsed, anchor)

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

    for (let looked = 0; looked < MAX_DAYS; k++) {
        if (!spend(work, cost)) return { occurrences, steps, isCut: true }
        const period = PERIODS[rule.freq](rule, anchor, k)
        // `!(<=)` also stops at a date that is too far for `Date`
        if (!(period.from <= lastNear)) return { occurrences, steps }
        steps++
        // A period with no day also counts, so that the walk always ends
        looked += Math.max(1, period.looked)
        for (const day of setPositions(period.days, rule)) {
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
    return { occurrences, steps, isCut: true }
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
