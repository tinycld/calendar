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
import { writeError } from '../lib/write-error'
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
    // An admin of the organization reads each row, and does not get a guest who has the level `none`. Another user
    // reads only the own row, and gets each guest
    const { data: rows } = useLiveQuery({
        queryKey: ['calendar-guest-access'],
        query: q => q.from({ row: accessRows }).where(({ row }) => eq(row.pkg, 'calendar')),
    })
    const guests = new Set(persons.filter(person => person.isGuest).map(person => person.id))
    const { control, handleSubmit, setError, setValue, getValues } = useForm<AddMemberValues>({
        resolver: zodResolver(addMemberSchema(guests)),
        defaultValues: addMemberDefaults,
    })
    const query = useWatch({ control, name: 'query' })
    const chosenUser = useWatch({ control, name: 'user' })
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
        onError: error =>
            handleMutationErrorsWithForm({
                setError,
                getValues,
                collection: 'calendar/members',
            })(writeError(error, 'add this person')),
    })

    const found = memberCandidates(persons, {
        taken,
        guestAccess: new Map(rows?.map(row => [row.user, row.access])),
        query,
    })
    const shown = found.slice(0, SHOWN)
    const save = handleSubmit(({ user, role }) => {
        if (!add.isPending) add.mutate({ user, role })
    })
    // Only a person on the screen gets access: a search or the end of the list can hide the chosen one
    const submit = () => {
        const chosen = getValues('user')
        if (chosen && !shown.some(person => person.id === chosen)) setValue('user', '')
        void save()
    }
    // "Manager" is not offered for a guest, so a choice of it from before does not stay
    const choose = (id: string) => {
        setValue('user', id, { shouldDirty: true, shouldValidate: false })
        if (guests.has(id) && getValues('role') === 'manager') setValue('role', 'viewer')
    }

    return {
        control,
        candidates: shown,
        isGuestChosen: guests.has(chosenUser),
        choose,
        hasMore: found.length > SHOWN,
        isReady,
        isError,
        retry,
        isAdding: add.isPending,
        submit,
    }
}
