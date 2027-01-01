import { type Until, untilOf } from './rrule.ts'

const DAY = 86_400_000

interface Series {
    start: number
    ends: number
    all_day: boolean
    recurrence: string | null
}

// How long after the digits of an `UNTIL` the last instance can start. A zone is at most 16 hours from UTC
function slackOf({ kind }: Until, allDay: boolean): number {
    if (kind === 'utc') return 0
    if (kind === 'local') return DAY
    // An all-day event starts at 00:00 UTC of its day, so its date needs no zone. A timed event can start late on that
    // day in a zone west of UTC
    return allDay ? 0 : 2 * DAY
}

/**
 * The time after which an event has no instance, or null when the series has no end. Also null for `COUNT`, which needs
 * each instance. For an `UNTIL` with no zone the time can be too late, never too early: a reader then loads one row too
 * many. Never before `ends`, because the start is always an instance.
 */
export function recurrenceEnd({ start, ends, all_day, recurrence }: Series): number | null {
    if (!recurrence) return ends
    const until = untilOf(recurrence)
    if (until === null) return null
    return Math.max(ends, until.ms + slackOf(until, all_day) + (ends - start))
}
