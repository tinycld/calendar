import { untilOf } from './rrule.ts'

const DAY = 86_400_000

interface Series {
    start: number
    ends: number
    all_day: boolean
    recurrence: string | null
}

/**
 * The time after which an event has no instance, or null when the series has no end. Also null for `COUNT`, which needs
 * each instance. An `UNTIL` with no zone gives a time one day later: never before the last instance.
 */
export function recurrenceEnd({ start, ends, all_day, recurrence }: Series): number | null {
    if (!recurrence) return ends
    const until = untilOf(recurrence)
    if (until === null) return null
    // An all-day event starts at 00:00 UTC of its day, so its date needs no zone
    const slack = until.kind === 'utc' || (all_day && until.kind === 'date') ? 0 : DAY
    return until.ms + slack + (ends - start)
}
