import { LoadingState } from '@tinycld/core/client/components/LoadingState'
import type { ScopeOwner } from '@tinycld/core/client/lib/shortcuts'
import { ConfirmDialog } from '@tinycld/core/client/ui/ConfirmDialog'
import { ShortcutButton } from '@tinycld/core/client/ui/shortcut-button'
import { UserPlus } from 'lucide-react-native'
import { useState } from 'react'
import { Text, View } from 'react-native'
import type { CalendarActions } from '../../hooks/use-calendar-actions'
import { type CalendarPerson, useCalendarPeople } from '../../hooks/use-calendar-people'
import type { SettingsRights } from '../../lib/settings-rights'
import { AddMemberDialog } from './AddMemberDialog'
import { type MemberActions, MemberRow } from './MemberRow'

interface PeopleSectionProps {
    calendar: { id: string; name: string; owner: string; is_subscribed: boolean }
    userId: string
    rights: SettingsRights
    actions: CalendarActions
    scopeOwner: ScopeOwner
}

export function PeopleSection(props: PeopleSectionProps) {
    const { calendar, userId, rights, actions, scopeOwner } = props
    const people = useCalendarPeople(calendar)
    const [isAdding, setIsAdding] = useState(false)
    const [given, setGiven] = useState<CalendarPerson | null>(null)

    const rowActions: MemberActions = {
        changeRole: (person, role) => {
            if (person.membershipId && role !== person.role) {
                actions.changeRole({ membership: person.membershipId, role })
            }
        },
        remove: person => {
            if (person.membershipId) actions.removeMember(person.membershipId)
        },
        give: setGiven,
    }
    const rows = people.list.map(person => (
        <MemberRow
            key={person.id}
            person={person}
            isSelf={person.id === userId}
            canEdit={rights.canEdit}
            canGive={rights.canGive}
            isSubscribed={calendar.is_subscribed}
            actions={rowActions}
        />
    ))

    return (
        <View className="gap-3">
            <Text accessibilityRole="header" className="text-lg font-semibold text-foreground">
                People
            </Text>
            <Failed isVisible={people.isFailed} />
            <Rows isReady={people.isReady || people.isFailed} rows={rows} />
            <AddButton
                isVisible={rights.canEdit}
                scopeOwner={scopeOwner}
                onPress={() => setIsAdding(true)}
            />
            <Adding
                isVisible={isAdding && rights.canEdit}
                calendar={calendar}
                people={people.list}
                onClose={() => setIsAdding(false)}
            />
            <ConfirmDialog
                isOpen={given !== null && rights.canGive}
                onClose={() => setGiven(null)}
                onConfirm={() => {
                    if (given) actions.give(given.id, { onSettled: () => setGiven(null) })
                }}
                title="Give this calendar away?"
                message={`${given?.name} becomes the owner of "${calendar.name}". You become a manager.`}
                confirmLabel="Give"
                isSubmitting={actions.isGiving}
            />
        </View>
    )
}

function Failed({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return (
        <Text role="alert" className="text-sm text-foreground">
            The members did not load.
        </Text>
    )
}

function Rows({ isReady, rows }: { isReady: boolean; rows: React.ReactNode }) {
    if (!isReady) return <LoadingState size="small" />
    return <View className="rounded-xl border border-border py-1">{rows}</View>
}

function AddButton({
    isVisible,
    scopeOwner,
    onPress,
}: {
    isVisible: boolean
    scopeOwner: ScopeOwner
    onPress: () => void
}) {
    if (!isVisible) return null
    return (
        <View className="flex-row">
            <ShortcutButton
                label="Add member"
                shortcut={{ keys: 'a', scope: 'compose' }}
                scopeOwner={scopeOwner}
                onPress={onPress}
                icon={UserPlus}
                variant="outline"
                size="sm"
            />
        </View>
    )
}

function Adding({
    isVisible,
    calendar,
    people,
    onClose,
}: {
    isVisible: boolean
    calendar: PeopleSectionProps['calendar']
    people: CalendarPerson[]
    onClose: () => void
}) {
    if (!isVisible) return null
    const taken = new Set(people.map(person => person.id))
    return <AddMemberDialog calendar={calendar} taken={taken} onClose={onClose} />
}
