const manifest = {
    name: 'Calendar',
    slug: 'calendar',
    version: '0.6.0',
    description: 'Shared calendars, events and reminders',
    routes: { directory: 'screens' },
    nav: { label: 'Calendar', icon: 'calendar', order: 8, shortcut: 'c' },
    sidebar: { component: 'sidebar' },
    slots: ['sidebar.after-calendars'],
    // Other packages contribute read-only event feeds (e.g. boards' due dates)
    // that render on the grid with a sidebar visibility toggle. See
    // core/lib/event-sources/types.ts for the contract.
    eventSourceHost: true,
    provider: { component: 'provider' },
    migrations: { directory: 'pb-migrations' },
    collections: { register: 'collections', types: 'types' },
    // Trigger + action catalog for workflow rules. The Go side
    // (server/automation.go) registers the calendar_members owner resolver and
    // the create-event handler.
    automation: { definitions: 'automation' },
    seed: { script: 'seed' },
    // The server notifications this package sends (the Type each
    // notify.NotifyUser call in server/ passes). Settings → Notifications shows
    // a switch for each, and the server skips a type the user turned off.
    notificationTypes: [
        { type: 'calendar_reminder', label: 'Event reminders' },
        { type: 'calendar_invite', label: 'Calendar invites' },
        { type: 'calendar_event_invite', label: 'Invitations to events' },
        { type: 'calendar_subscription_error', label: 'Subscription sync errors' },
    ],
    help: { directory: 'help' },
    server: { package: 'server', module: 'tinycld.org/packages/calendar' },
    // Contributes the `tinycld calendar` command group. Its OAuth scopes are
    // declared in server/oauth_scopes.go and registered by server/register.go:
    // read for agenda/list/events/show/export, write for add/rm/rsvp/import.
    cli: {
        package: 'cli',
        module: 'tinycld.org/packages/calendar/cli',
    },
    // Server-side TS hooks: drop a *.pb.ts into pb-hooks/ to extend calendar
    // behavior alongside the Go, including the caldavHook interception points
    // (see help/caldav-hooks.md).
    hooks: { directory: 'pb-hooks' },
    repository: { url: 'https://github.com/tinycld/calendar' },
    peerVersions: { '@tinycld/core': '>=0.13.0 <0.14.0' },
}

export default manifest
