import { useBreakpoint } from '@tinycld/core/components/workspace/useBreakpoint'
import { useOrgHref } from '@tinycld/core/lib/org-routes'
import { useUrl } from '@tinycld/core/lib/use-url'
import { useRouter } from 'expo-router'
import { useCallback, useMemo } from 'react'
import type { GestureResponderEvent } from 'react-native'
import type { PopoverState } from '../stores/calendar-ui-store'
import { useCalendarUIStore } from '../stores/calendar-ui-store'
import { addDays, addMonths, addWeeks, parseDate, toDateString } from './useCalendarNavigation'
import { sourceEventHref } from './useSourceEvents'

export type ViewMode = 'day' | 'week' | 'month' | 'schedule'

const VIEW_MODES = new Set<string>(['day', 'week', 'month', 'schedule'])

function parseViewMode(str: string | undefined): ViewMode {
    if (str && VIEW_MODES.has(str)) return str as ViewMode
    return 'week'
}

export type { PopoverState }

interface CalendarViewState {
    viewMode: ViewMode
    focusDate: Date
    popover: PopoverState
    setViewMode: (mode: ViewMode) => void
    goToday: () => void
    goNext: () => void
    goPrevious: () => void
    goToDate: (date: Date) => void
    openQuickCreate: (date: Date, hour: number) => void
    openEventDetail: (eventId: string, e?: GestureResponderEvent) => void
    closePopover: () => void
}

export function useCalendarView(): CalendarViewState {
    const router = useRouter()
    const orgHref = useOrgHref()
    // The URL (rather than useLocalSearchParams) so the view mode reads
    // consistently from any depth — CalendarHeader lives in the layout, where
    // useLocalSearchParams scopes to layout params and misses ?view= / ?date=
    // query params owned by the child screen.
    const { view, date } = useUrl<{ view?: string; date?: string }>().params
    const breakpoint = useBreakpoint()
    const isMobile = breakpoint === 'mobile'

    const popover = useCalendarUIStore(s => s.popover)
    const storeOpenQuickCreate = useCalendarUIStore(s => s.openQuickCreate)
    const storeOpenEventDetail = useCalendarUIStore(s => s.openEventDetail)
    const closePopover = useCalendarUIStore(s => s.closePopover)

    const viewMode = parseViewMode(view)
    const focusDate = useMemo(() => parseDate(date), [date])

    // `dismissTo`, not `push`: a push (or navigate, which pushes here) put a
    // new calendar screen on the stack for every view or date change and left
    // the old one frozen under it. Every calendar screen reads the view and
    // date from the global URL, so the hidden ones rendered the same view and
    // each event was in the page once per screen. dismissTo moves the
    // calendar screen already in the stack to the new view and date, closing
    // an editor or settings screen above it as the push used to leave it.
    const navigate = useCallback(
        (newView: ViewMode, newDate: Date) => {
            router.dismissTo(orgHref('calendar', { view: newView, date: toDateString(newDate) }))
        },
        [router, orgHref]
    )

    const setViewMode = useCallback(
        (mode: ViewMode) => navigate(mode, focusDate),
        [navigate, focusDate]
    )

    const goToday = useCallback(() => navigate(viewMode, new Date()), [navigate, viewMode])

    const goNext = useCallback(() => {
        if (viewMode === 'day' || viewMode === 'schedule') navigate(viewMode, addDays(focusDate, 1))
        else if (viewMode === 'week')
            navigate(viewMode, isMobile ? addDays(focusDate, 3) : addWeeks(focusDate, 1))
        else navigate(viewMode, addMonths(focusDate, 1))
    }, [navigate, viewMode, focusDate, isMobile])

    const goPrevious = useCallback(() => {
        if (viewMode === 'day' || viewMode === 'schedule')
            navigate(viewMode, addDays(focusDate, -1))
        else if (viewMode === 'week')
            navigate(viewMode, isMobile ? addDays(focusDate, -3) : addWeeks(focusDate, -1))
        else navigate(viewMode, addMonths(focusDate, -1))
    }, [navigate, viewMode, focusDate, isMobile])

    const goToDate = useCallback((d: Date) => navigate(viewMode, d), [navigate, viewMode])

    const openQuickCreate = useCallback(
        (d: Date, hour: number) => storeOpenQuickCreate(d, hour),
        [storeOpenQuickCreate]
    )

    const openEventDetail = useCallback(
        (eventId: string, e?: GestureResponderEvent) => {
            // A contributed source event has no calendar_events row for the
            // detail popover to query — it navigates to the item's own href
            // (e.g. the card behind a due date) instead. Every view funnels
            // presses through here, so this is the single interception point.
            const href = sourceEventHref(eventId)
            if (href) {
                router.push(href)
                return
            }
            // Anchor at the press point, not the block: a block can span the
            // whole grid, and placing beside it would push the popover over
            // the sidebar. A keyboard open has no press point and gets none.
            const { pageX, pageY } = e?.nativeEvent ?? {}
            const anchor =
                pageX !== undefined && pageY !== undefined ? { x: pageX, y: pageY } : undefined
            storeOpenEventDetail(eventId, anchor)
        },
        [storeOpenEventDetail, router]
    )

    return {
        viewMode,
        focusDate,
        popover,
        setViewMode,
        goToday,
        goNext,
        goPrevious,
        goToDate,
        openQuickCreate,
        openEventDetail,
        closePopover,
    }
}
