import { PageStack } from '@tinycld/core/client/components/PageStack'
import { PackageSidebar } from '@tinycld/core/client/components/workspace/PackageSidebar'
import { CalendarSidebar } from '../components/CalendarSidebar'
import { EventSourcesHost } from '../components/EventSourcesHost'
import { PersonalCalendarProblem } from '../components/PersonalCalendarProblem'
import { useOpenPageReminders } from '../hooks/use-open-page-reminders'
import { usePersonalCalendar } from '../hooks/use-personal-calendar'

export { AppErrorBoundary as ErrorBoundary } from '@tinycld/core/client/components/AppErrorBoundary'

export default function CalendarLayout() {
    const personal = usePersonalCalendar()
    useOpenPageReminders()
    return (
        <PackageSidebar sidebar={<CalendarSidebar />}>
            <EventSourcesHost />
            <PersonalCalendarProblem isVisible={personal.isFailed} onRetry={personal.retry} />
            <PageStack />
        </PackageSidebar>
    )
}
