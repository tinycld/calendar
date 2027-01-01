// The text of a rule of RFC 5545, with no `RRULE:` prefix: what the app writes, and what `dav` stores from a phone

export const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const
export type Weekday = (typeof WEEKDAYS)[number]

const FREQUENCIES = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'] as const
export type Frequency = (typeof FREQUENCIES)[number]

export interface ByDay {
    /** 0 is Sunday */
    day: number
    /** `2` is the second one, `-1` the last one, null each one */
    position: number | null
}

export interface Until {
    /** The digits of the text, read as UTC */
    ms: number
    /** `date`: a day. `local`: a wall time in the zone of the event. `utc`: an instant */
    kind: 'date' | 'local' | 'utc'
}

export interface Rule {
    freq: Frequency
    interval: number
    byDay: ByDay[]
    byMonthDay: number[]
    byMonth: number[]
    bySetPos: number[]
    /** 0 is Sunday. RFC 5545 gives Monday when the rule names none */
    weekStart: number
    count: number | null
    until: Until | null
}

// A rule with another part is not readable: to drop the part would show days that the rule does not have
const PARTS = [
    'FREQ',
    'INTERVAL',
    'COUNT',
    'UNTIL',
    'BYDAY',
    'BYMONTHDAY',
    'BYMONTH',
    'BYSETPOS',
    'WKST',
]
// A rule that names each value of each part is shorter. The limit bounds the work of the parse
const MAX_LENGTH = 10_000
const UNTIL = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)(Z)?)?$/
const BYDAY = /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/

function partsOf(text: string): [string, string | undefined][] {
    return text
        .toUpperCase()
        .split(';')
        .filter(Boolean)
        .map(part => {
            const [name = '', value] = part.split('=')
            return [name, value]
        })
}

function parseUntil(value: string): Until | null {
    const found = UNTIL.exec(value)
    if (found === null) return null
    const [, year, month, day, hour, minute = '0', second = '0', zone] = found
    const ms = Date.UTC(
        Number(year),
        Number(month) - 1,
        Number(day),
        Number(hour ?? 0),
        Number(minute),
        Number(second)
    )
    if (hour === undefined) return { ms, kind: 'date' }
    return { ms, kind: zone ? 'utc' : 'local' }
}

/** The `UNTIL` of a rule, also of a rule that `parseRule` cannot read. */
export function untilOf(text: string): Until | null {
    const value = partsOf(text).find(([name]) => name === 'UNTIL')?.[1]
    return value === undefined ? null : parseUntil(value)
}

// A number from 1 to 999,999. A larger one would overflow a date
function positive(value: string): number | null {
    return /^\d{1,6}$/.test(value) && Number(value) > 0 ? Number(value) : null
}

/** A list of numbers from `-max` to `max` with no 0, each one time. Null for another text. */
function numbers(value: string | undefined, max: number): number[] | null {
    if (value === undefined) return []
    const list = value.split(',').map(item => (/^[+-]?\d{1,3}$/.test(item) ? Number(item) : 0))
    const isValid = list.every(item => item !== 0 && Math.abs(item) <= max)
    return isValid ? [...new Set(list)] : null
}

function byDays(value: string | undefined): ByDay[] | null {
    if (value === undefined) return []
    const list = value.split(',').map(item => {
        const found = BYDAY.exec(item)
        if (found === null) return null
        const position = found[1] === undefined ? null : Number(found[1])
        if (position === 0 || Math.abs(position ?? 1) > 53) return null
        return { day: WEEKDAYS.indexOf(found[2] as Weekday), position }
    })
    if (!list.every(item => item !== null)) return null
    // Each one time, also `1MO` and `+1MO`: a day that a rule names two times is one instance
    return [...new Map(list.map(item => [`${item.position}:${item.day}`, item])).values()]
}

// RFC 5545 gives a position only to a month or a year, and no day of a month to a week
function isAllowed({ freq, byDay, byMonthDay }: Rule) {
    const isLong = freq === 'MONTHLY' || freq === 'YEARLY'
    if (!isLong && byDay.some(({ position }) => position !== null)) return false
    return freq !== 'WEEKLY' || byMonthDay.length === 0
}

function endOf(parts: Map<string, string>): Pick<Rule, 'count' | 'until'> | null {
    const countText = parts.get('COUNT')
    const untilText = parts.get('UNTIL')
    if (countText !== undefined && untilText !== undefined) return null
    const count = countText === undefined ? null : positive(countText)
    const until = untilText === undefined ? null : parseUntil(untilText)
    const isBad = (countText !== undefined && !count) || (untilText !== undefined && !until)
    return isBad ? null : { count, until }
}

/** Null for a rule that this app cannot show: it then shows only the first instance, and changes nothing of it. */
export function parseRule(text: string): Rule | null {
    if (text.length > MAX_LENGTH) return null
    const list = partsOf(text)
    const parts = new Map<string, string>()
    for (const [name, value] of list) {
        if (!value || !PARTS.includes(name) || parts.has(name)) return null
        parts.set(name, value)
    }
    const freq = FREQUENCIES.find(one => one === parts.get('FREQ'))
    const interval = positive(parts.get('INTERVAL') ?? '1')
    const byDay = byDays(parts.get('BYDAY'))
    const byMonthDay = numbers(parts.get('BYMONTHDAY'), 31)
    const byMonth = numbers(parts.get('BYMONTH'), 12)
    const bySetPos = numbers(parts.get('BYSETPOS'), 366)
    const weekStart = WEEKDAYS.indexOf((parts.get('WKST') ?? 'MO') as Weekday)
    const end = endOf(parts)
    if (!freq || !interval || !byDay || !byMonthDay || !bySetPos || !end) return null
    if (!byMonth || byMonth.some(month => month < 0) || weekStart < 0) return null
    const rule = { freq, interval, byDay, byMonthDay, byMonth, bySetPos, weekStart, ...end }
    return isAllowed(rule) ? rule : null
}

export interface RuleParts {
    freq: Frequency
    interval?: number
    byDay?: string[]
    byMonthDay?: number[]
    count?: number
    /** The value of `UNTIL`: `20261231` or `20261231T225959Z` */
    until?: string
}

export function buildRule({ freq, interval, byDay, byMonthDay, count, until }: RuleParts): string {
    return [
        `FREQ=${freq}`,
        interval && interval > 1 ? `INTERVAL=${interval}` : '',
        byDay?.length ? `BYDAY=${byDay.join(',')}` : '',
        byMonthDay?.length ? `BYMONTHDAY=${byMonthDay.join(',')}` : '',
        count ? `COUNT=${count}` : '',
        until ? `UNTIL=${until}` : '',
    ]
        .filter(Boolean)
        .join(';')
}
