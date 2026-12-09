# @tinycld/calendar

Shared calendars — with day, week, month, and schedule views, recurring events, guest management, RSVPs, reminders, external subscriptions, and a native CalDAV endpoint.

Part of [TinyCld](https://tinycld.org/) — the open-source, self-hosted Google Workspace alternative.

## Features

- **Multiple calendars.** Each user can own any number of calendars and be invited to others as owner, editor, or viewer.
- **Calendar settings & sharing.** **Settings & sharing** in a calendar's sidebar menu opens `screens/settings/[id].tsx`. An owner can rename the calendar, add people (search by name or email, pick a role), change a member's role, and remove a member. The last owner cannot be demoted or removed. Other members see the member list read-only. The components are in `components/sharing/` (`MembersSection`, `MemberRow`, `AddMemberDialog`, `roles.ts`).
- **Day, Week, Month, Schedule views.** Color-coded, with a live "now" indicator and all-day event bar. The Schedule view is keyboard-navigable (`j` / `k` to move, `Enter` to open). Pressing a date in the Month view opens that day in the Day view. On a phone the Week view shows 3 days, is labelled **3 Day**, and the previous / next arrows step by 3 days.
- **Sidebar.** On a phone, the view picker (**Schedule**, **Day**, **3 Day**, **Month**). A mini calendar to jump to a date, **+ Create** (desktop; a phone gets a floating button that opens the event editor), **Subscribe to calendar**, and **Connect a device** (opens the `calendar:caldav` help topic). Calendars are grouped as **My calendars**, **Other calendars**, and **Subscribed calendars**, followed by the **Invitations** check box; a subscription whose last sync failed shows a warning icon and the error text (`components/CalendarList.tsx`). Each calendar's menu has **Display this only**, **Settings & sharing**, a color grid, and **Delete calendar** / **Remove subscription**; for a subscription it also shows "Synced N ago", the last error, **Refresh now**, and **Copy URL** (`components/CalendarMenu.tsx`).
- **Event details.** Pressing an event opens a popover with edit and delete actions, the guest list with each guest's answer, and the **Going?** answer buttons for an invited user; edit and delete show only to an owner or editor of the event's calendar, and never for a subscribed calendar (`components/EventDetailPopover.tsx`). A link `/a/calendar?date=YYYY-MM-DD&event=<id>` opens the grid on that date with the event's popover open. A notification link also has `view=day`, so it opens the Day view (`eventURL` in `server/notification_urls.go`); closing it drops `event` from the URL (`hooks/useEventDetailTarget.ts`).
- **Recurring events.** Daily, weekly, monthly, yearly — stored as iCalendar RRULEs so they round-trip through CalDAV. The **Custom...** dialog sets an interval of 1–99, the weekdays, monthly by day of month or by weekday position, and an end of never, on a date, or after 1–999 occurrences (`lib/custom-recurrence.ts`).
- **Drag to reschedule.** In the Day and Week views, drag an event to move it (left or right in Week view changes the day), or drag its bottom edge to resize it. Both snap to 15 minutes and save on release. Recurring events, events on subscribed calendars, and events the user may not change (a viewer's, an invitation) cannot be dragged (`hooks/useEventDrag.ts`, `lib/drag-math.ts`, `help/dragging-events.md`).
- **Guests & RSVP.** Events carry a guest list of email addresses with `accepted` / `declined` / `tentative` / `pending` status and organizer vs. attendee roles, stored in the `guests` JSON field. In the event editor, **Add guests** takes a typed address (checked by the zod schema in `lib/guest-schema.ts`) or a person picked from the organization's members, plus the user's contacts when the contacts package is installed (read through core's `ContactSuggestionsProvider`, never by importing `@tinycld/contacts`); each guest has a remove button (`components/GuestPicker.tsx`, `components/EventGuestList.tsx`). A new guest starts `pending` as an `attendee`, the same entry `tinycld cal add --guest` writes, and a save keeps the stored answer of a guest already on the list (`mergeGuests` in `lib/guests.ts`). The event popover (a sheet on a phone) lists each guest with their answer, and a signed-in user whose email is on the list gets **Going?** Yes / No / Maybe whatever their role on the event's calendar, also as a viewer or a non-member. **Going?** is not shown for an event a subscription imported (`from_subscription`), because the next feed sync overwrites its guest list. The answer goes to `POST /api/calendar/events/{id}/rsvp` with `{"answer":"yes"|"no"|"maybe"}`, which changes only the caller's own entry and returns the guest list; the client lands it in the store with `acceptServerRow` (`components/EventRsvp.tsx`). Guests also come from `tinycld cal add --guest` and from a CalDAV client (ATTENDEE).
- **Invitations.** An event the user is invited to on a calendar they are not a member of shows on the grid under an **Invitations** pseudo-calendar (grey, id `__invitations`), with its own sidebar check box (`components/InvitationsToggle.tsx`, `hideInvitations` in the `calendar-ui-store`). The server lets a guest read such an event but not its calendar, so `hooks/useInvitedEvents.ts` loads the events in range whose calendar is not one of the user's memberships, and `lib/invitations.ts` files them under the pseudo-calendar. An invitation on a calendar the user is a member of shows with that calendar.
- **Who may change an event.** Only an owner or editor of the event's calendar, and not on a subscription (`canWriteCalendar` in `hooks/useCalendarData.ts`). For anyone else (a viewer, an invited non-member) the popover has no edit or delete, the grid does not drag the event, and the editor route shows a read-only message. The editor's calendar choice lists only calendars the user may write to, and quick create (which has no calendar choice) saves to the first of them: one the user owns if there is one, else one they edit.
- **Reminders.** Per-event reminder offsets flow through the app shell's unified notification bus (toast + drawer + Expo push).
- **Busy / free & visibility.** Each event has a busy / free status and a visibility of `default`, `public`, or `private`. Both are stored and synced over CalDAV. A `private` event shows its details only to the member who created it, to the calendar's owners and editors, and to its invited guests (a guest has to see what they are answering); every other member gets the time block titled "Busy", with no description, location, guests or reminder. The audit log names it "Private event" and redacts its title, description, location and guests in diffs and delete snapshots. The server masks it on every read path: the records API and realtime, CalDAV, the ICS export, and search (a private event is not a search hit for them). They also get no reminder for it, and their personal rules do not fire on it (`server/privacy.go`). A client-side `filter` or `sort` on `title`, `description`, `location`, `guests` or `reminder` reads the masked value for such a member, in the records API, in a back-relation filter from `calendar_calendars`, and in a realtime subscription filter, so they cannot test what the hidden text contains (`server/privacy_filters.go`, through the PocketBase fork's field masks). The collection rules still read the stored values.
- **Calendar colors.** Each member sets their own color per calendar. Colors are not limited to a palette; the shared picker offers 17 preset swatches. A CalDAV client may set `#RRGGBB` or `#RRGGBBAA`: the value is stored lowercase with the alpha dropped as the caller's own color, an empty value clears it (the calendar's color is used), and any other value is refused with 409. Any member, viewers included, can set their own color over CalDAV, and a CalDAV client reads the caller's own color (or the calendar's color when they have none). Renaming a calendar over CalDAV still needs the calendar update rule, which is owner-only.
- **Calendar subscriptions.** Subscribe to any external `.ics` URL (holidays, sports schedules, teammate calendars). A `webcal://` URL is changed to `https://`, and a Google Calendar sharing link to its public `.ics` feed. The server refreshes each feed every 15 minutes; **Refresh now** syncs one at once. Only events from 1 year ago to 2 years ahead are imported (a recurring event is kept unless it ended more than a year ago). A feed may be at most 10 MB, and a URL whose host resolves to a private or internal address is refused. When a sync fails, the calendar's owner gets a "Calendar sync failed: <name>" notification. The poller stops retrying a feed whose error starts with `HTTP 401`, `403`, `404`, or `410`, or whose error is older than 7 days (`server/subscription.go`).
- **Invite notifications.** A user added to a calendar with any role but owner gets a "You were added to calendar" notification (`registerInviteNotification` in `server/register.go`). A user whose address is added to an event's guest list gets an "Invitation: <title>" notification, except for the event's creator and for events a subscription imported (`registerGuestInviteNotification` in `server/guests.go`). Each type can be turned off in Settings → Notifications: the package declares its types in `manifest.ts` (`notificationTypes`).
- **CalDAV sync.** Native `/dav/calendar/` endpoint (`/.well-known/caldav` points there). The old `/calendar/` prefix still serves the same tree, so clients set up before the move keep syncing. A user invited to events on calendars they are not a member of also gets a read-only **Invitations** calendar holding those events (`Source.Invitations`); writes to it are refused with 403. Invited guests who are users also find the event in search and get its server reminders. Apple Calendar, GNOME Calendar, DAVx5, Thunderbird — any CalDAV client just works.
- **Real-time updates.** Edits from any client appear instantly in every other session.
- **Quick create.** Tap a time slot in the Day or Week view, tap an empty day in the Schedule view (the event starts at 9:00), or press `Shift+C` in the Schedule view, to create an event in a sheet without leaving the grid.
- **iCalendar export / import.** `GET /api/calendar/export` streams a calendar as an `.ics` file and `POST /api/calendar/import` upserts one back, matching events on `ical_uid` so a re-import updates rather than duplicates (`server/ics_endpoints.go`). Export needs membership in any role; import needs owner or editor — a viewer may export but not import. Import and the RSVP route also refuse a user whose access to the calendar package is read-only, which core's records-API guard does not cover for raw routes. An empty calendar exports as an empty VCALENDAR.
- **Search.** `server/search.go` keeps an FTS index over title, description, and location and registers a federated search source, so events show up in the app's cross-package palette (`/`, scoped with a `calendar:` chip) and in `tinycld search`.
- **Contributed event sources.** `eventSourceHost: true` in the manifest lets other packages place read-only items on the grid (e.g. card due dates) with a per-feed visibility toggle in the sidebar — `components/EventSourcesHost.tsx`, `components/EventSourceToggles.tsx`, `hooks/useSourceEvents.ts`.

