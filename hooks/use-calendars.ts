import { usePackage } from '@ferrobase/client/react'
import { eq } from '@tanstack/db'
import { materialize } from '@tanstack/react-db'
import { useMyLiveQuery } from '@tinycld/core/client/lib/use-my-live-query'
import { useMemo } from 'react'
import schema from '../schema'

export type CalendarGroup = 'mine' | 'other' | 'subscribed'

/** Each calendar that the user reads, with the colour and the membership of the user. */
export function useCalendars() {
    const calendars = usePackage('calendar').collection(schema.calendars)
    const members = usePackage('calendar').collection(schema.members)
    const { data, isReady, isLoadingError, isCrashed } = useMyLiveQuery(
        (q, { userId }) =>
            q.from({ calendar: calendars }).select(({ calendar }) => ({
                ...calendar,
                membership: materialize(
                    q
                        .from({ member: members })
                        .where(({ member }) => eq(member.calendar, calendar.id))
                        .where(({ member }) => eq(member.user, userId))
                        .findOne()
                ),
                isMine: eq(calendar.owner, userId),
            })),
        { queryKey: ['calendar-list'] }
    )

    return useMemo(() => {
        const list = (data ?? [])
            .map(({ membership, isMine, ...calendar }) => {
                const other: CalendarGroup = isMine ? 'mine' : 'other'
                return {
                    ...calendar,
                    color: membership?.color || calendar.color || '',
                    membershipId: membership?.id,
                    role: membership?.role,
                    group: calendar.is_subscribed ? ('subscribed' as const) : other,
                }
            })
            .sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || a.name.localeCompare(b.name))
        const byId = new Map(list.map(c => [c.id, c]))
        return { list, byId, isReady, isFailed: isLoadingError || isCrashed }
    }, [data, isReady, isLoadingError, isCrashed])
}

export type CalendarRow = ReturnType<typeof useCalendars>['list'][number]
