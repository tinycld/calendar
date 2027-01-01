// Pixels to times for a drag in the time grid. The grid draws the local time of the device, so each function moves
// the local (wall) time: a change of the clocks does not move an event by an hour.

const SNAP_MINUTES = 15
const MIN_DURATION_MS = 15 * 60_000
const DAY_MINUTES = 24 * 60

/** The minutes of a vertical move, to the nearest quarter of an hour. */
export function pxToSnappedMinutes(deltaPx: number, hourHeight: number): number {
    if (hourHeight <= 0) return 0
    return Math.round(((deltaPx / hourHeight) * 60) / SNAP_MINUTES) * SNAP_MINUTES || 0
}

/** The day columns of a horizontal move. None while the width of a column is not known. */
export function pxToDayDelta(deltaPx: number, columnWidth: number): number {
    if (columnWidth <= 0) return 0
    return Math.round(deltaPx / columnWidth) || 0
}

const minutesOfDay = (date: Date) => date.getHours() * 60 + date.getMinutes()

/**
 * `minutes` later on the clock of the wall. Not `setMinutes`: in the hour that comes two times, it takes the first one
 * also for a time of the second one.
 */
function addMinutes(date: Date, minutes: number) {
    const elapsed = new Date(date.getTime() + minutes * 60_000)
    const change = elapsed.getTimezoneOffset() - date.getTimezoneOffset()
    const onWall = new Date(elapsed.getTime() + change * 60_000)
    // In the hour that the clocks skip, that wall time is not there
    return onWall.getTimezoneOffset() === elapsed.getTimezoneOffset() ? onWall : elapsed
}

/** The midnight that ends the day on which an event ends. */
function endOfLastDay(end: Date) {
    const midnight = new Date(end.getTime() - 1)
    midnight.setHours(24, 0, 0, 0)
    return midnight
}

interface DragArgs {
    start: Date
    end: Date
    hourHeight: number
}

/** A drag of the lower edge: only the end moves, and it stays in the day where it is. */
export function resizeEnd({ start, end, hourHeight, deltaPx }: DragArgs & { deltaPx: number }) {
    const minutes = pxToSnappedMinutes(deltaPx, hourHeight)
    // Also for an end that is less than the shortest length after its start
    if (minutes === 0) return end
    const moved = addMinutes(end, minutes)
    const earliest = start.getTime() + MIN_DURATION_MS
    const latest = endOfLastDay(end).getTime()
    return new Date(Math.min(latest, Math.max(earliest, moved.getTime())))
}

/** A drag of the whole event: the length stays. */
export function moveEvent({
    start,
    end,
    hourHeight,
    deltaPxY,
    deltaDays = 0,
}: DragArgs & { deltaPxY: number; deltaDays?: number }) {
    const length = end.getTime() - start.getTime()
    const before = minutesOfDay(start)
    // An event over midnight starts later than the day has room for: it keeps that time until the user moves it up
    const latest = Math.max(before, DAY_MINUTES - Math.round(length / 60_000))
    const after = Math.min(latest, Math.max(0, before + pxToSnappedMinutes(deltaPxY, hourHeight)))
    const moved = addMinutes(start, after - before)
    // With no day to move, a write of the date would take the first of the two times of a repeated hour
    if (deltaDays !== 0) moved.setDate(moved.getDate() + deltaDays)
    return { start: moved, end: new Date(moved.getTime() + length) }
}
