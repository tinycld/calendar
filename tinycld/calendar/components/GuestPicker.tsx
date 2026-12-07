import { and, eq, inArray } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import { Avatar } from '@tinycld/core/components/Avatar'
import {
    type ContactSuggestion,
    ContactSuggestionsProvider,
} from '@tinycld/core/lib/contacts/use-contact-suggestions'
import { usePackages } from '@tinycld/core/lib/packages/use-packages'
import { useStore } from '@tinycld/core/lib/pocketbase'
import { Button, ButtonText } from '@tinycld/core/ui/button'
import { TextInput, useForm, zodResolver } from '@tinycld/core/ui/form'
import { UserPlus } from 'lucide-react-native'
import { useWatch } from 'react-hook-form'
import { Pressable, Text, View } from 'react-native'
import { addGuestDefaults, makeAddGuestSchema } from '../lib/guest-schema'
import { type GuestDraft, sameEmail } from '../lib/guests'

const MAX_SUGGESTIONS = 6

interface GuestSuggestion {
    key: string
    name: string
    email: string
}

interface GuestPickerProps {
    existingEmails: string[]
    onAdd: (guest: GuestDraft) => void
}

/**
 * The editor's "Add guests" field: type an address, or pick a person of the
 * organization or (when the contacts package is installed) one of your
 * contacts. Adding only changes the editor's list; the event's Save stores it.
 */
export function GuestPicker({ existingEmails, onAdd }: GuestPickerProps) {
    const { control, query, submit, pick } = useGuestPickerForm(existingEmails, onAdd)
    const people = useOrgPeople()
    const suggestions = filterPeople(people, query, existingEmails)

    return (
        <View className="gap-2">
            <View className="flex-row items-start gap-2">
                <View className="flex-1">
                    <TextInput
                        control={control}
                        name="email"
                        label="Add guests"
                        labelIcon={UserPlus}
                        placeholder="Name or email address"
                        autoCapitalize="none"
                        autoCorrect={false}
                        keyboardType="email-address"
                        onSubmitEditing={submit}
                        testID="event-guest-input"
                    />
                </View>
                <View style={{ marginTop: 26 }}>
                    <Button size="sm" variant="outline" onPress={submit}>
                        <ButtonText>Add</ButtonText>
                    </Button>
                </View>
            </View>
            <GuestSuggestions
                query={query}
                people={suggestions}
                existingEmails={existingEmails}
                onPick={pick}
            />
        </View>
    )
}

function useGuestPickerForm(existingEmails: string[], onAdd: (guest: GuestDraft) => void) {
    const { control, handleSubmit, reset, setValue } = useForm({
        // A half-typed address is not an error yet: check on Add, then as
        // the user corrects it.
        mode: 'onSubmit',
        reValidateMode: 'onChange',
        resolver: zodResolver(makeAddGuestSchema(existingEmails)),
        defaultValues: addGuestDefaults,
    })
    const query = useWatch({ control, name: 'email' })

    const add = (name: string) =>
        handleSubmit(values => {
            onAdd({ email: values.email, name })
            reset(addGuestDefaults)
        })()

    const submit = () => void add('')
    const pick = (suggestion: GuestSuggestion) => {
        setValue('email', suggestion.email)
        void add(suggestion.name)
    }
    return { control, query, submit, pick }
}

// Members of the organization are the guests who can answer in the app, so
// they are offered even without the contacts package. Share-link guests and
// disabled accounts cannot sign in to answer.
function useOrgPeople(): GuestSuggestion[] {
    const [usersCollection] = useStore('users')
    const { data } = useLiveQuery(q =>
        q
            .from({ u: usersCollection })
            .where(({ u }) =>
                and(inArray(u.role, ['owner', 'admin', 'member']), eq(u.disabled, false))
            )
            .select(({ u }) => ({ key: u.id, name: u.name, email: u.email }))
    )
    return (data ?? []).map(u => ({
        key: `user:${u.key}`,
        name: u.name ?? '',
        email: u.email ?? '',
    }))
}

function matches(person: GuestSuggestion, q: string) {
    return person.name.toLowerCase().includes(q) || person.email.toLowerCase().includes(q)
}

function filterPeople(people: GuestSuggestion[], query: string, existingEmails: string[]) {
    const q = query.trim().toLowerCase()
    if (!q) return []
    return people.filter(
        p => p.email && matches(p, q) && !existingEmails.some(e => sameEmail(e, p.email))
    )
}

function contactsToPeople(
    contacts: ContactSuggestion[],
    query: string,
    excluded: string[]
): GuestSuggestion[] {
    const people = contacts.map(c => ({
        key: `contact:${c.id}`,
        name: `${c.first_name} ${c.last_name}`.trim(),
        email: c.email ?? '',
    }))
    return filterPeople(people, query, excluded)
}

interface GuestSuggestionsProps {
    query: string
    people: GuestSuggestion[]
    existingEmails: string[]
    onPick: (person: GuestSuggestion) => void
}

// The contacts collection belongs to the contacts package, so its rows are
// read only through core's provider, and only when that package is installed.
function GuestSuggestions({ query, people, existingEmails, onPick }: GuestSuggestionsProps) {
    const isContactsLinked = usePackages().some(p => p.slug === 'contacts')
    if (!isContactsLinked) return <SuggestionList people={people} onPick={onPick} />

    const excluded = [...existingEmails, ...people.map(p => p.email)]
    return (
        <ContactSuggestionsProvider>
            {contacts => (
                <SuggestionList
                    people={[...people, ...contactsToPeople(contacts, query, excluded)]}
                    onPick={onPick}
                />
            )}
        </ContactSuggestionsProvider>
    )
}

function SuggestionList({
    people,
    onPick,
}: {
    people: GuestSuggestion[]
    onPick: (person: GuestSuggestion) => void
}) {
    if (people.length === 0) return null
    const shown = people.slice(0, MAX_SUGGESTIONS)
    return (
        <View
            className="rounded-md border border-border bg-background"
            testID="event-guest-suggestions"
        >
            {shown.map(person => (
                <SuggestionRow key={person.key} person={person} onPick={onPick} />
            ))}
        </View>
    )
}

function SuggestionRow({
    person,
    onPick,
}: {
    person: GuestSuggestion
    onPick: (person: GuestSuggestion) => void
}) {
    return (
        <Pressable
            onPress={() => onPick(person)}
            accessibilityRole="button"
            accessibilityLabel={`Invite ${person.name || person.email}`}
            className="flex-row items-center gap-2.5 px-3 py-2"
        >
            <Avatar name={person.name} email={person.email} size={28} palette="soft" />
            <View className="flex-1">
                <Text
                    className="text-foreground"
                    style={{ fontSize: 13, fontWeight: '500' }}
                    numberOfLines={1}
                >
                    {person.name || person.email}
                </Text>
                <Text className="text-muted-foreground" style={{ fontSize: 12 }} numberOfLines={1}>
                    {person.email}
                </Text>
            </View>
        </Pressable>
    )
}
