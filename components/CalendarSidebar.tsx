import { MiniCalendar } from '@tinycld/core/client/components/MiniCalendar'
import {
    SidebarDivider,
    SidebarItem,
    SidebarNav,
    SidebarSlot,
} from '@tinycld/core/client/components/sidebar-primitives'
import { usePackageEventSources } from '@tinycld/core/client/lib/event-sources/registry'
import { useWorkspaceStore } from '@tinycld/core/client/lib/stores/workspace-store'
import { CalendarDays, Columns3, Grid3X3, List } from 'lucide-react-native'
import { View } from 'react-native'
import { useCalendarView } from '../hooks/use-calendar-view'
import type { ViewMode } from '../lib/view-dates'
import { INVITATION_COLOR } from '../shared/colors'
import { useCalendarUIStore } from '../stores/calendar-ui-store'
import { CalendarList } from './CalendarList'
import { CheckRow } from './CheckRow'

const PHONE_VIEWS: { mode: ViewMode; label: string; icon: typeof List }[] = [
    { mode: 'schedule', label: 'Schedule', icon: List },
    { mode: 'day', label: 'Day', icon: CalendarDays },
    { mode: 'week', label: '3 Day', icon: Columns3 },
    { mode: 'month', label: 'Month', icon: Grid3X3 },
]

export function CalendarSidebar() {
    const view = useCalendarView()
    const setDrawerOpen = useWorkspaceStore(s => s.setDrawerOpen)

    const selectDate = (date: Date) => {
        view.goToDate(date)
        if (view.isPhone) setDrawerOpen(false)
    }

    return (
        <SidebarNav>
            <PhoneViews isVisible={view.isPhone} />
            <MiniCalendar
                key={view.focusDate.getTime()}
                selectedDate={view.focusDate}
                onDateSelect={selectDate}
            />
            <SidebarDivider />
            <CalendarList />
            <InvitationsRow />
            <SidebarDivider />
            <SourceRows />
            <SidebarSlot name="core.sidebarAfterCalendars" />
        </SidebarNav>
    )
}

/** The header of a phone has no room for the views, so the drawer has them. */
function PhoneViews({ isVisible }: { isVisible: boolean }) {
    const view = useCalendarView()
    if (!isVisible) return null
    const items = PHONE_VIEWS.map(option => (
        <SidebarItem
            key={option.mode}
            label={option.label}
            icon={option.icon}
            isActive={view.viewMode === option.mode}
            closesDrawer
            onPress={() => view.setViewMode(option.mode)}
        />
    ))
    return (
        <>
            <View className="px-2 py-1">{items}</View>
            <SidebarDivider />
        </>
    )
}

function InvitationsRow() {
    const isHidden = useCalendarUIStore(s => s.hideInvitations)
    const toggle = useCalendarUIStore(s => s.toggleInvitations)
    return (
        <CheckRow
            testID="calendar-invitations-toggle"
            label="Invitations"
            color={INVITATION_COLOR}
            isChecked={!isHidden}
            onToggle={toggle}
        />
    )
}

function SourceRows() {
    const sources = usePackageEventSources('calendar')
    const hidden = useCalendarUIStore(s => s.hiddenSourceKeys)
    const toggle = useCalendarUIStore(s => s.toggleSource)
    const rows = sources.map(source => (
        <CheckRow
            key={source.key}
            testID={`event-source-toggle-${source.key}`}
            label={source.label}
            color={source.color ?? ''}
            isChecked={!hidden.includes(source.key)}
            onToggle={() => toggle(source.key)}
        />
    ))
    return <View>{rows}</View>
}
