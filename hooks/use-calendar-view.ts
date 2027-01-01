import { usePackage } from '@ferrobase/client/react'
import { useBreakpoint } from '@tinycld/core/client/components/workspace/use-breakpoint'
import { openPage } from '@tinycld/core/client/lib/open-page'
import { useRecord } from '@tinycld/core/client/lib/use-record'
import { useUrl } from '@tinycld/core/client/lib/use-url'
import { startOfDay } from '@tinycld/core/shared/lib/dates'
import type { Href } from 'one'
import { useMemo } from 'react'
import type { GestureResponderEvent } from 'react-native'
import { openView } from '../lib/calendar-href'
import type { GridItem } from '../lib/grid-items'
import { focusDateOf, rangeOf, stepOf, type ViewMode, viewModeOf } from '../lib/view-dates'
import schema from '../schema'
import { parseEventId } from '../shared/recurrence'
import { useCalendarUIStore } from '../stores/calendar-ui-store'
import { useIsLate } from './use-is-late'

export interface LinkParams {
    view?: string
    date?: string
    /** The event of a link, and the instant of its instance */
    event?: string
    at?: string
}

/** Where the press was. A tap of a drag gesture has the place and no event */
interface PressPoint {
    nativeEvent: Pick<GestureResponderEvent['nativeEvent'], 'pageX' | 'pageY'>
}

export type PressItem = (item: GridItem, event?: PressPoint) => void

/** The view and the day that the address names, and the moves between them. */
export function useCalendarView() {
    const { view, date, at, event: linked } = useUrl<LinkParams>().params
    const isPhone = useBreakpoint() === 'mobile'
    const viewMode = viewModeOf(view)
    // A link names the instant only: the event says if that is a day of each zone
    const events = usePackage('calendar').collection(schema.events)
    const linkedId = linked && !date ? parseEventId(linked).baseId : ''
    const { record, isLoading } = useRecord(events, linkedId)
    // With no answer, the views show today and do not wait for ever
    const isLate = useIsLate(linkedId, isLoading)
    const day = focusDateOf(date, at, linked ? record?.all_day : false, isLoading && !isLate)
    // No day of the link before it is sure: the views wait, and do not move to another day later
    const isDayPending = day === null
    const focusTime = (day ?? startOfDay(new Date())).getTime()
    const focusDate = useMemo(() => new Date(focusTime), [focusTime])
    const range = useMemo(
        () => rangeOf(viewMode, focusDate, isPhone),
        [viewMode, focusDate, isPhone]
    )

    return {
        viewMode,
        focusDate,
        range,
        isPhone,
        isDayPending,
        setViewMode: (next: ViewMode) => openView(next, focusDate),
        goToday: () => openView(viewMode, new Date()),
        goNext: () => openView(viewMode, stepOf(viewMode, focusDate, isPhone, 1)),
        goPrevious: () => openView(viewMode, stepOf(viewMode, focusDate, isPhone, -1)),
        goToDate: (next: Date) => openView(viewMode, next),
        openDay: (day: Date) => openView('day', day),
    }
}

/** A press on an item of a view. */
export function useOpenItem(): PressItem {
    const openEvent = useCalendarUIStore(s => s.openEvent)
    return (item, event) => {
        if (item.href) {
            openPage(item.href as Href)
            return
        }
        if (!item.eventId) return
        // At the press point: a block can be as high as the grid. A key has no press point
        const { pageX, pageY } = event?.nativeEvent ?? {}
        const anchor =
            pageX !== undefined && pageY !== undefined ? { x: pageX, y: pageY } : undefined
        openEvent({ eventId: item.eventId, start: item.start, end: item.end, anchor })
    }
}
