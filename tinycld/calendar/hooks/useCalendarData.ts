import { eq } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import { useAuth } from '@tinycld/core/lib/auth'
import { mutation, useMutation } from '@tinycld/core/lib/mutations'
import { useStore } from '@tinycld/core/lib/pocketbase'
import { useCallback, useMemo } from 'react'
import type { CalendarWithGroup } from '../types'

export interface MembershipInfo {
    id: string
    role: 'owner' | 'editor' | 'viewer'
    color: string
}

/**
 * Whether the signed-in user may add, change, or delete events on the
 * calendar: the calendar_events write rules allow owner and editor, and a
 * subscription's events are overwritten by its next sync.
 */
export function canWriteCalendar(calendar: CalendarWithGroup | undefined) {
    if (!calendar || calendar.subscription_url) return false
    return calendar.role === 'owner' || calendar.role === 'editor'
}

export function useCalendarData() {
    const { user } = useAuth()
    const [calendarsCollection] = useStore('calendar_calendars')
    const [membersCollection] = useStore('calendar_members')

    const { data: allCalendars, isLoading: calendarsLoading } = useLiveQuery(query =>
        query.from({ cal: calendarsCollection })
    )

    const userId = user.id

    const { data: memberships, isLoading: membershipsLoading } = useLiveQuery({
        query: query =>
            query.from({ mem: membersCollection }).where(({ mem }) => eq(mem.user, userId)),
    })

    const membershipByCalendar = useMemo(
        () =>
            new Map(
                (memberships ?? []).map(m => [
                    m.calendar,
                    { id: m.id, role: m.role, color: m.color } as MembershipInfo,
                ])
            ),
        [memberships]
    )

    const calendars = useMemo(
        () =>
            (allCalendars ?? []).map(cal => {
                const membership = membershipByCalendar.get(cal.id)
                const group: CalendarWithGroup['group'] = cal.subscription_url
                    ? 'subscribed'
                    : membership?.role === 'owner'
                      ? 'mine'
                      : 'other'
                return {
                    ...cal,
                    color: membership?.color || cal.color,
                    group,
                    role: membership?.role,
                } as CalendarWithGroup
            }),
        [allCalendars, membershipByCalendar]
    )

    const mineCalendars = useMemo(() => calendars.filter(c => c.group === 'mine'), [calendars])
    const otherCalendars = useMemo(() => calendars.filter(c => c.group === 'other'), [calendars])
    const subscribedCalendars = useMemo(
        () => calendars.filter(c => c.group === 'subscribed'),
        [calendars]
    )

    const calendarMap = useMemo(() => new Map(calendars.map(c => [c.id, c])), [calendars])

    const isLoading = calendarsLoading || membershipsLoading

    const colorMutation = useMutation({
        mutationFn: mutation(function* ({
            membershipId,
            color,
        }: {
            membershipId: string
            color: string
        }) {
            yield membersCollection.update(membershipId, draft => {
                draft.color = color
            })
        }),
    })

    const setCalendarColor = useCallback(
        (calendarId: string, color: string) => {
            const membership = membershipByCalendar.get(calendarId)
            if (membership) {
                colorMutation.mutate({ membershipId: membership.id, color })
            }
        },
        [membershipByCalendar, colorMutation]
    )

    return {
        calendars,
        mineCalendars,
        otherCalendars,
        subscribedCalendars,
        calendarMap,
        membershipByCalendar,
        setCalendarColor,
        isLoading,
    }
}
