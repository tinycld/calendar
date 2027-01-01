import { PageStack } from '@tinycld/core/client/components/PageStack'
import { PackageSidebar } from '@tinycld/core/client/components/workspace/PackageSidebar'
import { useOpenPageReminders } from '../hooks/use-open-page-reminders'

export { AppErrorBoundary as ErrorBoundary } from '@tinycld/core/client/components/AppErrorBoundary'

export default function CalendarLayout() {
    useOpenPageReminders()
    return (
        <PackageSidebar sidebar={null}>
            <PageStack />
        </PackageSidebar>
    )
}
