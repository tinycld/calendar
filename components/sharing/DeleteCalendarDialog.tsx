import { ConfirmDialog } from '@tinycld/core/client/ui/ConfirmDialog'
import { useEventCount } from '../../hooks/use-event-count'

interface DeleteCalendarDialogProps {
    calendar: { id: string; name: string }
    isDeleting: boolean
    onConfirm: () => void
    onClose: () => void
}

/** Mounted while it is open: it counts the events only then. */
export function DeleteCalendarDialog(props: DeleteCalendarDialogProps) {
    const { calendar, isDeleting, onConfirm, onClose } = props
    const { events, isFailed } = useEventCount(calendar.id)

    return (
        <ConfirmDialog
            isOpen
            onClose={onClose}
            onConfirm={onConfirm}
            title="Delete calendar?"
            message={messageOf(calendar.name, events)}
            confirmLabel="Delete"
            // The question names the number, so it waits for it
            isSubmitting={isDeleting || (events === undefined && !isFailed)}
            isDestructive
        />
    )
}

function messageOf(name: string, events: number | undefined) {
    const what =
        events === undefined ? 'its events' : `its ${events} ${events === 1 ? 'event' : 'events'}`
    return `Delete "${name}" and ${what}? You cannot undo this.`
}
