import { usePackage } from '@ferrobase/client/react'
import { atomic, useMutation } from '@tinycld/core/client/lib/mutations'
import { useRecord } from '@tinycld/core/client/lib/use-record'
import { useLiveForm } from '@tinycld/core/client/ui/forms'
import { useState } from 'react'
import { columnsOf, valuesOf } from '../lib/event-form-seed'
import { type EventFormValues, eventSchema, type GuestDraft } from '../lib/event-schema'
import schema from '../schema'
import { useEventGuests } from './use-event-guests'

const NO_CHANGES: { added: GuestDraft[]; removed: string[] } = { added: [], removed: [] }

/** One event, live, and the state of the form that changes it and its guest list. */
export function useEditEvent(id: string, onSaved: () => void) {
    const events = usePackage('calendar').collection(schema.events)
    const guests = usePackage('calendar').collection(schema.guests)
    const { record, isLoading } = useRecord(events, id)
    // A busy copy is a stand-in of the server, with no page
    const event = record?.is_busy_copy ? undefined : record
    const stored = useEventGuests(id)
    // Not values of the live form: no row has them, so each change of the event would look like one of another person
    const [guestChanges, setGuestChanges] = useState(NO_CHANGES)

    const live = useLiveForm({
        schema: eventSchema,
        name: id,
        values: event && valuesOf(event),
        collection: 'calendar/events',
        rootMessage: true,
    })

    const save = useMutation({
        mutationFn: ({ changes, values }: SaveInput) =>
            atomic(() => {
                const columns = columnsOf(changes, values)
                if (Object.keys(columns).length > 0) {
                    events.update(id, draft => {
                        Object.assign(draft, columns)
                    })
                }
                for (const guest of guestChanges.added) {
                    guests.insert({
                        ...guest,
                        event: id,
                        calendar: values.calendar,
                        role: 'attendee',
                        answer: 'pending',
                    })
                }
                for (const guestId of guestChanges.removed) {
                    if (guests.has(guestId)) guests.delete(guestId)
                }
            }),
        onSuccess: (_saved, { changes }) => {
            live.markSaved(changes)
            onSaved()
        },
        onError: (error, { changes }) => live.onError(error, changes),
    })
    const hasGuestChanges = guestChanges.added.length + guestChanges.removed.length > 0

    const onSave = async () => {
        const changes = await live.changes()
        if (!changes) return
        if (Object.keys(changes).length === 0 && !hasGuestChanges) {
            onSaved()
            return
        }
        save.mutate({ changes, values: { ...live.form.getValues(), ...changes } })
    }

    return {
        event,
        stored,
        isLoading,
        form: live.form,
        isDirty: live.isDirty || hasGuestChanges,
        isSaving: save.isPending || live.isReading,
        isSaved: save.isSuccess,
        onSave: () => void onSave(),
        guestChanges,
        addGuest: (guest: GuestDraft) =>
            setGuestChanges(now => ({ ...now, added: [...now.added, guest] })),
        removeAdded: (guestId: string) =>
            setGuestChanges(now => ({
                ...now,
                added: now.added.filter(guest => guest.id !== guestId),
            })),
        removeStored: (guestId: string) =>
            setGuestChanges(now => ({ ...now, removed: [...now.removed, guestId] })),
    }
}

interface SaveInput {
    changes: Partial<EventFormValues>
    values: EventFormValues
}
