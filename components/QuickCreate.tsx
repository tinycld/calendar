import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { DIALOG_SUBMIT_SHORTCUT, Dialog } from '@tinycld/core/client/ui/dialog'
import {
    type FieldErrors,
    FormErrorSummary,
    TextInput,
    useFormErrors,
    useWatch,
} from '@tinycld/core/client/ui/form'
import { Text } from 'react-native'
import { useCalendarRights } from '../hooks/use-calendar-rights'
import { useNewEvent } from '../hooks/use-new-event'
import { openNewEvent } from '../lib/event-href'
import type { EventFormValues } from '../lib/event-schema'
import { longDayOf, timeOf } from '../lib/view-dates'
import { useEventDraftStore } from '../stores/event-draft-store'

const HOUR = 3_600_000

/** A title for a new event at the slot that the user pressed. */
export function QuickCreate() {
    const start = useEventDraftStore(s => s.quickStart)
    const close = useEventDraftStore(s => s.closeQuick)
    const rights = useCalendarRights()
    const calendar = rights.writable[0]

    return (
        <Dialog isOpen={start !== null} onClose={close} title="New Event" size="sm">
            <Content
                start={start}
                calendar={calendar?.id}
                isReady={rights.isReady}
                onClose={close}
            />
        </Dialog>
    )
}

function Content({
    start,
    calendar,
    isReady,
    onClose,
}: {
    start: number | null
    calendar: string | undefined
    isReady: boolean
    onClose: () => void
}) {
    if (start === null || !isReady) return null
    if (!calendar) {
        return (
            <>
                <Dialog.Body>
                    <Text className="text-sm text-foreground">
                        Create a calendar before adding events.
                    </Text>
                </Dialog.Body>
                <Dialog.Footer>
                    <Dialog.CancelButton onPress={onClose} label="Close" />
                </Dialog.Footer>
            </>
        )
    }
    // A new form for another slot
    return <QuickForm key={start} start={new Date(start)} calendar={calendar} onClose={onClose} />
}

function QuickForm({
    start,
    calendar,
    onClose,
}: {
    start: Date
    calendar: string
    onClose: () => void
}) {
    const event = useNewEvent({ calendar, start, title: '', onSaved: onClose })
    const { control } = event.form
    const title = useWatch({ control, name: 'title' })
    const { root } = useFormErrors({ control })
    const refusal: FieldErrors<EventFormValues> = { root }
    const end = new Date(start.getTime() + HOUR)
    const more = () => {
        onClose()
        openNewEvent({ start: start.getTime(), title })
    }

    return (
        <>
            <Dialog.Body>
                <FormErrorSummary errors={refusal} title={null} variant="destructive" isEnabled />
                <TextInput
                    control={control}
                    name="title"
                    label="Title"
                    placeholder="Add title"
                    autoFocus
                    onSubmitEditing={event.onSave}
                />
                <Text className="text-sm text-muted-foreground">
                    {`${longDayOf(start)} · ${timeOf(start)} – ${timeOf(end)}`}
                </Text>
            </Dialog.Body>
            <Dialog.Footer>
                <Button variant="ghost" size="sm" onPress={more}>
                    <ButtonText>More options</ButtonText>
                </Button>
                <Dialog.CancelButton onPress={onClose} />
                <Dialog.ActionButton
                    label="Save"
                    onPress={event.onSave}
                    isDisabled={event.isSaving}
                    shortcut={DIALOG_SUBMIT_SHORTCUT}
                />
            </Dialog.Footer>
        </>
    )
}
