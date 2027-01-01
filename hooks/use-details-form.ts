import { usePackage } from '@ferrobase/client/react'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import { useRecord } from '@tinycld/core/client/lib/use-record'
import { useLiveForm } from '@tinycld/core/client/ui/forms'
import { type DetailsValues, detailsSchema } from '../lib/details-schema'
import { timeoutError } from '../lib/write-timeout'
import schema from '../schema'

/** The name, the description and the colour of a calendar, over the live row. */
export function useDetailsForm(id: string) {
    const calendars = usePackage('calendar').collection(schema.calendars)
    // The stored row: the list of the sidebar has the colour of the user in the place of the one of the calendar
    const { record } = useRecord(calendars, id)
    const live = useLiveForm<DetailsValues>({
        schema: detailsSchema,
        name: id,
        values: record && {
            name: record.name,
            description: record.description ?? '',
            color: record.color ?? '',
        },
        collection: 'calendar/calendars',
        rootMessage: true,
    })
    const save = useMutation({
        mutationFn: (changes: Partial<DetailsValues>) =>
            calendars.update(id, draft => {
                Object.assign(draft, changes)
            }),
        onSuccess: (_saved, changes) => live.markSaved(changes),
        onError: (error, changes) => live.onError(timeoutError(error), changes),
    })
    const isSaving = save.isPending || live.isReading
    const onSave = async () => {
        if (isSaving || !live.isDirty) return
        const changes = await live.changes()
        if (changes) save.mutate(changes)
    }

    return {
        control: live.form.control,
        refusal: live.form.formState.errors.root?.message,
        description: record?.description ?? '',
        isDirty: live.isDirty,
        isSaving,
        // Until the next change
        isSaved: save.isSuccess && !live.isDirty,
        save: () => void onSave(),
    }
}
