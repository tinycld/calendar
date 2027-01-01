import { Avatar } from '@tinycld/core/client/components/Avatar'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { Button } from '@tinycld/core/client/ui/button'
import { Menu } from '@tinycld/core/client/ui/menu'
import { MoreVertical } from 'lucide-react-native'
import { Text, View } from 'react-native'
import type { CalendarPerson } from '../../hooks/use-calendar-people'
import { type Role, roleLabel, roleOptions } from '../../lib/roles'

export interface MemberActions {
    changeRole: (person: CalendarPerson, role: Role) => void
    remove: (person: CalendarPerson) => void
    give: (person: CalendarPerson) => void
}

interface MemberRowProps {
    person: CalendarPerson
    isSelf: boolean
    canEdit: boolean
    canGive: boolean
    isSubscribed: boolean
    actions: MemberActions
}

export function MemberRow(props: MemberRowProps) {
    const { person, isSelf, canEdit, canGive, isSubscribed, actions } = props
    // A member who became a guest can keep a row `manager`, and has only the rights of an editor
    const shownRole = person.isGuest && person.role === 'manager' ? 'editor' : person.role
    const role = shownRole ? roleLabel(shownRole) : 'Owner'
    const roleText = person.isGuest ? `${role} · Guest` : role
    // The owner has no row to change, and nobody changes the own one: "Leave this calendar" is for that
    const hasMenu = canEdit && !isSelf && person.role !== null

    return (
        <View testID="calendar-member-row" className="flex-row items-center gap-3 px-3 py-2.5">
            <Avatar user={person} size={36} palette="soft" shape="squircle" />
            <View className="min-w-0 flex-1">
                <Text className="text-sm font-medium text-foreground" numberOfLines={1}>
                    {isSelf ? `${person.name} (you)` : person.name}
                </Text>
                <Email email={person.email} />
            </View>
            <Text className="text-xs font-medium text-foreground">{roleText}</Text>
            <AccessMenu
                isVisible={hasMenu}
                person={person}
                // A guest cannot own a calendar, so the server refuses it each time
                canGive={canGive && !person.isGuest}
                isSubscribed={isSubscribed}
                actions={actions}
            />
        </View>
    )
}

function Email({ email }: { email: string }) {
    if (!email) return null
    return (
        <Text className="text-xs text-muted-foreground" numberOfLines={1}>
            {email}
        </Text>
    )
}

type AccessMenuProps = Pick<MemberRowProps, 'person' | 'canGive' | 'isSubscribed' | 'actions'> & {
    isVisible: boolean
}

function AccessMenu({ isVisible, person, canGive, isSubscribed, actions }: AccessMenuProps) {
    const muted = useThemeColor('muted-foreground')
    // Keeps the place, so the roles of all rows are in one column
    if (!isVisible) return <View className="w-9" />
    const roles = roleOptions(isSubscribed, person.isGuest).map(option => (
        <Menu.Item
            key={option.value}
            label={option.label}
            description={option.description}
            isSelected={option.value === person.role}
            onSelect={() => actions.changeRole(person, option.value)}
        />
    ))

    return (
        <Menu
            trigger={
                <Button
                    variant="ghost"
                    size="icon"
                    accessibilityLabel={`Change access of ${person.name}`}
                >
                    <MoreVertical size={16} color={muted} />
                </Button>
            }
            placement="bottom-end"
            title={person.name}
            width={300}
        >
            {roles}
            <Menu.Separator />
            <GiveItem isVisible={canGive} onSelect={() => actions.give(person)} />
            <Menu.Item
                label="Remove from calendar"
                isDestructive
                onSelect={() => actions.remove(person)}
            />
        </Menu>
    )
}

function GiveItem({ isVisible, onSelect }: { isVisible: boolean; onSelect: () => void }) {
    if (!isVisible) return null
    return <Menu.Item label="Give this calendar to…" onSelect={onSelect} />
}
