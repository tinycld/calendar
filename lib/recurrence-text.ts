// The words of a rule, and the presets of the picker
import { buildRule, parseRule, type Rule, WEEKDAYS } from '../shared/rrule'
import type { WallTime, ZoneClock } from '../shared/zone-clock'

/** The start of the event whose rule it is. For an all-day event the zone is `UTC`, else `zoneFor(...)`. */
export interface RuleStart {
    start: number
    allDay: boolean
    zone: string
    clock: ZoneClock
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTH_NAMES = [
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
const ORDINALS = new Map([
    [-1, 'last'],
    [1, 'first'],
    [2, 'second'],
    [3, 'third'],
    [4, 'fourth'],
    [5, 'fifth'],
])
const WEEKDAYS_OF_WORK = [1, 2, 3, 4, 5]

export const startWall = ({ start, zone, clock }: RuleStart): WallTime => clock.toWall(start, zone)

export const weekdayOf = ({ year, month, day }: WallTime) =>
    new Date(Date.UTC(year, month - 1, day)).getUTCDay()

/** Which weekday of its month the day is: the second Tuesday is `{ position: 2, day: 'TU' }`. */
export function weekdayPosition(wall: WallTime): { position: number; day: string } {
    return { position: Math.ceil(wall.day / 7), day: WEEKDAYS[weekdayOf(wall)] ?? 'SU' }
}

/** The day of an `UNTIL`, as the reader of the event sees it. */
export function untilWall({ until }: Rule, { zone, clock }: RuleStart): WallTime | null {
    if (until === null) return null
    return clock.toWall(until.ms, until.kind === 'utc' ? zone : 'UTC')
}

const ordinal = (n: number) => ORDINALS.get(n) ?? `${n}th`

const every = (interval: number, one: string, unit: string) =>
    interval === 1 ? one : `Every ${interval} ${unit}`

// The words name `BYDAY`, and `BYMONTHDAY` of a month. A phone can send more parts: such a rule gets no false words
function isNamed(rule: Rule) {
    const { freq, byDay, byMonthDay, byMonth, bySetPos } = rule
    if (byMonth.length || byMonthDay.length > 1 || bySetPos.length > 1) return false
    if (freq === 'YEARLY') return !byDay.length && !byMonthDay.length && !bySetPos.length
    if (freq !== 'MONTHLY') return !byMonthDay.length && !bySetPos.length
    const [weekday] = byDay
    if (weekday) {
        // One position, from `BYDAY` or from `BYSETPOS`, and one that has a word
        const isOne = (weekday.position === null) === (bySetPos.length === 1)
        const position = weekday.position ?? bySetPos[0] ?? 0
        return byDay.length === 1 && !byMonthDay.length && isOne && ORDINALS.has(position)
    }
    const [day] = byMonthDay
    return !bySetPos.length && (day === undefined || day === -1 || day > 0)
}

const dayNames = (days: number[]) => days.map(day => DAY_NAMES[day]).join(', ')

// A daily rule with `BYDAY` is a weekly one for each day. With an `INTERVAL` above 1 it is not, and has no words
function dailyWords({ interval, byDay }: Rule) {
    const days = byDay.map(wanted => wanted.day)
    if (days.length === 0 || days.length === 7) return every(interval, 'Daily', 'days')
    if (interval !== 1) return 'Custom repeat'
    const isWorkWeek = days.length === 5 && WEEKDAYS_OF_WORK.every(day => days.includes(day))
    return isWorkWeek ? 'Every weekday (Monday to Friday)' : `Weekly on ${dayNames(days)}`
}

function weeklyWords({ interval, byDay }: Rule, wall: WallTime) {
    const days = byDay.length ? byDay.map(wanted => wanted.day) : [weekdayOf(wall)]
    return `${every(interval, 'Weekly', 'weeks')} on ${dayNames(days)}`
}

function monthlyWords({ interval, byDay, byMonthDay, bySetPos }: Rule, wall: WallTime) {
    const head = `${every(interval, 'Monthly', 'months')} on`
    const weekday = byDay[0]
    if (weekday) {
        const position = weekday.position ?? bySetPos[0] ?? 1
        return `${head} the ${ordinal(position)} ${DAY_NAMES[weekday.day]}`
    }
    const day = byMonthDay[0] ?? wall.day
    return day === -1 ? `${head} the last day` : `${head} day ${day}`
}

function yearlyWords({ interval }: Rule, wall: WallTime) {
    const head = every(interval, 'Annually', 'years')
    return `${head} on ${MONTH_NAMES[wall.month - 1]} ${wall.day}`
}

const WORDS = {
    DAILY: dailyWords,
    WEEKLY: weeklyWords,
    MONTHLY: monthlyWords,
    YEARLY: yearlyWords,
}

function endWords(rule: Rule, start: RuleStart) {
    if (rule.count) return `, ${rule.count} times`
    const until = untilWall(rule, start)
    if (until === null) return ''
    return `, until ${MONTH_NAMES[until.month - 1]} ${until.day}, ${until.year}`
}

/** The rule in words. Empty for no rule and for a rule that cannot be read (`isReadable`). */
export function describeRule(recurrence: string, start: RuleStart): string {
    const rule = recurrence ? parseRule(recurrence) : null
    if (rule === null) return ''
    const words = isNamed(rule) ? WORDS[rule.freq](rule, startWall(start)) : 'Custom repeat'
    return `${words}${endWords(rule, start)}`
}

export function contextualPresets(start: RuleStart): { label: string; value: string }[] {
    const wall = startWall(start)
    const { position, day } = weekdayPosition(wall)
    const dayName = DAY_NAMES[weekdayOf(wall)]
    return [
        { label: 'Does not repeat', value: '' },
        { label: 'Daily', value: 'FREQ=DAILY' },
        { label: `Weekly on ${dayName}`, value: buildRule({ freq: 'WEEKLY', byDay: [day] }) },
        {
            label: `Monthly on the ${ordinal(position)} ${dayName}`,
            value: buildRule({ freq: 'MONTHLY', byDay: [`${position}${day}`] }),
        },
        { label: `Annually on ${MONTH_NAMES[wall.month - 1]} ${wall.day}`, value: 'FREQ=YEARLY' },
        {
            label: 'Every weekday (Monday to Friday)',
            value: 'FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR',
        },
        { label: 'Custom...', value: '__custom__' },
    ]
}
