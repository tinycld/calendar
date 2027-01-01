// The permission of the browser to show notifications. Web only: the button of the event form and the reminders of an
// open page share it, so a press plans the reminders at once
import { create } from '@tinycld/core/client/lib/store'

const read = () => (typeof Notification === 'undefined' ? 'unsupported' : Notification.permission)

export const useNotificationPermissionStore = create<{
    permission: ReturnType<typeof read>
    /** Reads it again: the user can change it in the settings of the browser. */
    refresh: () => void
}>()(set => ({
    permission: read(),
    refresh: () => set({ permission: read() }),
}))
