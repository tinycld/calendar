import { useUrl } from '@tinycld/core/lib/use-url'
import { useRouter } from 'expo-router'
import { useCalendarView } from './useCalendarView'

/**
 * Which event the detail popover shows, and how to close it.
 *
 * An event pressed on the grid comes from the UI store. An event named in the
 * URL (`/a/calendar?date=YYYY-MM-DD&event=<id>`; a notification link also
 * carries `view=day`) shows while nothing else is open over the grid; `date` already
 * moves the grid to that day (useCalendarView). Closing drops `event` from the
 * URL, so a reload does not open it again. A link has no press point to
 * anchor to, so the popover drops from the top of the window (a sheet on a
 * phone).
 */
export function useEventDetailTarget() {
    const router = useRouter()
    const { popover, closePopover } = useCalendarView()
    const { event: linkedEventId } = useUrl<{ event?: string }>().params

    const pressedId = popover.type === 'event-detail' ? popover.eventId : undefined
    const linkedId = popover.type === 'closed' ? linkedEventId : undefined
    const eventId = pressedId ?? linkedId
    const anchor = popover.type === 'event-detail' ? popover.anchor : undefined

    const close = () => {
        closePopover()
        if (linkedEventId) router.setParams({ event: undefined })
    }

    return { eventId, anchor, isOpen: eventId !== undefined, close }
}
