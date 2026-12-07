import { useThemeColor } from '@tinycld/core/lib/use-app-theme'
import { Check, HelpCircle, X as XIcon } from 'lucide-react-native'
import { Pressable, Text, View } from 'react-native'
import { rsvpLabel } from '../lib/guests'
import type { EventGuest } from '../types'

function getInitials(name: string): string {
    const trimmed = name.trim()
    if (!trimmed) return '?'
    const parts = trimmed.split(/\s+/)
    if (parts.length >= 2) {
        return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
    }
    return trimmed.slice(0, 2).toUpperCase()
}

function RsvpIcon({ rsvp }: { rsvp: EventGuest['rsvp'] }) {
    const successColor = useThemeColor('success')
    const dangerColor = useThemeColor('danger')
    const warningColor = useThemeColor('warning')
    if (rsvp === 'accepted') return <Check size={14} color={successColor} />
    if (rsvp === 'declined') return <XIcon size={14} color={dangerColor} />
    if (rsvp === 'tentative') return <HelpCircle size={14} color={warningColor} />
    return null
}

export function EventGuestList({ guests, onRemove }: EventGuestListProps) {
    if (guests.length === 0) {
        return (
            <View className="p-4">
                <Text className="text-muted-foreground" style={{ fontSize: 14 }}>
                    No guests
                </Text>
            </View>
        )
    }

    return (
        <View className="gap-2">
            <Text className="px-1 text-foreground" style={{ fontSize: 16, fontWeight: '600' }}>
                Guests ({guests.length})
            </Text>

            {guests.map(guest => (
                <GuestRow key={guest.email} guest={guest} onRemove={onRemove} />
            ))}
        </View>
    )
}

function GuestRow({ guest, onRemove }: { guest: EventGuest; onRemove?: (email: string) => void }) {
    // The CLI and most CalDAV clients send an address with no name.
    const displayName = guest.name || guest.email
    const status = rsvpLabel(guest.rsvp)
    return (
        <View
            className="flex-row items-center gap-2.5 py-1.5 px-1"
            testID="event-guest-row"
            accessibilityLabel={`${guest.email}: ${status}`}
        >
            <View className="size-8 rounded-full items-center justify-center bg-accent">
                <Text
                    className="text-accent-foreground"
                    style={{ fontSize: 12, fontWeight: '600' }}
                >
                    {getInitials(displayName)}
                </Text>
            </View>
            <View className="flex-1">
                <View className="flex-row items-center gap-1.5">
                    <Text
                        className="flex-shrink text-foreground"
                        style={{ fontSize: 14, fontWeight: '500' }}
                        numberOfLines={1}
                    >
                        {displayName}
                    </Text>
                    <OrganizerTag isVisible={guest.role === 'organizer'} />
                </View>
                <View className="flex-row items-center gap-1">
                    <SecondaryEmail isVisible={!!guest.name} email={guest.email} />
                    <RsvpIcon rsvp={guest.rsvp} />
                    <Text className="text-muted-foreground" style={{ fontSize: 12 }}>
                        {status}
                    </Text>
                </View>
            </View>
            <RemoveGuestButton email={guest.email} onRemove={onRemove} />
        </View>
    )
}

function OrganizerTag({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return (
        <Text className="text-muted-foreground" style={{ fontSize: 11 }}>
            Organizer
        </Text>
    )
}

function SecondaryEmail({ isVisible, email }: { isVisible: boolean; email: string }) {
    if (!isVisible) return null
    return (
        <Text
            className="flex-shrink text-muted-foreground"
            style={{ fontSize: 12 }}
            numberOfLines={1}
        >
            {email} ·
        </Text>
    )
}

function RemoveGuestButton({
    email,
    onRemove,
}: {
    email: string
    onRemove?: (email: string) => void
}) {
    const mutedColor = useThemeColor('muted-foreground')
    if (!onRemove) return null
    return (
        <Pressable
            onPress={() => onRemove(email)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`Remove ${email}`}
            className="p-1"
        >
            <XIcon size={16} color={mutedColor} />
        </Pressable>
    )
}

interface EventGuestListProps {
    guests: EventGuest[]
    /** When given, each row gets a remove button (the editor). */
    onRemove?: (email: string) => void
}
