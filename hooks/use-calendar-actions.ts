import type { Connection } from '@ferrobase/client'
import { useFerrobase, usePackage } from '@ferrobase/client/react'
import { errorToString, isCancelled, isSessionEnd } from '@tinycld/core/client/lib/errors'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import { UserError } from '@tinycld/core/client/lib/user-error'
import { useState } from 'react'
import type { Rpc } from '../ferrobase-rpc'
import type { Role } from '../lib/roles'
import { showFailure } from '../lib/show-write-error'
import { writeError } from '../lib/write-error'
import schema from '../schema'
import { DELETE_CALENDAR, type DeletedCalendar } from './use-deleting-calendars'

/** The text of a delete can come on another page, so it names the calendar. */
const showDeleteFailure = (error: unknown, { name }: DeletedCalendar) => {
    const isSilent = isSessionEnd(error) || isCancelled(error)
    const text = () => errorToString(writeError(error, 'delete it'))
    const named = isSilent ? error : new UserError(`Delete of the calendar "${name}": ${text()}`)
    showFailure('delete calendar', 'delete it')(named)
}

/**
 * The writes of the settings of a calendar. A failure shows a message. They are of the page and not of a dialog:
 * `isRemoved` must be set also when the calendar left the screen before the answer.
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
        onError: showFailure('change role', 'change the access of this person'),
    })
    const removeMember = useMutation({
        mutationFn: function* (membership: string) {
            yield members.delete(membership)
        },
        onError: showFailure('remove member', 'remove this person'),
    })
    const leave = useMutation({
        mutationFn: function* (membership: string) {
            yield members.delete(membership)
        },
        onSuccess: onRemoved,
        onError: showFailure('leave calendar', 'leave this calendar'),
    })
    const give = useMutation({
        mutationFn: (user: string) => connection.call('calendar.giveCalendar', { calendar, user }),
        onError: showFailure('give calendar', 'give this calendar away'),
    })
    const remove = useMutation({
        mutationKey: [DELETE_CALENDAR],
        mutationFn: ({ calendar }: DeletedCalendar) =>
            connection.call('calendar.deleteCalendar', { calendar }),
        // A large calendar stays for a time, and the page says that it goes
        onSuccess: ({ state }) => {
            if (state === 'deleted') onRemoved()
        },
        onError: showDeleteFailure,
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