## Automation rules

Four triggers and one action, published to the automation-rules engine:

- **`calendar:event-added`** — "An event is added". A `calendar_events` create, ownerField `created_by`. Condition fields: `title`, `location`, `start`, `end`, `all_day`, `calendar`, `from_subscription`. Filter on `from_subscription` false to ignore the hundreds of events a feed sync can import at once.
- **`calendar:event-rescheduled`** — "An event is rescheduled". An update watching `start` and `end` only, so editing a title or location stays quiet. ownerField `created_by`. Condition fields: `title`, `location`, `start`, `end`, `all_day`, `calendar`.
- **`calendar:event-removed`** — "An event is removed". A delete, ownerField `created_by`. Condition fields: `title`, `location`, `start`, `end`, `calendar`.
- **`calendar:feed-sync-failed`** — "A calendar feed fails to sync". A `calendar_calendars` update watching `subscription_error`. Condition fields: `name`, `subscription_error`, `subscription_url`. Without a rule, the only signal is the owner's "Calendar sync failed" notification; the trigger lets a rule act on the failure too.
- **`calendar:create-event`** — "Create an event". A `kind: 'native'` action with `title`, `description`, `starts_in_days` (number), `duration_minutes` (number), `all_day` (boolean), and `reminder_minutes` (number) params. It is scheduled as an offset from now rather than a calendar date because rule params carry no date arithmetic. An empty title becomes `(untitled)`. An empty, non-numeric, or negative `duration_minutes` becomes 30, and an empty or non-numeric `starts_in_days` becomes 0 (today). An all-day event starts at midnight UTC and ends on the same day; `duration_minutes` is ignored for it. A `reminder_minutes` of 0 or less sets no reminder. The event goes on a calendar the rule owner owns, else on one where they are editor; when they have only viewer memberships, the run fails.

