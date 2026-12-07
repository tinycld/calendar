import { Check } from 'lucide-react-native'
import { Pressable, Text, View } from 'react-native'
import { INVITATIONS_CALENDAR } from '../lib/invitations'
import { useCalendarUIStore } from '../stores/calendar-ui-store'
import { getCalendarColorResolved } from './calendar-colors'

/**
 * The sidebar row that shows or hides events you are invited to on calendars
 * you are not a member of (lib/invitations.ts). Mirrors CalendarList's
 * checkbox rows; it has no menu, since there is no calendar row behind it.
 */
export function InvitationsToggle() {
    const isHidden = useCalendarUIStore(s => s.hideInvitations)
    const toggle = useCalendarUIStore(s => s.toggleInvitations)
    const colors = getCalendarColorResolved(INVITATIONS_CALENDAR.color)
    const isChecked = !isHidden

    return (
        <View className="flex-row items-center pr-3 py-[5px]">
            <Pressable
                testID="calendar-invitations-toggle"
                accessibilityRole="checkbox"
                accessibilityState={{ checked: isChecked }}
                // react-native-web drops accessibilityState.checked; web reads this.
                aria-checked={isChecked}
                accessibilityLabel={INVITATIONS_CALENDAR.name}
                className="flex-row items-center gap-2.5 flex-1"
                style={{ paddingLeft: 20 }}
                onPress={toggle}
            >
                <View
                    className="items-center justify-center"
                    style={{
                        width: 16,
                        height: 16,
                        borderRadius: 3,
                        backgroundColor: isChecked ? colors.bg : 'transparent',
                        borderColor: colors.bg,
                        borderWidth: isChecked ? 0 : 2,
                    }}
                >
                    <CheckMark isVisible={isChecked} color={colors.text} />
                </View>
                <Text className="flex-1 text-foreground" style={{ fontSize: 15 }} numberOfLines={1}>
                    {INVITATIONS_CALENDAR.name}
                </Text>
            </Pressable>
        </View>
    )
}

function CheckMark({ isVisible, color }: { isVisible: boolean; color: string }) {
    if (!isVisible) return null
    return <Check size={12} color={color} />
}
