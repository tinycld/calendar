import { usePackage } from '@ferrobase/client/react'
import { eq } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import { handleMutationErrorsWithForm } from '@tinycld/core/client/lib/errors'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import { saveNewRecord, useNewRecordId } from '@tinycld/core/client/lib/new-record'
import { usePersons } from '@tinycld/core/client/lib/use-persons'
import { useForm, useWatch, zodResolver } from '@tinycld/core/client/ui/form'
import coreSchema from '@tinycld/core/schema'
import { type AddMemberValues, addMemberDefaults, addMemberSchema } from '../lib/add-member-schema'
import { memberCandidates } from '../lib/member-candidates'
import schema from '../schema'

const SHOWN = 20

interface AddMember {
    calendar: string
    /** The owner and the members */
    taken: ReadonlySet<string>
    onAdded: () => void
}

export function useAddMember({ calendar, taken, onAdded }: AddMember) {
    const members = usePackage('calendar').collection(schema.members)
    const accessRows = usePackage('core').collection(coreSchema.org_pkg_access)
    const { persons, isReady, isError, retry } = usePersons()
    // An owner or an admin of the organization reads each row. Another user reads only the own one, so for them no
    // guest is offered
    const { data: rows } = useLiveQuery({
        queryKey: ['calendar-guest-access'],
        query: q => q.from({ row: accessRows }).where(({ row }) => eq(row.pkg, 'calendar')),
    })
    const { control, handleSubmit, setError, getValues } = useForm<AddMemberValues>({
        resolver: zodResolver(addMemberSchema),
        defaultValues: addMemberDefaults,
    })
    const query = useWatch({ control, name: 'query' })
    const record = useNewRecordId()
    const add = useMutation({
        mutationFn: ({ user, role }: Pick<AddMemberValues, 'user' | 'role'>) =>
            saveNewRecord(members, record, {
                values: { user, role },
                insert: id => members.insert({ id, calendar, user, role }),
                change: (id, changed) =>
                    members.update(id, draft => {
                        Object.assign(draft, changed)
                    }),
            }),
        onSuccess: onAdded,
        onError: handleMutationErrorsWithForm({
            setError,
            getValues,
            collection: 'calendar/members',
        }),
    })

    const found = memberCandidates(persons, {
        taken,
        guestAccess: new Map(rows?.map(row => [row.user, row.access])),
        query,
    })
    const submit = handleSubmit(({ user, role }) => {
        if (!add.isPending) add.mutate({ user, role })
    })

    return {
        control,
        candidates: found.slice(0, SHOWN),
        hasMore: found.length > SHOWN,
        isReady,
        isError,
        retry,
        isAdding: add.isPending,
        submit: () => void submit(),
    }
}
