import { usePackage } from '@ferrobase/client/react'
import { useAuth } from '@tinycld/core/client/lib/auth'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import { type Shortcut, useRegisterShortcuts } from '@tinycld/core/client/lib/shortcuts'
import { ConfirmDialog } from '@tinycld/core/client/ui/ConfirmDialog'
import { ChoiceGroup } from '@tinycld/core/client/ui/choice'
import { ShortcutButton } from '@tinycld/core/client/ui/shortcut-button'
import { Pencil, Trash2 } from 'lucide-react-native'
import { useMemo, useState } from 'react'
import { Text, View } from 'react-native'
import { useCalendarRights } from '../hooks/use-calendar-rights'
import { useEventGuests } from '../hooks/use-event-guests'
import { openEditEvent } from '../lib/event-href'
import { ANSWERS } from '../lib/guests'
import { showFailure, showWriteError } from '../lib/show-write-error'
import schema from '../schema'
import { GuestRows } from './GuestRows'
import { GuestsFailed } from './GuestsFailed'

interface EventActionsProps {
    event: { id: string; calendar: string; recurrence?: string | null; is_busy_copy: boolean }
    onClose: () => void
}

/** Edit and delete, for a user who can change the calendar of the event. */
export function EventButtons({ event, onClose }: EventActionsProps) {
    const events = usePackage('calendar').collection(schema.events)
    const rights = useCalendarRights()
    const [isAsking, setIsAsking] = useState(false)
    const { guests, isFailed } = useEventGuests(event.id)
    // Null: not known
    const guestCount = isFailed ? null : guests.length
    const remove = useMutation({
        mutationFn: function* (id: string) {
            yield events.delete(id)
        },
        onError: showWriteError('delete', guestCount),
    })
    if (event.is_busy_copy || !rights.writes(event.calendar)) return null

    const isSeries = Boolean(event.recurrence)
    const edit = () => {
        onClose()
        openEditEvent(event.id)
    }
    const confirm = () => {
        onClose()
        remove.mutate(event.id)
    }

    return (
        <View className="flex-row gap-2">
            <ShortcutButton
                label="Edit event"
                shortcut={{ keys: 'e', scope: 'modal' }}
                icon={Pencil}
                variant="outline"
                size="sm"
                onPress={edit}
            />
            <ShortcutButton
                label="Delete event"
                shortcut={{ keys: 'Delete', scope: 'modal' }}
                icon={Trash2}
                variant="outline"
                size="sm"
                serverAction
                onPress={() => setIsAsking(true)}
            />
            <ConfirmDialog
                isOpen={isAsking}
                onClose={() => setIsAsking(false)}
                onConfirm={confirm}
                title={isSeries ? 'Delete the whole series?' : 'Delete event?'}
                message={
                    isSeries
                        ? 'This event repeats. The app deletes the whole series.'
                        : 'This cannot be undone.'
                }
                confirmLabel="Delete"
                isDestructive
            />
        </View>
    )
}

/** The guests of the event, and the answer of the user when the user is one of them. */
export function EventGuests({ event }: Pick<EventActionsProps, 'event'>) {
    const { user } = useAuth()
    const rights = useCalendarRights()
    const { guests: stored, isFailed } = useEventGuests(event.id)
    const own = stored.find(guest => guest.user === user?.id)
    // The answer to an event of a feed goes to the one who sent it, and not to this app
    const isAnswered = own && !rights.byId.get(event.calendar)?.is_subscribed

    // With no rows, the app also does not know if the user can answer
    if (isFailed) {
        return (
            <View className="mt-2">
                <GuestsFailed isVisible />
            </View>
        )
    }
    if (stored.length === 0) return null
    return (
        <View className="mt-2 gap-2">
            <GuestRows guests={stored} />
            <Answers guest={isAnswered ? own : undefined} />
        </View>
    )
}

function Answers({ guest }: { guest: { id: string; answer: string } | undefined }) {
    if (!guest) return null
    return <AnswerChoice guest={guest} />
}

const ANSWER_KEYS = { accepted: 'y', declined: 'n', tentative: 'm' } as const

type Answer = (typeof ANSWERS)[number]['answer']

function AnswerChoice({ guest }: { guest: { id: string; answer: string } }) {
    const guests = usePackage('calendar').collection(schema.guests)
    const respond = useMutation({
        mutationFn: function* (answer: Answer) {
            yield guests.update(guest.id, draft => {
                draft.answer = answer
            })
        },
        onError: showFailure('answer invitation', 'answer the invitation'),
    })
    const { mutate } = respond
    const shortcuts = useMemo<Shortcut[]>(
        () =>
            ANSWERS.map(({ answer, label }) => ({
                id: `calendar.answer.${answer}`,
                keys: ANSWER_KEYS[answer],
                scope: 'modal',
                group: 'Calendar',
                description: `Going: ${label}`,
                run: () => mutate(answer),
            })),
        [mutate]
    )
    useRegisterShortcuts(shortcuts)

    const options = ANSWERS.map(({ answer, label }) => {
        const isChosen = guest.answer === answer
        return {
            value: answer,
            label,
            className: `min-h-11 min-w-16 items-center justify-center rounded-lg border px-3 ${isChosen ? 'border-primary bg-primary' : 'border-border'}`,
            content: (
                <Text
                    className={`text-sm ${isChosen ? 'text-primary-foreground' : 'text-foreground'}`}
                >
                    {`${label} (${ANSWER_KEYS[answer].toUpperCase()})`}
                </Text>
            ),
        }
    })

    return (
        <View testID="event-rsvp" className="gap-1.5">
            <Text className="text-sm font-semibold text-foreground">Going?</Text>
            <ChoiceGroup
                label="Going?"
                options={options}
                value={ANSWERS.find(a => a.answer === guest.answer)?.answer ?? null}
                onChoose={answer => mutate(answer)}
                arrowKeys="move"
                className="flex-row gap-2"
            />
        </View>
    )
}
