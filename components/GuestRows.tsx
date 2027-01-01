import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { Button } from '@tinycld/core/client/ui/button'
import { X } from 'lucide-react-native'
import { Text, View } from 'react-native'
import { answerLabel } from '../lib/guests'

export interface ShownGuest {
    id: string
    email: string
    name?: string | null
    role?: string | null
    answer?: string | null
}

/** The guest list. With `onRemove`, each row has a button that takes it off. */
export function GuestRows({
    guests,
    onRemove,
}: {
    guests: ShownGuest[]
    onRemove?: (id: string) => void
}) {
    const rows = guests.map(guest => <GuestLine key={guest.id} guest={guest} onRemove={onRemove} />)
    return (
        <View className="gap-1">
            <Text className="text-sm font-semibold text-foreground">{`Guests (${guests.length})`}</Text>
            <NoGuests isVisible={guests.length === 0} />
            {rows}
        </View>
    )
}

function NoGuests({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return <Text className="text-[13px] text-muted-foreground">No guests</Text>
}

function GuestLine({ guest, onRemove }: { guest: ShownGuest; onRemove?: (id: string) => void }) {
    const status = answerLabel(guest.answer ?? 'pending')
    const detail = guest.name ? `${guest.email} · ${status}` : status
    const who = guest.name ? `${guest.name}, ${guest.email}` : guest.email
    return (
        <View testID="event-guest-row" className="flex-row items-center gap-2">
            <View
                accessible
                // A browser gives a name to a group, and not to a plain box
                role="group"
                accessibilityLabel={`${who}: ${status}`}
                className="flex-1"
            >
                <Text className="text-sm text-foreground" numberOfLines={1}>
                    {guest.name || guest.email}
                </Text>
                <Text className="text-xs text-muted-foreground" numberOfLines={1}>
                    {detail}
                </Text>
            </View>
            <Organizer isVisible={guest.role === 'organizer'} />
            <Remove guest={guest} onRemove={onRemove} />
        </View>
    )
}

function Organizer({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return <Text className="text-xs text-muted-foreground">Organizer</Text>
}

function Remove({ guest, onRemove }: { guest: ShownGuest; onRemove?: (id: string) => void }) {
    const muted = useThemeColor('muted-foreground')
    if (!onRemove) return null
    return (
        <Button
            variant="ghost"
            size="icon"
            accessibilityLabel={`Remove ${guest.name || guest.email}`}
            onPress={() => onRemove(guest.id)}
        >
            <X size={16} color={muted} />
        </Button>
    )
}
