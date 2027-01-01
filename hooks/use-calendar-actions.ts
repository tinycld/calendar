import type { Connection } from '@ferrobase/client'
import { useFerrobase, usePackage } from '@ferrobase/client/react'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import { useState } from 'react'
import type { Rpc } from '../ferrobase-rpc'
import type { Role } from '../lib/roles'
import { showFailure } from '../lib/show-write-error'
import schema from '../schema'

/**
 * The writes of the settings of a calendar. A failure shows a message with the text of the server. They are of the page
 * and not of a dialog: `isRemoved` must be set also when the calendar left the screen before the answer.
 */
export function useCalendarActions(calendar: string) {
    const connection = useFerrobase().connection as Connection<Rpc>
    const members = usePackage('calendar').collection(schema.members)
    // The user has the calendar no more, so the page goes back
    const [isRemoved, setIsRemoved] = useState(false)
    const onRemoved = () => setIsRemoved(true)

    const changeRole = useMutation({
        mutationFn: function* ({ membership, role }: { membership: string; role: Role }) {
            yield members.update(membership, draft => {
                draft.role = role
            })
        },
        onError: showFailure('change role'),
    })
    const removeMember = useMutation({
        mutationFn: function* (membership: string) {
            yield members.delete(membership)
        },
        onError: showFailure('remove member'),
    })
    const leave = useMutation({
        mutationFn: function* (membership: string) {
            yield members.delete(membership)
        },
        onSuccess: onRemoved,
        onError: showFailure('leave calendar'),
    })
    const give = useMutation({
        mutationFn: (user: string) => connection.call('calendar.giveCalendar', { calendar, user }),
        onError: showFailure('give calendar'),
    })
    const remove = useMutation({
        mutationFn: () => connection.call('calendar.deleteCalendar', { calendar }),
        // A large calendar stays for a time, and the page says that it goes
        onSuccess: ({ state }) => {
            if (state === 'deleted') onRemoved()
        },
        onError: showFailure('delete calendar'),
    })

    return {
        isRemoved,
        changeRole: changeRole.mutate,
        removeMember: removeMember.mutate,
        leave: leave.mutate,
        isLeaving: leave.isPending,
        give: give.mutate,
        isGiving: give.isPending,
        remove: remove.mutate,
        isRemoving: remove.isPending,
    }
}

export type CalendarActions = ReturnType<typeof useCalendarActions>
