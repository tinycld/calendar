import { usePackage } from '@ferrobase/client/react'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import { showFailure } from '../lib/show-write-error'
import schema from '../schema'
import type { CalendarRow } from './use-calendars'

/** The owner changes the colour of the calendar, and a member the own colour of it. */
export function useColorChange() {
    const calendars = usePackage('calendar').collection(schema.calendars)
    const members = usePackage('calendar').collection(schema.members)
    const { mutate } = useMutation({
        mutationFn: function* ({ calendar, color }: { calendar: CalendarRow; color: string }) {
            if (calendar.membershipId) {
                yield members.update(calendar.membershipId, draft => {
                    draft.color = color
                })
                return
            }
            yield calendars.update(calendar.id, draft => {
                draft.color = color
            })
        },
        onError: showFailure('change color', 'change the color'),
    })
    return (calendar: CalendarRow, color: string) => mutate({ calendar, color })
}
