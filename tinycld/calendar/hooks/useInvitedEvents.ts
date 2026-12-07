import { and, eq, gte, inArray, lte, not, or } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import { useStore } from '@tinycld/core/lib/pocketbase'
import { useMemo } from 'react'
import { asInvitation } from '../lib/invitations'
import { useCalendarUIStore } from '../stores/calendar-ui-store'
import type { CalendarEvents } from '../types'

interface InvitedEventsArgs {
    rangeStartIso: string
    rangeEndIso: string
    /** Every calendar the user is a member of, visible in the sidebar or not. */
    memberCalendarIds: string[]
    isMembershipLoading: boolean
}

/**
 * Events in the range that the user is invited to on calendars they are not a
 * member of, filed under the Invitations pseudo-calendar.
 *
 * The list rule already limits what the server returns to the events of the
 * user's own calendars plus the events whose guest list holds their address,
 * so "not on one of my calendars" leaves exactly the invitations. Matching
 * the guest list itself is not possible here: a filter on the JSON column
 * cannot be checked by the client-side store. An invitation on a calendar
 * the user is a member of (a viewer, say) shows with that calendar.
 *
 * Waits for the memberships: an empty list there would load every event the
 * user can see under the Invitations colour.
 */
export function useInvitedEvents({
    rangeStartIso,
    rangeEndIso,
    memberCalendarIds,
    isMembershipLoading,
}: InvitedEventsArgs): CalendarEvents[] {
    const [eventsCollection] = useStore('calendar_events')
    const isHidden = useCalendarUIStore(s => s.hideInvitations)

    const { data } = useLiveQuery({
        query: query => {
            if (isHidden || isMembershipLoading) return null
            return query
                .from({ evt: eventsCollection })
                .where(({ evt }) =>
                    and(
                        not(inArray(evt.calendar, memberCalendarIds)),
                        lte(evt.start, rangeEndIso),
                        or(eq(evt.recurrence_until, ''), gte(evt.recurrence_until, rangeStartIso))
                    )
                )
        },
    })

    return useMemo(() => (data ?? []).map(asInvitation), [data])
}
