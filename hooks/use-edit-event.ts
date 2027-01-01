import { usePackage } from '@ferrobase/client/react'
import { atomic, useMutation } from '@tinycld/core/client/lib/mutations'
import { useRecord } from '@tinycld/core/client/lib/use-record'
import { useLiveForm } from '@tinycld/core/client/ui/forms'
import { useState } from 'react'
import { columnsOf, valuesOf } from '../lib/event-form-seed'
import { type EventFormValues, eventSchema, type GuestDraft } from '../lib/event-schema'
import { notStored } from '../lib/guests'
import { writeError } from '../lib/write-error'
import { EVENT_ACTIONS, guestsOfChange, writeTimeoutError } from '../lib/write-timeout'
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
    const { guests: stored, isFailed: isGuestsFailed } = useEventGuests(id)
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
        mutationFn: ({ changes, values, added, removed }: SaveInput) =>
            atomic(() => {
                const columns = columnsOf(changes, values)
                if (Object.keys(columns).length > 0) {
                    events.update(id, draft => {
                        Object.assign(draft, columns)
                    })
                }
                // The removals first: an added guest can have the address of a removed one, which one event has once
                for (const guestId of removed) {
                    if (guests.has(guestId)) guests.delete(guestId)
                }
                // Not a guest that a save with a lost answer stored already
                for (const guest of added.filter(draft => !guests.has(draft.id))) {
                    guests.insert({
                        ...guest,
                        event: id,
                        calendar: values.calendar,
                        role: 'attendee',
                        answer: 'pending',
                    })
                }
            }),
        onSuccess: (_saved, { changes }) => {
            live.markSaved(changes)
            onSaved()
        },
        onError: (error, { changes, guestCount }) =>
            live.onError(
                writeError(writeTimeoutError(error, 'change', guestCount), EVENT_ACTIONS.change),
                changes
            ),
    })
    const hasGuestChanges = guestChanges.added.length + guestChanges.removed.length > 0

    // `typed` is the guest of the field "Add guests", which the state of this render does not have yet
    const onSave = async (typed?: GuestDraft) => {
        const changes = await live.changes()
        if (!changes) return
        const added = typed ? [...guestChanges.added, typed] : guestChanges.added
        const { removed } = guestChanges
        if (Object.keys(changes).length === 0 && added.length + removed.length === 0) {
            onSaved()
            return
        }
        const touchesAll = 'visibility' in changes || 'calendar' in changes
        save.mutate({
            changes,
            values: { ...live.form.getValues(), ...changes },
            added,
            removed,
            // The rows that the write goes over, for the text of a write that does not end in time. Null: not known
            guestCount:
                isGuestsFailed && touchesAll
                    ? null
                    : guestsOfChange({
                          stored: stored.length,
                          added: notStored(added, stored).length,
                          removed: removed.length,
                          touchesAll,
                      }),
        })
    }

    return {
        event,
        stored,
        isGuestsFailed,
        isLoading,
        form: live.form,
        isDirty: live.isDirty || hasGuestChanges,
        isSaving: save.isPending || live.isReading,
        isSaved: save.isSuccess,
        onSave: (typed?: GuestDraft) => void onSave(typed),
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
    added: GuestDraft[]
    removed: string[]
    guestCount: number | null
}
