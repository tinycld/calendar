const DAY = 86_400_000
const UNTIL = /(?:^|;)UNTIL=(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)(Z)?)?(?:;|$)/i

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
    const found = UNTIL.exec(recurrence)
    if (found === null) return null
    const [, year, month, day, hour = '0', minute = '0', second = '0', zone] = found
    const until = Date.UTC(
        Number(year),
        Number(month) - 1,
        Number(day),
        Number(hour),
        Number(minute),
        Number(second)
    )
    // An all-day event starts at 00:00 UTC of its day, so its date needs no zone
    const slack = zone !== undefined || (all_day && found[4] === undefined) ? 0 : DAY
    return until + slack + (ends - start)
}
