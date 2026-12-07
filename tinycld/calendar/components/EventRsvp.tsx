import { useAuth } from '@tinycld/core/lib/auth'
import { errorToString } from '@tinycld/core/lib/errors'
import { useMutation } from '@tinycld/core/lib/mutations'
import { pb, useStore } from '@tinycld/core/lib/pocketbase'
import { acceptServerRow } from '@tinycld/core/lib/server-rows'
import { useServerActionState } from '@tinycld/core/lib/use-writes-available'
import { Pressable, Text, View } from 'react-native'
import { findGuest, RSVP_CHOICES, type RsvpAnswer } from '../lib/guests'
import { parseEventId } from '../lib/recurrence'
import type { CalendarEvents, EventGuest } from '../types'

/**
 * "Going?" with Yes / No / Maybe, for any signed-in user on the event's guest
 * list — also one who is only a viewer of the event's calendar, or not a
 * member of it at all. For a recurring event the answer is for the series.
 *
 * Not for an event a subscription imported: the next sync of the feed
 * overwrites its guest list, so an answer would not last.
 */
export function EventRsvp({ event }: { event: CalendarEvents }) {
    const { myGuest, answer, isPending, error } = useEventRsvp(event)
    if (!myGuest || event.from_subscription) return null

    return (
        <View className="mb-2 pl-0.5 gap-1.5" testID="event-rsvp">
            <View className="flex-row items-center gap-2">
                <Text className="text-foreground" style={{ fontSize: 14, fontWeight: '500' }}>
                    Going?
                </Text>
                <View
                    className="flex-row items-center gap-2"
                    accessibilityRole="radiogroup"
                    accessibilityLabel="Going?"
                >
                    {RSVP_CHOICES.map(choice => (
                        <RsvpChoice
                            key={choice.value}
                            label={choice.label}
                            isSelected={myGuest.rsvp === choice.value}
                            isDisabled={isPending}
                            onPress={() => answer(choice.answer, choice.value)}
                        />
                    ))}
                </View>
            </View>
            <RsvpError message={error} />
        </View>
    )
}

function useEventRsvp(event: CalendarEvents) {
    const { user } = useAuth()
    const [eventsCollection] = useStore('calendar_events')
    const myGuest = findGuest(event.guests, user.email)
    const { baseId } = parseEventId(event.id)

    // Not a collection update: a guest who is a viewer or not a member of the
    // calendar may not write the event, and the guest list is one JSON column
    // that two guests answering at once would overwrite. The route changes
    // only the caller's own entry, in one transaction; it sends no
    // notification. The returned list lands in the store at once, ahead of
    // the realtime echo.
    const rsvp = useMutation({
        mutationFn: async (answer: RsvpAnswer) => {
            const guests = await pb.send<EventGuest[]>(`/api/calendar/events/${baseId}/rsvp`, {
                method: 'POST',
                body: { answer },
            })
            const stored = eventsCollection.get(baseId)
            if (stored) {
                await acceptServerRow(eventsCollection, { ...stored, guests }, 'calendar.rsvp')
            }
        },
    })

    const answer = (value: RsvpAnswer, stored: EventGuest['rsvp']) => {
        if (stored === myGuest?.rsvp) return
        rsvp.mutate(value)
    }
    const error = rsvp.error ? errorToString(rsvp.error, 'Could not save your answer') : ''
    return { myGuest, answer, isPending: rsvp.isPending, error }
}

function RsvpChoice({
    label,
    isSelected,
    isDisabled,
    onPress,
}: {
    label: string
    isSelected: boolean
    isDisabled: boolean
    onPress: () => void
}) {
    const action = useServerActionState({ isDisabled })
    const chipClass = isSelected
        ? 'px-3 py-1 rounded-full bg-primary'
        : 'px-3 py-1 rounded-full border border-border'
    const textClass = isSelected ? 'text-primary-foreground' : 'text-foreground'
    return (
        <Pressable
            onPress={onPress}
            disabled={action.isDisabled}
            accessibilityRole="radio"
            accessibilityState={{ checked: isSelected, disabled: action.isDisabled }}
            // react-native-web does not turn accessibilityState.checked into
            // aria-checked, so on web the answer was only a colour. Native
            // reads accessibilityState; web reads these (as core's ButtonGroup does).
            aria-checked={isSelected}
            aria-disabled={action.isDisabled}
            accessibilityHint={action.accessibilityHint}
            accessibilityLabel={label}
            className={chipClass}
            style={{ opacity: action.isDisabled ? 0.6 : 1 }}
        >
            <Text className={textClass} style={{ fontSize: 13 }}>
                {label}
            </Text>
        </Pressable>
    )
}

function RsvpError({ message }: { message: string }) {
    if (!message) return null
    return (
        <Text className="text-danger" style={{ fontSize: 12 }}>
            {message}
        </Text>
    )
}
