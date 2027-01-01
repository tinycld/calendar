import { LoadingState } from '@tinycld/core/client/components/LoadingState'
import { Text, View } from 'react-native'
import { useGridItems } from '../hooks/use-calendar-events'
import { useCalendarView, useOpenItem } from '../hooks/use-calendar-view'
import { useEventDetail } from '../hooks/use-event-detail'
import { columnDaysOf } from '../lib/view-dates'
import { DayColumns } from './DayColumns'
import { MonthView } from './MonthView'
import { ScheduleView } from './ScheduleView'

/** The view that the address names, with the messages above it. */
export function CalendarViews() {
    const view = useCalendarView()
    const grid = useGridItems(view.range)
    const { isMissing, isFailed: isLinkFailed } = useEventDetail()
    const openItem = useOpenItem()

    return (
        <View className="flex-1">
            <Message isVisible={isMissing} text="This event is not there, or you cannot open it." />
            <Message isVisible={isLinkFailed} text="The event of this link did not load." />
            <Message isVisible={grid.isCalendarsFailed} text="The calendars did not load." />
            <Message isVisible={grid.isInvitationsFailed} text="The invitations did not load." />
            <Message isVisible={grid.isTooMany} text="Too many events to show. Hide a calendar." />
            <Message isVisible={grid.isFailed && !grid.isTooMany} text="The events did not load." />
            <Shown view={view} grid={grid} openItem={openItem} />
        </View>
    )
}

function Shown({
    view,
    grid,
    openItem,
}: {
    view: ReturnType<typeof useCalendarView>
    grid: ReturnType<typeof useGridItems>
    openItem: ReturnType<typeof useOpenItem>
}) {
    const { items, isLoading } = grid
    if (view.isDayPending || (isLoading && items.length === 0)) return <LoadingState />
    if (view.viewMode === 'month') {
        return (
            <MonthView
                focusDate={view.focusDate}
                items={items}
                onPress={openItem}
                onDay={view.openDay}
            />
        )
    }
    if (view.viewMode === 'schedule') {
        return <ScheduleView focusDate={view.focusDate} items={items} onPress={openItem} />
    }
    const days = columnDaysOf(view.viewMode, view.focusDate, view.isPhone)
    return <DayColumns days={days} items={items} onPress={openItem} />
}

function Message({ isVisible, text }: { isVisible: boolean; text: string }) {
    if (!isVisible) return null
    return (
        <View role="alert" className="border-b border-border bg-surface-secondary px-4 py-2">
            <Text className="text-sm text-foreground">{text}</Text>
        </View>
    )
}
