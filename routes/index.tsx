import { DocumentTitle } from '@tinycld/core/client/components/DocumentTitle'
import { PageHeading } from '@tinycld/core/client/components/PageHeading'
import { View } from 'react-native'

export { AppErrorBoundary as ErrorBoundary } from '@tinycld/core/client/components/AppErrorBoundary'

export default function CalendarPage() {
    return (
        <View className="flex-1 bg-background p-4">
            <DocumentTitle pkg="Calendar" />
            <PageHeading className="text-lg font-semibold text-foreground">Calendar</PageHeading>
        </View>
    )
}
