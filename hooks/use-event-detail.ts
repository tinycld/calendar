import { usePackage } from '@ferrobase/client/react'
import { useRecord } from '@tinycld/core/client/lib/use-record'
import { useUrl } from '@tinycld/core/client/lib/use-url'
import { openView } from '../lib/calendar-href'
import { allDayTimes } from '../lib/grid-items'
import schema from '../schema'
import { parseEventId } from '../shared/recurrence'
import { useCalendarUIStore } from '../stores/calendar-ui-store'
import { type LinkParams, useCalendarView } from './use-calendar-view'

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
    const { record, isLoading } = useRecord(events, id)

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
        isMissing: !pressed && linkedId !== '' && !isLoading && !record,
        close,
    }
}
