import type { NotificationTypes } from '@tinycld/core/client/lib/notify/notification-types'

const types: NotificationTypes = {
    label: 'Calendar',
    types: [
        { type: 'calendar_reminder', label: 'Event reminders' },
        { type: 'calendar_invite', label: 'Calendar invites' },
        { type: 'calendar_event_invite', label: 'Invitations to events' },
    ],
}
export default types
