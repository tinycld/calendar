import { useMutationState } from '@tanstack/react-query'

export const DELETE_CALENDAR = 'calendar.delete'

export interface DeletedCalendar {
    calendar: string
    name: string
}

/**
 * The calendars whose delete waits for the answer of the server. Of the mutations of the app, so each screen knows it,
 * also one that the user opened after the press.
 */
export function useDeletingCalendars(): ReadonlySet<string> {
    const ids = useMutationState({
        filters: { mutationKey: [DELETE_CALENDAR], status: 'pending' },
        select: mutation => (mutation.state.variables as DeletedCalendar).calendar,
    })
    return new Set(ids)
}
