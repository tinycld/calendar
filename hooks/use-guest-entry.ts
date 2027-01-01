import { newId } from '@ferrobase/client'
import { useForm, useWatch, zodResolver } from '@tinycld/core/client/ui/form'
import type { GuestDraft } from '../lib/event-schema'
import { addGuestSchema, notStored } from '../lib/guests'

interface GuestEntryArgs {
    stored: { id: string; email: string }[]
    added: GuestDraft[]
    removed: string[]
    onAdd: (guest: GuestDraft) => void
}

/** The field "Add guests". It is a form of its own, and Save of the event asks it for a guest who is typed in it. */
export function useGuestEntry({ stored, added, removed, onAdd }: GuestEntryArgs) {
    const shown = [...stored.filter(g => !removed.includes(g.id)), ...notStored(added, stored)]
    const taken = shown.map(guest => guest.email)
    const { control, handleSubmit, reset } = useForm({
        resolver: zodResolver(addGuestSchema(taken)),
        defaultValues: { email: '' },
        // A name is typed here to find a person, so only a submit judges the text. `handleSubmit` marks the form as
        // submitted after its callback, so the `reset` there does not stop the check of each key
        reValidateMode: 'onSubmit',
    })
    const text = useWatch({ control, name: 'email' })

    const add = (guest: Omit<GuestDraft, 'id'>) => {
        const draft = { id: newId(), ...guest }
        onAdd(draft)
        reset({ email: '' })
        return draft
    }
    // A typed address sends no account, also when it is one of a person: the server links a verified address
    const submit = async () => {
        let draft: GuestDraft | undefined
        await handleSubmit(({ email }) => {
            draft = add({ email, name: '', user: null })
        })()
        return draft
    }

    return {
        control,
        text,
        shown,
        taken,
        add,
        /** True while the field has a text: a change of the form that a leave or a lost right must not drop */
        isTyped: text.trim() !== '',
        isStored: (id: string) => stored.some(guest => guest.id === id),
        submit: () => void submit(),
        /**
         * For a save of the event: the typed guest, who is then on the list. `undefined` for an empty field, and
         * `false` for a text that is no guest, which the field then says.
         */
        take: async () => (text.trim() === '' ? undefined : ((await submit()) ?? false)),
    }
}

export type GuestEntry = ReturnType<typeof useGuestEntry>
