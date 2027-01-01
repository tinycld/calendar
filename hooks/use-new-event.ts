import { usePackage } from '@ferrobase/client/react'
import { handleMutationErrorsWithForm } from '@tinycld/core/client/lib/errors'
import { atomic, useMutation } from '@tinycld/core/client/lib/mutations'
import { saveNewRecord, useNewRecordId } from '@tinycld/core/client/lib/new-record'
import { useForm, zodResolver } from '@tinycld/core/client/ui/form'
import { useState } from 'react'
import { deviceZone } from '../lib/device-zone'
import { columnsOf, newValues, storedTimes } from '../lib/event-form-seed'
import { type EventFormValues, eventSchema } from '../lib/event-schema'
import { writeError } from '../lib/write-error'
import { EVENT_ACTIONS, writeTimeoutError } from '../lib/write-timeout'
import schema from '../schema'

/** The state of a form that makes an event: the full form, and quick create. */
export function useNewEvent({
    calendar,
    start,
    title,
    onSaved,
}: {
    calendar: string
    start: Date
    title: string
    onSaved: () => void
}) {
    const events = usePackage('calendar').collection(schema.events)
    const guests = usePackage('calendar').collection(schema.guests)
    const record = useNewRecordId()
    // A form can open before the user has a calendar to write in, and `defaultValues` is read one time. `values` gives
    // the form the calendar that comes later, and keeps what the user typed
    const [hadCalendar] = useState(calendar !== '')
    const defaults = newValues({ calendar, start, title })
    const form = useForm<EventFormValues>({
        mode: 'onChange',
        resolver: zodResolver(eventSchema),
        defaultValues: defaults,
        values: hadCalendar || !calendar ? undefined : defaults,
        resetOptions: { keepDirtyValues: true },
    })

    const showError = handleMutationErrorsWithForm({
        setError: form.setError,
        getValues: form.getValues,
        rootMessage: true,
        operation: 'create event',
        collection: 'calendar/events',
    })
    const create = useMutation({
        mutationFn: async (values: EventFormValues) => {
            const columns = {
                ...columnsOf(values, values),
                ...storedTimes(values),
                calendar: values.calendar,
                title: values.title,
                all_day: values.all_day,
                visibility: values.visibility,
            }
            const rows = values.added.map(guest => ({
                ...guest,
                role: 'attendee' as const,
                answer: 'pending' as const,
            }))
            await saveNewRecord(events, record, {
                values: { ...columns, guests: rows },
                rows: {
                    guests: {
                        collection: guests,
                        parent: 'event',
                        position: null,
                        added: { calendar: values.calendar },
                    },
                },
                insert: id =>
                    atomic(() => {
                        events.insert({
                            id,
                            ...columns,
                            timezone: deviceZone(),
                            ical_uid: `urn:uuid:${crypto.randomUUID()}`,
                        })
                        for (const row of rows) {
                            guests.insert({ ...row, event: id, calendar: values.calendar })
                        }
                    }),
                change: (id, changed) =>
                    events.update(id, draft => {
                        const { guests: _, ...eventColumns } = changed
                        Object.assign(draft, eventColumns)
                    }),
            })
        },
        onError: (error, values) =>
            showError(
                writeError(
                    writeTimeoutError(error, 'create', values.added.length),
                    EVENT_ACTIONS.create
                )
            ),
    })

    // Also after the success, until the form is gone: a second press would make a second event
    const isSaving = create.isPending || create.isSuccess
    const onSave = form.handleSubmit(values => {
        if (!isSaving) create.mutate(values, { onSuccess: onSaved })
    })

    return { form, isSaving, isSaved: create.isSuccess, onSave: () => void onSave() }
}
