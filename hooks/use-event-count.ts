import { ferrobaseAggregate } from '@ferrobase/client'
import { useFerrobase } from '@ferrobase/client/react'
import { eq } from '@ferrobase/client/schema'
import { createCollection, useLiveQuery } from '@tanstack/react-db'
import { useState } from 'react'
import schema from '../schema'

/**
 * The number of events of a calendar, which the server counts, so no event comes to the client. A series counts one
 * time. It is undefined before the first answer and after a failure.
 */
export function useEventCount(calendar: string) {
    const { connection } = useFerrobase()
    // Only at the mount of the dialog. The collection ends a short time after the dialog goes
    const [counts] = useState(() =>
        createCollection(
            ferrobaseAggregate({
                connection,
                package: 'calendar',
                collection: schema.events,
                where: event => eq(event.calendar, calendar),
                measures: [{ fn: 'count', as: 'events' }],
            })
        )
    )
    const { data, isReady, isLoadingError } = useLiveQuery({
        queryKey: ['calendar-event-count', calendar],
        query: q => q.from({ count: counts }).findOne(),
    })
    if (isLoadingError) return { events: undefined, isFailed: true }
    // A group with no row has no entry
    return { events: isReady ? (data?.events ?? 0) : undefined, isFailed: false }
}
