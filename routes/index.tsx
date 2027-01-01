import { DocumentTitle } from '@tinycld/core/client/components/DocumentTitle'
import { FAB } from '@tinycld/core/client/components/FAB'
import { ScopeProvider, useShortcutScope } from '@tinycld/core/client/lib/shortcuts'
import { Plus } from 'lucide-react-native'
import { View } from 'react-native'
import { CalendarHeader } from '../components/CalendarHeader'
import { CalendarViews } from '../components/CalendarViews'
import { EventDetailPopover } from '../components/EventDetailPopover'
import { QuickCreate } from '../components/QuickCreate'
import { useCalendarRights } from '../hooks/use-calendar-rights'
import { useCalendarView } from '../hooks/use-calendar-view'
import { useNewEventKeys } from '../hooks/use-new-event-keys'
import { openNewEvent } from '../lib/event-href'

export { AppErrorBoundary as ErrorBoundary } from '@tinycld/core/client/components/AppErrorBoundary'

export default function CalendarPage() {
    const scope = useShortcutScope('list')
    const { viewMode, isPhone } = useCalendarView()
    const canAdd = useCalendarRights().writable.length > 0
    useNewEventKeys(viewMode, canAdd, scope)

    return (
        <ScopeProvider owner={scope}>
            <View className="flex-1 bg-background">
                <DocumentTitle pkg="Calendar" />
                <CalendarHeader />
                <CalendarViews />
                <EventDetailPopover />
                <QuickCreate />
                <FAB
                    icon={Plus}
                    accessibilityLabel="Create event"
                    onPress={() => openNewEvent()}
                    isVisible={isPhone && canAdd}
                />
            </View>
        </ScopeProvider>
    )
}
