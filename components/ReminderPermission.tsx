import { requestNotificationPermission } from '@tinycld/core/client/lib/notify/local'
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { useEffect } from 'react'
import { Text, View } from 'react-native'
import { useNotificationPermissionStore } from '../stores/notification-permission-store'

/** Below the reminder field: the way to the notifications of this browser. A phone gets the push of core. */
export function ReminderPermission() {
    const permission = useNotificationPermissionStore(s => s.permission)
    const refresh = useNotificationPermissionStore(s => s.refresh)
    useEffect(refresh, [refresh])

    const ask = async () => {
        await requestNotificationPermission()
        refresh()
    }

    if (permission === 'denied') {
        return (
            <Text className="mb-3 text-xs text-muted-foreground">
                This browser blocks notifications of this site. To see reminders here, permit them
                in the settings of the browser for this site.
            </Text>
        )
    }
    if (permission !== 'default') return null
    return (
        <View className="mb-3 items-start gap-1">
            <Button variant="outline" size="sm" onPress={() => void ask()}>
                <ButtonText>Show reminders on this device</ButtonText>
            </Button>
            <Text className="text-xs text-muted-foreground">
                The browser then shows a reminder while this app is open in it.
            </Text>
        </View>
    )
}
