import { DocumentTitle } from '@tinycld/core/client/components/DocumentTitle'
import { EmptyState } from '@tinycld/core/client/components/EmptyState'
import { PageLoading } from '@tinycld/core/client/components/PageLoading'
import { packageHref } from '@tinycld/core/client/lib/org-routes'
import { useCurrentRole } from '@tinycld/core/client/lib/use-current-role'
import { useNavigateBack } from '@tinycld/core/client/lib/use-navigate-back'
import { usePkgAccessResult, usePkgGrant } from '@tinycld/core/client/lib/use-pkg-access'
import { useParams } from 'one'
import { View } from 'react-native'
import { GoBack } from '../../components/GoBack'
import { CalendarSettings } from '../../components/sharing/CalendarSettings'
import { type CalendarActions, useCalendarActions } from '../../hooks/use-calendar-actions'
import { useCalendars } from '../../hooks/use-calendars'

export { AppErrorBoundary as ErrorBoundary } from '@tinycld/core/client/components/AppErrorBoundary'

export default function CalendarSettingsPage() {
    const { id = '' } = useParams<{ id: string }>()
    // A new page for another calendar, with no dialog and no text of the one before
    return (
        <View className="flex-1 bg-background">
            <Content key={id} id={id} />
        </View>
    )
}

function Content({ id }: { id: string }) {
    const calendars = useCalendars()
    const { isReady: isAccessReady } = usePkgAccessResult('calendar')
    const access = usePkgGrant('calendar')
    const { isGuest, isReady: isRoleReady } = useCurrentRole()
    const actions = useCalendarActions(id)
    const goBack = useNavigateBack(() => packageHref('calendar'))
    const calendar = calendars.byId.get(id)

    if (actions.isRemoved) return <GoBack isVisible onBack={goBack} />
    if (!calendar) {
        const isWaiting = !calendars.isReady && !calendars.isFailed
        return (
            <Gone calendars={calendars} actions={actions} isWaiting={isWaiting} onBack={goBack} />
        )
    }
    if (!isAccessReady || !isRoleReady) return <PageLoading />
    return (
        <>
            <DocumentTitle pkg="Calendar" title={`${calendar.name} settings`} />
            <CalendarSettings
                calendar={calendar}
                access={access}
                isGuest={isGuest}
                actions={actions}
                onBack={goBack}
            />
        </>
    )
}

interface GoneProps {
    calendars: ReturnType<typeof useCalendars>
    actions: CalendarActions
    isWaiting: boolean
    onBack: () => void
}

/** No calendar to show: it loads, it did not load, or it is not there for this user. */
function Gone({ calendars, actions, isWaiting, onBack }: GoneProps) {
    // The user leaves or deletes it: the calendar can go before the answer comes
    if (isWaiting || actions.isLeaving || actions.isRemoving) return <PageLoading />
    const message = calendars.isFailed
        ? 'The calendars did not load.'
        : 'This calendar is not there any more, or you cannot open it.'
    return <EmptyState message={message} action={{ label: 'Back to calendar', onPress: onBack }} />
}
