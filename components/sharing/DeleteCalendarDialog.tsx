import { DIALOG_SUBMIT_SHORTCUT, Dialog } from '@tinycld/core/client/ui/dialog'
import { Text } from 'react-native'
import { useEventCount } from '../../hooks/use-event-count'

interface DeleteCalendarDialogProps {
    calendar: { id: string; name: string }
    isDeleting: boolean
    onConfirm: () => void
    onClose: () => void
}

/**
 * Mounted while it is open: it counts the events only then. Not a `ConfirmDialog`, which turns Cancel off together with
 * the action: a count that does not come would hold the user here.
 */
export function DeleteCalendarDialog(props: DeleteCalendarDialogProps) {
    const { calendar, isDeleting, onConfirm, onClose } = props
    const { events, isFailed } = useEventCount(calendar.id)
    // The question names the number, so it waits for it
    const isWaiting = events === undefined && !isFailed

    return (
        <Dialog isOpen onClose={onClose} title="Delete calendar?" hasCloseButton={false}>
            <Dialog.Body>
                <Text className="text-sm text-foreground">{messageOf(calendar.name, events)}</Text>
            </Dialog.Body>
            <Dialog.Footer>
                {/* A delete that runs goes on, so the button then says only that it closes */}
                <Dialog.CancelButton onPress={onClose} label={isDeleting ? 'Close' : 'Cancel'} />
                <Dialog.ActionButton
                    label="Delete"
                    onPress={onConfirm}
                    isDisabled={isDeleting || isWaiting}
                    isDestructive
                    shortcut={DIALOG_SUBMIT_SHORTCUT}
                />
            </Dialog.Footer>
        </Dialog>
    )
}

function messageOf(name: string, events: number | undefined) {
    const what =
        events === undefined ? 'its events' : `its ${events} ${events === 1 ? 'event' : 'events'}`
    return `Delete "${name}" and ${what}? You cannot undo this.`
}
