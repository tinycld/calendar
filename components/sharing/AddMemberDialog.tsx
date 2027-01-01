import { Avatar } from '@tinycld/core/client/components/Avatar'
import { LoadingState } from '@tinycld/core/client/components/LoadingState'
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { ChoiceGroup } from '@tinycld/core/client/ui/choice'
import { DIALOG_SUBMIT_SHORTCUT, Dialog } from '@tinycld/core/client/ui/dialog'
import {
    type Control,
    RadioInput,
    TextInput,
    useController,
    useFormErrors,
} from '@tinycld/core/client/ui/form'
import { Text, View } from 'react-native'
import { useAddMember } from '../../hooks/use-add-member'
import type { AddMemberValues } from '../../lib/add-member-schema'
import { roleOptions } from '../../lib/roles'

interface AddMemberDialogProps {
    calendar: { id: string; is_subscribed: boolean }
    taken: ReadonlySet<string>
    onClose: () => void
}

/** Mounted while it is open, so each open starts with an empty form. */
export function AddMemberDialog({ calendar, taken, onClose }: AddMemberDialogProps) {
    const form = useAddMember({ calendar: calendar.id, taken, onAdded: onClose })
    const close = () => {
        if (!form.isAdding) onClose()
    }

    return (
        <Dialog isOpen onClose={close} title="Add member">
            <Dialog.Body>
                <Refusal control={form.control} />
                <TextInput
                    control={form.control}
                    name="query"
                    label="Search people"
                    placeholder="Name or email"
                    autoFocus
                />
                <Candidates form={form} />
                <AccessFailed isVisible={form.isAccessFailed && !form.isError} />
                <GuestNote isVisible={form.hidesGuests} />
                <RadioInput
                    control={form.control}
                    name="role"
                    label="Role"
                    options={roleOptions(calendar.is_subscribed)}
                />
            </Dialog.Body>
            <Dialog.Footer>
                <Dialog.CancelButton onPress={close} isDisabled={form.isAdding} />
                <Dialog.ActionButton
                    label="Add"
                    onPress={form.submit}
                    isDisabled={form.isAdding}
                    shortcut={DIALOG_SUBMIT_SHORTCUT}
                />
            </Dialog.Footer>
        </Dialog>
    )
}

const PEOPLE_FAILED = 'The people did not load.'

/** The list can be short: without the access of each person, it leaves some out. */
function AccessFailed({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return (
        <Text role="alert" className="pb-3 text-sm text-foreground">
            {PEOPLE_FAILED}
        </Text>
    )
}

function GuestNote({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return (
        <Text className="pb-3 text-xs text-muted-foreground">
            Guests are not in this list: only an admin of the organization can see their access.
        </Text>
    )
}

function Refusal({ control }: { control: Control<AddMemberValues> }) {
    const { root, user, role } = useFormErrors({ control })
    const message = user?.message ?? role?.message ?? root?.message
    if (!message) return null
    return (
        <Text role="alert" className="pb-3 text-sm text-danger">
            {message}
        </Text>
    )
}

function Candidates({ form }: { form: ReturnType<typeof useAddMember> }) {
    const { field } = useController({ control: form.control, name: 'user' })
    if (form.isError) {
        return (
            <View className="items-start gap-2 pb-3">
                <Text role="alert" className="text-sm text-foreground">
                    {PEOPLE_FAILED}
                </Text>
                <Button variant="outline" size="sm" onPress={form.retry}>
                    <ButtonText>Try again</ButtonText>
                </Button>
            </View>
        )
    }
    if (!form.isReady) return <LoadingState size="small" />
    if (form.candidates.length === 0) {
        return <Text className="pb-3 text-sm text-muted-foreground">No person to add.</Text>
    }
    const options = form.candidates.map(person => ({
        value: person.id,
        label: person.email ? `${person.name}, ${person.email}` : person.name,
        className: 'rounded-md',
        content: <Candidate person={person} isChosen={field.value === person.id} />,
    }))

    return (
        <View className="pb-3">
            <ChoiceGroup
                label="Person"
                options={options}
                value={field.value || null}
                onChoose={field.onChange}
                arrowKeys="choose"
            />
            <MoreLine isVisible={form.hasMore} />
        </View>
    )
}

type Person = ReturnType<typeof useAddMember>['candidates'][number]

function Candidate({ person, isChosen }: { person: Person; isChosen: boolean }) {
    return (
        <View
            className={`flex-row items-center gap-3 rounded-md border px-2 py-1.5 ${isChosen ? 'border-primary bg-surface-secondary' : 'border-transparent'}`}
        >
            <Avatar
                user={{ ...person, email: person.email }}
                size={32}
                palette="soft"
                shape="squircle"
            />
            <View className="min-w-0 flex-1">
                <Text className="text-sm font-medium text-foreground" numberOfLines={1}>
                    {person.isGuest ? `${person.name} · Guest` : person.name}
                </Text>
                <Text className="text-xs text-muted-foreground" numberOfLines={1}>
                    {person.email}
                </Text>
            </View>
        </View>
    )
}

function MoreLine({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return <Text className="pt-1 text-xs text-muted-foreground">Type to find more people.</Text>
}
