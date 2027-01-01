import { newId } from '@ferrobase/client'
import { ContactSuggestions } from '@tinycld/core/client/components/ContactSuggestions'
import { usePersons } from '@tinycld/core/client/lib/use-persons'
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { TextInput, useForm, useWatch, zodResolver } from '@tinycld/core/client/ui/form'
import { View } from 'react-native'
import type { GuestDraft } from '../lib/event-schema'
import { addGuestSchema, type Suggestion, suggestionsOf } from '../lib/guests'
import { GuestRows, type ShownGuest } from './GuestRows'

interface GuestsFieldProps {
    stored: ShownGuest[]
    added: GuestDraft[]
    removed: string[]
    onAdd: (guest: GuestDraft) => void
    onRemoveAdded: (id: string) => void
    onRemoveStored: (id: string) => void
}

/** The guest list of the event form, with the field that adds to it. */
export function GuestsField(props: GuestsFieldProps) {
    const { stored, added, removed, onAdd, onRemoveAdded, onRemoveStored } = props
    const shown: ShownGuest[] = [...stored.filter(g => !removed.includes(g.id)), ...added]
    const taken = shown.map(guest => guest.email)
    const remove = (id: string) =>
        added.some(guest => guest.id === id) ? onRemoveAdded(id) : onRemoveStored(id)

    return (
        <View className="gap-2">
            <AddGuest taken={taken} onAdd={onAdd} />
            <GuestRows guests={shown} onRemove={remove} />
        </View>
    )
}

function AddGuest({ taken, onAdd }: { taken: string[]; onAdd: (guest: GuestDraft) => void }) {
    const { control, handleSubmit, reset } = useForm({
        resolver: zodResolver(addGuestSchema(taken)),
        defaultValues: { email: '' },
        // A name is typed here to find a person, so only a submit judges the text. `handleSubmit` marks the form as
        // submitted after its callback, so the `reset` there does not stop the check of each key
        reValidateMode: 'onSubmit',
    })
    const text = useWatch({ control, name: 'email' })
    const { persons } = usePersons({ isEnabled: text.trim() !== '' })

    const add = (guest: Omit<GuestDraft, 'id'>) => {
        onAdd({ id: newId(), ...guest })
        reset({ email: '' })
    }
    // A typed address sends no account, also when it is one of a person: the server links a verified address
    const submit = handleSubmit(({ email }) => add({ email, name: '', user: null }))

    return (
        <View>
            <View className="flex-row items-end gap-2">
                <View className="min-w-0 flex-1">
                    <TextInput
                        control={control}
                        name="email"
                        label="Add guests"
                        placeholder="Name or email address"
                        autoCapitalize="none"
                        keyboardType="email-address"
                        testID="event-guest-input"
                        submitBehavior="submit"
                        onSubmitEditing={() => void submit()}
                    />
                </View>
                <Button variant="outline" className="mb-3" onPress={() => void submit()}>
                    <ButtonText>Add</ButtonText>
                </Button>
            </View>
            <ContactSuggestions text={text}>
                {contacts => (
                    <Suggestions
                        found={suggestionsOf(text, persons, contacts, taken)}
                        onChoose={({ email, name, user }) => add({ email, name, user })}
                    />
                )}
            </ContactSuggestions>
        </View>
    )
}

function Suggestions({
    found,
    onChoose,
}: {
    found: Suggestion[]
    onChoose: (suggestion: Suggestion) => void
}) {
    if (found.length === 0) return null
    const buttons = found.map(suggestion => (
        <Button
            key={suggestion.key}
            variant="ghost"
            className="justify-start"
            accessibilityLabel={`Invite ${suggestion.name || suggestion.email}`}
            onPress={() => onChoose(suggestion)}
        >
            <ButtonText>
                {suggestion.name ? `${suggestion.name} <${suggestion.email}>` : suggestion.email}
            </ButtonText>
        </Button>
    ))
    return <View testID="event-guest-suggestions">{buttons}</View>
}
