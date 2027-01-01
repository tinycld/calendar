// An all-day event starts at 00:00 UTC of its first day and ends at 00:00 UTC of the day after its last day
const DAY = 86_400_000

const midnight = (day: string) => Date.parse(`${day}T00:00:00Z`)

/** The last day of an all-day event, as `2027-01-04`. */
export function lastDayOf(ends: number): string {
    return new Date(ends - DAY).toISOString().slice(0, 10)
}

/** The stored times of an all-day event from its first day to its last day. */
export function allDayRange(first: string, last: string): { start: number; ends: number } {
    return { start: midnight(first), ends: midnight(last) + DAY }
}
