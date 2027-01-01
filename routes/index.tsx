import { DocumentTitle } from '@tinycld/core/client/components/DocumentTitle'
import { View } from 'react-native'
import { CalendarHeader } from '../components/CalendarHeader'
import { CalendarViews } from '../components/CalendarViews'
import { EventDetailPopover } from '../components/EventDetailPopover'

export { AppErrorBoundary as ErrorBoundary } from '@tinycld/core/client/components/AppErrorBoundary'

export default function CalendarPage() {
    return (
        <View className="flex-1 bg-background">
            <DocumentTitle pkg="Calendar" />
            <CalendarHeader />
            <CalendarViews />
            <EventDetailPopover />
        </View>
    )
}
