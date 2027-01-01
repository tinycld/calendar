import { useBreakpoint } from '@tinycld/core/client/components/workspace/use-breakpoint'
import { openPage } from '@tinycld/core/client/lib/open-page'
import { useUrl } from '@tinycld/core/client/lib/use-url'
import type { Href } from 'one'
import { useMemo } from 'react'
import type { GestureResponderEvent } from 'react-native'
import { openView } from '../lib/calendar-href'
import type { GridItem } from '../lib/grid-items'
import { focusDateOf, rangeOf, stepOf, type ViewMode, viewModeOf } from '../lib/view-dates'
import { useCalendarUIStore } from '../stores/calendar-ui-store'

export interface LinkParams {
    view?: string
    date?: string
    /** The event of a link, and the instant of its instance */
    event?: string
    at?: string
}

export type PressItem = (item: GridItem, event?: GestureResponderEvent) => void

/** The view and the day that the address names, and the moves between them. */
export function useCalendarView() {
    const { view, date, at } = useUrl<LinkParams>().params
    const isPhone = useBreakpoint() === 'mobile'
    const viewMode = viewModeOf(view)
    const focusTime = focusDateOf(date, at).getTime()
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