`server/automation.go` holds the server-side pieces: `eventOwnerResolver` returns `eventAudience` (`server/guests.go`) on the three event triggers, superseding the ownerField fallback: the members of the event's calendar (for a private event, only the members who may read its details), plus each invited guest who is a user here. So the personal rules of a guest fire on an event they are invited to, also on a calendar they are not a member of; `calendarOwnerResolver` plus a `calendarSyncFailed` filter handle feed-sync-failed; and `actionCreateEvent` routes its write through `MarkEngineWrite`, because `calendar:event-added` watches the very collection it creates into.

Rules are declared with `automation: { definitions: 'automation' }` in `manifest.ts` plus a `"./automation"` entry in the `package.json` exports map; the catalog lives in `tinycld/calendar/automation.ts`. In-app help is `help/rules.md`. See [Automation rules](https://tinycld.org/docs/automation-rules) and [the automation anatomy reference](https://tinycld.org/docs/anatomy/automation).

## Upgrade note: all-day event ends

An all-day event's `end` is its last day (a one-day event starts and ends on the same date). The CalDAV field map sets `AllDayEndInclusive` (`server/register.go`), so CalDAV, the ICS export, and the ICS import convert at the boundary: DTEND is the stored last day plus one day, and a DTEND that comes in is stored as one day earlier.

Migration `1830000013` removes the extra day from the all-day events that a subscription imported. It does not change other rows. An all-day event that a CalDAV client, the ICS import, or an older `tinycld cal add --all-day` wrote before this version can still hold the day after as its end. Such an event shows one day too long, in the app and in CalDAV clients. To fix it, edit the event's end date.

## Protocol

| Protocol | RFC       | Port | Purpose                         |
|----------|-----------|------|---------------------------------|
| CalDAV   | RFC 4791  | 443  | Read/write calendars & events   |

## Relationship to the app shell

`@tinycld/calendar` is a feature package for the [TinyCld app shell](https://github.com/tinycld/tinycld). The shell nests `@tinycld/core` (auth, routing, storage, UI primitives) at `tinycld/core/`. The app shell ships with **no** feature packages; install this one to add a Calendar app.

This package contributes:

- **Screens** — routes at `/a/calendar`: `index` (the calendar grid), `[id]` (event editor), `settings/[id]` (calendar settings & sharing), under `_layout` (header, quick-create sheet, event-detail popover).
- **Provider** — mounts client-side reminder scheduling (`EventReminders` → `useEventReminders`): OS notifications for upcoming events in visible calendars. Memberships load in `hooks/useCalendarData.ts`; visible-calendar state is the `calendar-ui-store` Zustand store.
- **Notification types** — `notificationTypes` in `manifest.ts` declares the calendar's notification types, which a user can turn off in Settings → Notifications.
- **Nav entry** — sidebar icon with keyboard shortcut `c`.
- **Sidebar slot** — `sidebar.after-calendars`, exposed for other packages to inject sections (e.g. "My Booking Pages") below the calendar list. See [Sidebar slots](https://tinycld.org/docs/anatomy/sidebar-slots).
- **Collections** — `calendar_calendars`, `calendar_members`, `calendar_events` (pbtsdb, live-queried).
- **Migrations** — schema under `pb-migrations/`.
- **Go server module** — the CalDAV field map core's protocol server is driven by (`tinycld.org/core/caldav`), plus the subscription poller, reminder scheduler, and membership guards, wired into the app shell's PocketBase binary. It also registers the federated search source (`server/search.go`), the iCalendar export/import routes (`server/ics_endpoints.go`), and the package's OAuth scopes (`oauth.RegisterPackage` in `server/register.go`, with the scope set built by `oauthPackage()` in `server/oauth_scopes.go`).
- **TS hook points** — `caldavHook({ beforeWrite, beforeDelete, canRead, filterList })` for customizing CalDAV without forking the Go. See `help/caldav-hooks.md`.

The package depends on `@tinycld/core` at runtime (React, pbtsdb, `@tinycld/core/lib/*`). The app shell has no knowledge of this package at compile time — everything is discovered at generator time by scanning the workspace members.

## Installation

From your workspace root (the directory that contains the `tinycld` app shell checkout):

```sh
npx @tinycld/bootstrap@latest --assemble-only --with calendar
pnpm install
```

Bootstrap clones this repo as a `calendar/` sibling of the app shell (or clone it there by hand), and `pnpm install` links it into `node_modules/@tinycld/calendar` and runs the generator to wire up routes, collections, migrations, and Go server extensions.

To remove, delete the `calendar/` sibling clone and re-run `pnpm install`.

## Command line

This package's command group in the `tinycld` binary. The Go source lives in `cli/`, declared by a `cli` block in `manifest.ts` naming the Go package and module. The OAuth scopes the commands need (`calendar:read`, `calendar:write`) are not in the manifest: `server/register.go` registers them via `oauth.RegisterPackage(oauthPackage())`, and `oauthPackage()` in `server/oauth_scopes.go` declares them together with the collections and routes each scope governs. The server cross-compiles the binary; users download it from **Settings → About**.

Nine commands, under `tinycld calendar` (alias `cal`):

```sh
tinycld cal agenda [--days 7] [--calendar <cal>]           # alias: next
tinycld cal list                                            # aliases: ls, calendars; has a ROLE column
tinycld cal events [--from <date>] [--to <date>] [--calendar <cal>]
tinycld cal show <id>                                       # alias: view
tinycld cal add --calendar <cal> --title <t> --start <time> # aliases: new, create
tinycld cal rm <id>                                         # aliases: delete, remove
tinycld cal rsvp <id> yes|no|maybe
tinycld cal export --calendar <cal> [--out <file>]
tinycld cal import <file.ics> --calendar <cal>
```

`<cal>` is a calendar id or name. `add` also takes `--end` (default: one hour after the start; with `--all-day` it is the inclusive last day, default the start day), `--all-day`, `--location`, `--description`, `--guest <email>` (repeatable), `--recurrence daily|weekly|monthly|yearly`, `--reminder <minutes>`, and `--busy busy|free`.

Reading requires membership in any role (or, for one event, your address on its guest list), but writing requires owner or editor — `calendar list`'s ROLE column is the only advance indication of which you have. `rsvp` is refused if you are not on the guest list. Without `--calendar`, `agenda` and `events` also list the events you are invited to on calendars you are not a member of. Their CALENDAR column is empty, because you cannot read that calendar.

In-app help is `help/command-line.md`. See [the command line tool](https://tinycld.org/docs/command-line-tool) and the [CLI reference](https://tinycld.org/docs/reference/cli-reference).

## Development

This package is not run standalone — it only makes sense inside an app shell checkout.

```sh
pnpm exec tinycld-pkg check      # biome + tsc + vitest + playwright --list, scoped to this package
pnpm exec tinycld-pkg test:e2e   # playwright, this package only
cd ../tinycld && pnpm run dev    # expo + pocketbase with calendar linked
```

**Do not** run `pnpm install` (or any other package manager's install) inside this directory — install only at the workspace root. Dependencies hoist to the root `node_modules/`; installing here creates duplicate copies of `react`, `react-native`, etc. and breaks TypeScript.

## Package anatomy

- `manifest.ts` — single source of truth for capabilities (routes, nav, sidebar, slots, eventSourceHost, notificationTypes, provider, collections, migrations, automation, seed, help, server module, cli, hooks, repository, peerVersions)
- `package.json` — name and exports map; framework deps come from the workspace root, and the `@tinycld/core` pin lives in `manifest.ts` as `peerVersions`
- `tsconfig.json` — thin extend of the app shell's package tsconfig base
- `vitest.config.ts`, `playwright.config.ts` — test configs that extend the app shell's
- `pb-migrations/` — PocketBase migrations
- `pb-hooks/` — server-side TS hooks. `calendar.pb.ts` holds only a no-op `onRecordCreate` and a commented-out `caldavHook` example; it registers no interception points. Add a `*.pb.ts` here to extend calendar behavior
- `server/` — Go server module: `register.go` (wires everything, including `oauth.RegisterPackage`; also holds the CalDAV field map `calDAVSource`, the membership guards, and the calendar invite notification), `guests.go` (the guest address mirror `calendar_event_guests`, the event invitation notification, and the audience of reminders and personal rules), `rsvp.go` (`POST /api/calendar/events/{id}/rsvp`), `privacy.go` (private-event details: the one condition, the enrich-hook masking and the audit config), `privacy_filters.go` (the PocketBase field masks on filters and sorts), `subscription.go` (subscription poller), `reminders.go` (reminder scheduler), `recurrence_until.go` (hook that computes `recurrence_until` from a recurrence's `UNTIL`), `lifecycle.go` (personal calendar for a new non-guest user), `offboard.go` (hands over calendars a leaver alone owns), `automation.go`, `search.go` (FTS index + federated search source), `ics_endpoints.go` (iCalendar export/import routes), `oauth_scopes.go` (`oauthPackage()`: the OAuth scope set), and `notification_urls.go` (the app links that notifications open)
- `cli/` — Go source for this package's `tinycld` command group
- `help/` — in-app help topics (markdown + frontmatter)
- `tests/` — Playwright e2e specs and package-level vitest tests. More vitest tests sit beside the source (`tinycld/calendar/layout.test.ts`, `lib/*.test.ts`, `components/sharing/add-member-schema.test.ts`); Go tests are `server/*_test.go` and `cli/*_test.go`
- `tinycld/calendar/` — TypeScript source (screens including `settings/[id].tsx`, provider, sidebar, collections, `components/` (the view grids and their parts `CalendarHeader`, `AllDayBar`, `CurrentTimeIndicator` and `DayColumnHeader`, the color dot `CalendarColorDot` and the color helpers `calendar-colors.ts`, event blocks and drag ghost, event form and popover, guest list `EventGuestList`, guest picker `GuestPicker`, RSVP buttons `EventRsvp`, quick create, recurrence picker, calendar list and menu, the Invitations check box `InvitationsToggle`, mini calendar, subscription dialog, FAB, the sharing components in `components/sharing/`, and the event-source host components), `hooks/` (calendar data, events, invited events `useInvitedEvents`, the detail popover's event from a press or a link `useEventDetailTarget`, navigation, view state, month grid, drag, reminders, source events), Zustand stores, `lib/` (recurrence, custom recurrence, drag math, event form schema and seed, guest list helpers `guests.ts` and the add-guest schema `guest-schema.ts`, the Invitations pseudo-calendar `invitations.ts`, editor return, event-source ids), `types.ts`, `layout.ts` (event layout for the timed, all-day and month grids), `automation.ts`, and `seed.ts` (the sample-data seed script, declared as `seed: { script: 'seed' }` and exported as `./seed`))

## License

See the root TinyCld repository for licensing.
