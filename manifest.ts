import { defineManifest } from '@ferrobase/client/manifest'

export default defineManifest({
    name: 'calendar',
    version: '1.0.0',
    description: 'Shared calendars, events and reminders',
    // `dav` is a Rust package of the server binary, which serves the calendars to a phone
    peerVersions: { ferrobase: '>=0.0.1 <1', core: '>=1.0.0 <2', dav: '>=0.0.1 <1' },
    server: 'server/index.ts',
    client: {
        nav: { label: 'Calendar', icon: 'calendar', order: 8 },
        slots: {
            'core.guestShares': 'client/guest-shares',
            'core.notificationTypes': 'client/notification-types',
            'core.packageKey': 'client/package-key',
        },
    },
})
