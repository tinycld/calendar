// The permission of the browser to show notifications. Web only: the button of the event form and the reminders of an
// open page share it, so a press plans the reminders at once
import { create } from '@tinycld/core/client/lib/store'

// Chrome on Android refuses a notification that a page makes, also after the user permitted it. With no permission a
// browser shows nothing, so a try tells this before the user is asked
function canMakeOne() {
    try {
        new Notification('')
        return true
    } catch {
        return false
    }
}

function read() {
    if (typeof Notification === 'undefined') return 'unsupported'
    // Not with the permission: the try would then show an empty notification
    if (Notification.permission !== 'granted' && !canMakeOne()) return 'unsupported'
    return Notification.permission
}

export const useNotificationPermissionStore = create<{
    permission: ReturnType<typeof read>
    /** Reads it again: the user can change it in the settings of the browser. */
    refresh: () => void
}>()(set => ({
    permission: read(),
    refresh: () => set({ permission: read() }),
}))
