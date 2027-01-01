import { usePackage } from '@ferrobase/client/react'
import { eq } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import schema from '../schema'

/**
 * The guest rows of one event, in the order in which they were added. With `isFailed`, the rows did not load: an empty
 * list then does not say that the event has no guests.
 */
export function useEventGuests(eventId: string) {
    const guests = usePackage('calendar').collection(schema.guests)
    const { data, isLoadingError, isCrashed } = useLiveQuery({
        queryKey: ['event-guests', eventId],
        query: q =>
            eventId
                ? q
                      .from({ guest: guests })
                      .where(({ guest }) => eq(guest.event, eventId))
                      .orderBy(({ guest }) => guest.id)
                : null,
    })
    return { guests: data ?? [], isFailed: isLoadingError || isCrashed }
}
