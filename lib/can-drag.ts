// A drag writes `start` and `ends` of one event. A repeated event would move as a series, and an all-day event has no
// place in the time grid
export function canDrag(
    event: { all_day: boolean; recurrence?: string | null; is_busy_copy: boolean },
    canWriteCalendar: boolean
) {
    return canWriteCalendar && !event.recurrence && !event.is_busy_copy && !event.all_day
}
