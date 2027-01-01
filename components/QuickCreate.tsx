import { DIALOG_SUBMIT_SHORTCUT, Dialog } from '@tinycld/core/client/ui/dialog'
import {
    type FieldErrors,
    FormErrorSummary,
    TextInput,
    useFormErrors,
    useWatch,
} from '@tinycld/core/client/ui/form'
import { ShortcutButton } from '@tinycld/core/client/ui/shortcut-button'
import { Text } from 'react-native'
import { useCalendarRights } from '../hooks/use-calendar-rights'
import { useNewEvent } from '../hooks/use-new-event'
import { openNewEvent } from '../lib/event-href'
import type { EventFormValues } from '../lib/event-schema'
import { longDayOf, timeOf } from '../lib/view-dates'
import { useEventDraftStore } from '../stores/event-draft-store'

const HOUR = 3_600_000

// The focus is in the title, so the key acts there too
const MORE_SHORTCUT = { keys: '$mod+Shift+Enter', scope: 'modal', allowInInputs: true } as const

/** A title for a new event at the slot that the user pressed. */
export function QuickCreate() {
    const start = useEventDraftStore(s => s.quickStart)
    const close = useEventDraftStore(s => s.closeQuick)
    const rights = useCalendarRights()
    // None for a user who can write in no calendar: then there is nothing to offer
    const calendar = rights.isReady ? rights.writable[0] : undefined

    return (
        <Dialog
            isOpen={start !== null && calendar !== undefined}
            onClose={close}
            title="New Event"
            size="sm"
        >
            <Content start={start} calendar={calendar?.id} onClose={close} />
        </Dialog>
    )
}

function Content({
    start,
    calendar,
    onClose,
}: {
    start: number | null
    calendar: string | undefined
    onClose: () => void
}) {
    if (start === null || !calendar) return null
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
                <ShortcutButton
                    label="More options"
                    shortcut={MORE_SHORTCUT}
                    variant="ghost"
                    size="sm"
                    onPress={more}
                />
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
