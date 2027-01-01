import { usePackage } from '@ferrobase/client/react'
import { and, eq, findProblems, gte, inArray, isNull, lte, or } from '@tanstack/db'
import { materialize, useLiveQuery } from '@tanstack/react-db'
import { useMyLiveQuery } from '@tinycld/core/client/lib/use-my-live-query'
import { useMemo } from 'react'
import { byStart, type GridItem, itemsOfEvent, withoutReadCopies } from '../lib/grid-items'
import { intlClock } from '../lib/intl-clock'
import type { DateRange } from '../lib/view-dates'
import schema from '../schema'
import { INVITATION_COLOR } from '../shared/colors'
import { useCalendarUIStore } from '../stores/calendar-ui-store'
import { useEventSourcesStore } from '../stores/event-sources-store'
import { useCalendars } from './use-calendars'

const DAY = 86_400_000
// The most values of one list of a subscription
const MOST_VALUES = 100

const groupsOf = (ids: string[]) =>
    Array.from({ length: Math.ceil(ids.length / MOST_VALUES) }, (_, i) =>
        ids.slice(i * MOST_VALUES, (i + 1) * MOST_VALUES)
    )

/** The events of the visible calendars that can have an instance in `range`. */
function useRowsOfCalendars(ids: string[], range: DateRange) {
    const events = usePackage('calendar').collection(schema.events)
    // One day more at each side: an all-day event is at midnight UTC
    const first = range.start.getTime() - DAY
    const last = range.end.getTime() + DAY
    const { data, isLoading, isLoadingError, isCrashed, collection } = useLiveQuery({
        queryKey: ['grid-events', ids.join(), first, last],
        query: q => {
            const [head, second, ...rest] = groupsOf(ids)
            if (!head) return null
            // With no order and no limit: the grid needs each event of its days, not a page of them. The server refuses
            // a subscription of more than 10,000 rows, and the grid says so
            return q
                .from({ event: events })
                .where(({ event }) =>
                    and(
                        second
                            ? or(
                                  inArray(event.calendar, head),
                                  inArray(event.calendar, second),
                                  ...rest.map(group => inArray(event.calendar, group))
                              )
                            : inArray(event.calendar, head),
                        lte(event.start, last),
                        or(isNull(event.recurrence_end), gte(event.recurrence_end, first))
                    )
                )
        },
    })
    const isFailed = isLoadingError || isCrashed
    // A refused first load is on the node of the query, not on that of the events
    const isTooMany =
        isFailed &&
        collection !== undefined &&
        findProblems(collection.health).some(node => node.error?.code === 'too_many_rows')
    return { rows: data, isLoading, isFailed, isTooMany }
}

/** The events that the user is invited to. */
function useInvitedRows() {
    const events = usePackage('calendar').collection(schema.events)
    const guests = usePackage('calendar').collection(schema.guests)
    const isHidden = useCalendarUIStore(s => s.hideInvitations)
    const { data, isLoadingError, isCrashed } = useMyLiveQuery(
        (q, { userId }) =>
            isHidden
                ? null
                : q
                      .from({ guest: guests })
                      .where(({ guest }) => eq(guest.user, userId))
                      .select(({ guest }) => ({
                          event: materialize(
                              q
                                  .from({ event: events })
                                  .where(({ event }) => eq(event.id, guest.event))
                                  .findOne()
                          ),
                      })),
        { queryKey: ['grid-invitations', isHidden] }
    )
    return { rows: data, isFailed: isLoadingError || isCrashed }
}

/** What the views draw in `range`: the events of the calendars, the invitations and the other sources. */
export function useGridItems(range: DateRange) {
    const calendars = useCalendars()
    const hiddenIds = useCalendarUIStore(s => s.hiddenCalendarIds)
    const hiddenSources = useCalendarUIStore(s => s.hiddenSourceKeys)
    const itemsBySource = useEventSourcesStore(s => s.itemsBySource)
    const visibleIds = useMemo(
        () => calendars.list.map(c => c.id).filter(id => !hiddenIds.includes(id)),
        [calendars.list, hiddenIds]
    )
    const own = useRowsOfCalendars(visibleIds, range)
    const invited = useInvitedRows()

    const items = useMemo(() => {
        const context = { range, clock: intlClock }
        const ofCalendars = withoutReadCopies(own.rows ?? []).flatMap(event => {
            const calendar = calendars.byId.get(event.calendar)
            return itemsOfEvent(event, {
                ...context,
                color: calendar?.color ?? '',
                calendarZone: calendar?.timezone,
            })
        })
        // An invitation in a calendar of the user shows with that calendar. Without the calendars, each would show
        const invitations = calendars.isReady ? (invited.rows ?? []) : []
        const ofInvitations = invitations.flatMap(({ event }) =>
            event && !calendars.byId.has(event.calendar)
                ? itemsOfEvent(event, { ...context, color: INVITATION_COLOR })
                : []
        )
        const ofSources = Object.entries(itemsBySource).flatMap(
            ([key, found]: [string, GridItem[]]) =>
                hiddenSources.includes(key)
                    ? []
                    : found.filter(i => i.start <= range.end && i.end >= range.start)
        )
        return [...ofCalendars, ...ofInvitations, ...ofSources].sort(byStart)
    }, [own.rows, calendars, invited.rows, itemsBySource, hiddenSources, range])

    return {
        items,
        // Calendars that failed never get ready
        isLoading: (!calendars.isReady && !calendars.isFailed) || own.isLoading,
        isCalendarsFailed: calendars.isFailed,
        isInvitationsFailed: invited.isFailed,
        isFailed: own.isFailed,
        isTooMany: own.isTooMany,
    }
}
