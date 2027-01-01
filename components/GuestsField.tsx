import { ContactSuggestions } from '@tinycld/core/client/components/ContactSuggestions'
import { usePersons } from '@tinycld/core/client/lib/use-persons'
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { TextInput } from '@tinycld/core/client/ui/form'
import { View } from 'react-native'
import type { GuestEntry } from '../hooks/use-guest-entry'
import { type Suggestion, suggestionsOf } from '../lib/guests'
import { GuestRows } from './GuestRows'
import { GuestsFailed } from './GuestsFailed'

interface GuestsFieldProps {
    entry: GuestEntry
    added: { id: string }[]
    onRemoveAdded: (id: string) => void
    onRemoveStored: (id: string) => void
    /** True when the stored guests did not load */
    isFailed?: boolean
}

/** The guest list of the event form, with the field that adds to it. */
export function GuestsField(props: GuestsFieldProps) {
    const { entry, added, onRemoveAdded, onRemoveStored, isFailed = false } = props
    // A guest of the form that is stored already is in both lists, and its row is the stored one
    const remove = (id: string) => {
        if (added.some(guest => guest.id === id)) onRemoveAdded(id)
        if (entry.isStored(id)) onRemoveStored(id)
    }

    // With the stored guests not known, an added one can be a second time one of them, so there is no field and no list
    if (isFailed) return <GuestsFailed isVisible />
    return (
        <View className="gap-2">
            <AddGuest entry={entry} />
            <GuestRows guests={entry.shown} onRemove={remove} />
        </View>
    )
}

function AddGuest({ entry }: { entry: GuestEntry }) {
    const { control, text, taken, add, submit } = entry
    const { persons } = usePersons({ isEnabled: text.trim() !== '' })

    return (
        <View>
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
                // Beside the input itself, so that an error below the field does not move it
                addon={
                    <Button variant="outline" onPress={() => void submit()}>
                        <ButtonText>Add</ButtonText>
                    </Button>
                }
            />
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
