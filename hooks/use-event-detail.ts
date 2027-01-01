import { usePackage } from '@ferrobase/client/react'
import { eq } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import { useUrl } from '@tinycld/core/client/lib/use-url'
import { openView } from '../lib/calendar-href'
import { allDayTimes } from '../lib/grid-items'
import schema from '../schema'
import { parseEventId } from '../shared/recurrence'
import { useCalendarUIStore } from '../stores/calendar-ui-store'
import { type LinkParams, useCalendarView } from './use-calendar-view'
import { useIsLate } from './use-is-late'

/**
 * The event of the popover: the one that the user pressed, else the one that the address names. A link of a
 * notification has `event` and `at`.
 */
export function useEventDetail() {
    const events = usePackage('calendar').collection(schema.events)
    const popover = useCalendarUIStore(s => s.popover)
    const closePopover = useCalendarUIStore(s => s.closePopover)
    const { event: linked, at } = useUrl<LinkParams>().params
    const { viewMode, focusDate } = useCalendarView()

    const pressed = popover.type === 'event' ? popover : undefined
    const linkedId = linked ? parseEventId(linked).baseId : ''
    const id = pressed?.eventId ?? linkedId
    // Not `useRecord`, which does not tell a failed load from a row that is not there
    const { data, isLoading, isLoadingError, isCrashed } = useLiveQuery({
        queryKey: ['event-detail', id],
        query: q =>
            id
                ? q
                      .from({ event: events })
                      .where(({ event }) => eq(event.id, id))
                      .findOne()
                : null,
    })
    const record = id ? data : undefined
    const isAsked = !pressed && linkedId !== ''
    const isLate = useIsLate(linkedId, isAsked && isLoading)
    const isFailed = isLoadingError || isCrashed || (isLate && isLoading)

    const timesOfLink = () => {
        if (!record) return null
        const start = Number(at) || record.start
        const ends = start + (record.ends - record.start)
        return record.all_day
            ? allDayTimes(start, ends)
            : { start: new Date(start), end: new Date(ends) }
    }

    const close = () => {
        closePopover()
        if (linked) openView(viewMode, focusDate, 'replace')
    }

    return {
        event: record,
        times: pressed ?? timesOfLink(),
        anchor: pressed?.anchor,
        isMissing: isAsked && !isLoading && !isFailed && !record,
        isFailed: isAsked && isFailed && !record,
        close,
    }
}
