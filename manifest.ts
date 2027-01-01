import { defineManifest } from '@ferrobase/client/manifest'

export default defineManifest({
    name: 'calendar',
    version: '1.0.0',
    description: 'Shared calendars, events and reminders',
    peerVersions: { ferrobase: '>=0.0.1 <1', core: '>=1.0.0 <2' },
    client: {
        nav: { label: 'Calendar', icon: 'calendar', order: 8 },
        slots: {
            'core.packageKey': 'client/package-key',
        },
    },
})
