import type { Connection } from '@ferrobase/client'
import { useFerrobase, usePackage } from '@ferrobase/client/react'
import { eq } from '@tanstack/db'
import { useQuery } from '@tanstack/react-query'
import { useMyLiveQuery } from '@tinycld/core/client/lib/use-my-live-query'
import { usePkgAccessResult } from '@tinycld/core/client/lib/use-pkg-access'
import type { Rpc } from '../ferrobase-rpc'
import schema from '../schema'

/**
 * The server makes the personal calendar at the first page of the package, for a user who is older than the package or
 * whose access became full later.
 */
export function usePersonalCalendar() {
    const { connection, userId } = useFerrobase()
    const calendars = usePackage('calendar').collection(schema.calendars)
    const { access } = usePkgAccessResult('calendar')
    const { data, isReady } = useMyLiveQuery(
        (q, { userId }) =>
            q
                .from({ calendar: calendars })
                .where(({ calendar }) => eq(calendar.personal_for, userId))
                .findOne(),
        { queryKey: ['personal-calendar'] }
    )
    const open = useQuery({
        queryKey: ['calendar-personal', userId],
        queryFn: () => (connection as Connection<Rpc>).call('calendar.openCalendars', null),
        enabled: access === 'full' && isReady && !data,
        // The page says that it failed, and the user tries again
        retry: false,
    })
    return { isFailed: open.isError && !data, retry: () => void open.refetch() }
}
