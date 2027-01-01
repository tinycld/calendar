import { log } from '@tinycld/core/client/lib/logger'
import { useEffect } from 'react'
import { useNotificationPermissionStore } from '../stores/notification-permission-store'

/** Reads the permission again when the user changes it in the settings of the browser. Web only. */
export function useFollowNotificationPermission() {
    const refresh = useNotificationPermissionStore(s => s.refresh)
    useEffect(() => {
        refresh()
        const onVisible = () => {
            if (document.visibilityState === 'visible') refresh()
        }
        document.addEventListener('visibilitychange', onVisible)

        let status: PermissionStatus | undefined
        let isGone = false
        navigator.permissions
            ?.query({ name: 'notifications' })
            .then(found => {
                if (isGone) return
                status = found
                status.addEventListener('change', refresh)
            })
            // Not each browser knows the name. The read at the return to the page is then the only one
            .catch((error: Error) => {
                log.debug('calendar.notifications', 'no change event of the permission', {
                    name: error.name,
                })
            })

        return () => {
            isGone = true
            document.removeEventListener('visibilitychange', onVisible)
            status?.removeEventListener('change', refresh)
        }
    }, [refresh])
}
