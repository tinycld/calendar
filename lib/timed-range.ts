// The instants of the days and times of the event form, which are those of the device. At a change of the clocks, a
// text can name two instants, so the text alone cannot say which side of an event comes first.

export interface TimedValues {
    startDate: string
    startTime: string
    endDate: string
    endTime: string
    /** The instants of the stored event, which the texts of the form were made from. Null for an all-day one */
    storedStart: number | null
    storedEnds: number | null
}

const MINUTE = 60_000

const wallOf = (date: string, time: string) => new Date(`${date}T${time}:00`).getTime()

/** The instant of the clock of the wall, as a number with no zone: two instants of one text give the same one. */
const clockText = (ms: number) => ms - new Date(ms).getTimezoneOffset() * MINUTE

/** The instant of one side. A text that did not change keeps its stored instant, also the second one of two. */
function instantOf(date: string, time: string, stored: number | null) {
    const first = wallOf(date, time)
    const isStored =
        stored !== null && Math.floor(clockText(stored) / MINUTE) * MINUTE === clockText(first)
    return isStored ? stored : first
}

/** The second instant of the wall time of `first`, when the clocks give it two times. Else `first`. */
function secondInstant(first: number) {
    const dayAfter = new Date(first + 24 * 60 * MINUTE).getTimezoneOffset()
    const later = first + (dayAfter - new Date(first).getTimezoneOffset()) * MINUTE
    return later > first && clockText(later) === clockText(first) ? later : first
}

export function timedRange(values: TimedValues): { start: number; ends: number } {
    const start = instantOf(values.startDate, values.startTime, values.storedStart)
    const ends = instantOf(values.endDate, values.endTime, values.storedEnds)
    // 01:30 to 01:10 on the night the clocks go back ends in the second 01:10
    return { start, ends: ends < start ? secondInstant(ends) : ends }
}
