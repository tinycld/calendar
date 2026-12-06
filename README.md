# @tinycld/calendar

Shared calendars — with day, week, month, and schedule views, recurring events, guest management, RSVPs, reminders, external subscriptions, and a native CalDAV endpoint.

Part of [TinyCld](https://tinycld.org/) — the open-source, self-hosted Google Workspace alternative.

## Features

- **Multiple calendars.** Each user can own any number of calendars and be invited to others as owner, editor, or viewer.
- **Calendar settings & sharing.** **Settings & sharing** in a calendar's sidebar menu opens `screens/settings/[id].tsx`. An owner can rename the calendar, add people (search by name or email, pick a role), change a member's role, and remove a member. The last owner cannot be demoted or removed. Other members see the member list read-only. The components are in `components/sharing/` (`MembersSection`, `MemberRow`, `AddMemberDialog`, `roles.ts`).
- **Day, Week, Month, Schedule views.** Color-coded, with a live "now" indicator and all-day event bar. The Schedule view is keyboard-navigable (`j` / `k` to move, `Enter` to open). Pressing a date in the Month view opens that day in the Day view. On a phone the Week view shows 3 days, is labelled **3 Day**, and the previous / next arrows step by 3 days.
- **Sidebar.** On a phone, the view picker (**Schedule**, **Day**, **3 Day**, **Month**). A mini calendar to jump to a date, **+ Create** (desktop; a phone gets a floating button that opens the event editor), **Subscribe to calendar**, and **Connect a device** (opens the `calendar:caldav` help topic). Calendars are grouped as **My calendars**, **Other calendars**, and **Subscribed calendars**; a subscription whose last sync failed shows a warning icon and the error text (`components/CalendarList.tsx`). Each calendar's menu has **Display this only**, **Settings & sharing**, a color grid, and **Delete calendar** / **Remove subscription**; for a subscription it also shows "Synced N ago", the last error, **Refresh now**, and **Copy URL** (`components/CalendarMenu.tsx`).
- **Event details.** Pressing an event opens a popover with edit and delete actions; both are hidden for an event on a subscribed calendar (`components/EventDetailPopover.tsx`).
- **Recurring events.** Daily, weekly, monthly, yearly — stored as iCalendar RRULEs so they round-trip through CalDAV. The **Custom...** dialog sets an interval of 1–99, the weekdays, monthly by day of month or by weekday position, and an end of never, on a date, or after 1–999 occurrences (`lib/custom-recurrence.ts`).
- **Drag to reschedule.** In the Day and Week views, drag an event to move it (left or right in Week view changes the day), or drag its bottom edge to resize it. Both snap to 15 minutes and save on release. Recurring events and events on subscribed calendars cannot be dragged (`hooks/useEventDrag.ts`, `lib/drag-math.ts`, `help/dragging-events.md`).
- **Guests & RSVP.** Events carry a guest list of email addresses with `accepted` / `declined` / `tentative` / `pending` status and organizer vs. attendee roles. The web app shows the guest list but cannot edit it or RSVP (`components/EventGuestList.tsx` is display-only, and new events are created with no guests). Add guests with `tinycld cal add --guest` or from a CalDAV client; RSVP with `tinycld cal rsvp`.
- **Reminders.** Per-event reminder offsets flow through the app shell's unified notification bus (toast + drawer + Expo push).
- **Busy / free & visibility.** Each event has a busy / free status and a visibility of `default`, `public`, or `private`. Both are stored and synced over CalDAV, but nothing enforces visibility: every member of the calendar sees a private event's full details.
- **Calendar colors.** Each member sets their own color per calendar. Colors are not limited to a palette; the shared picker offers 17 preset swatches. A CalDAV client may set `#RRGGBB` or `#RRGGBBAA`: the value is stored lowercase with the alpha dropped as the caller's own color, an empty value clears it (the calendar's color is used), and any other value is refused with 409. Only an owner can set it over CalDAV (a PROPPATCH needs the calendar update rule, which is owner-only), and the color is not sent back to CalDAV clients.
- **Calendar subscriptions.** Subscribe to any external `.ics` URL (holidays, sports schedules, teammate calendars). A `webcal://` URL is changed to `https://`, and a Google Calendar sharing link to its public `.ics` feed. The server refreshes each feed every 15 minutes; **Refresh now** syncs one at once. Only events from 1 year ago to 2 years ahead are imported (a recurring event is kept unless it ended more than a year ago). A feed may be at most 10 MB, and a URL whose host resolves to a private or internal address is refused. When a sync fails, the calendar's owner gets a "Calendar sync failed: <name>" notification. The poller stops retrying a feed whose error starts with `HTTP 401`, `403`, `404`, or `410`, or whose error is older than 7 days (`server/subscription.go`).
- **Invite notifications.** A user added to a calendar with any role but owner gets a "You were added to calendar" notification (`registerInviteNotification` in `server/register.go`).
- **CalDAV sync.** Native `/calendar/` endpoint. Apple Calendar, GNOME Calendar, DAVx5, Thunderbird — any CalDAV client just works.
- **Real-time updates.** Edits from any client appear instantly in every other session.
- **Quick create.** Tap a time slot in the Day or Week view, tap an empty day in the Schedule view (the event starts at 9:00), or press `Shift+C` in the Schedule view, to create an event in a sheet without leaving the grid.
- **iCalendar export / import.** `GET /api/calendar/export` streams a calendar as an `.ics` file and `POST /api/calendar/import` upserts one back, matching events on `ical_uid` so a re-import updates rather than duplicates (`server/ics_endpoints.go`). Export needs membership in any role; import needs owner or editor — a viewer may export but not import.
- **Search.** `server/search.go` keeps an FTS index over title, description, and location and registers a federated search source, so events show up in the app's cross-package palette (`/`, scoped with a `calendar:` chip) and in `tinycld search`.
- **Contributed event sources.** `eventSourceHost: true` in the manifest lets other packages place read-only items on the grid (e.g. card due dates) with a per-feed visibility toggle in the sidebar — `components/EventSourcesHost.tsx`, `components/EventSourceToggles.tsx`, `hooks/useSourceEvents.ts`.

## Automation rules

Four triggers and one action, published to the automation-rules engine:

- **`calendar:event-added`** — "An event is added". A `calendar_events` create, ownerField `created_by`. Condition fields: `title`, `location`, `start`, `end`, `all_day`, `calendar`, `from_subscription`. Filter on `from_subscription` false to ignore the hundreds of events a feed sync can import at once.
- **`calendar:event-rescheduled`** — "An event is rescheduled". An update watching `start` and `end` only, so editing a title or location stays quiet. ownerField `created_by`. Condition fields: `title`, `location`, `start`, `end`, `all_day`, `calendar`.
- **`calendar:event-removed`** — "An event is removed". A delete, ownerField `created_by`. Condition fields: `title`, `location`, `start`, `end`, `calendar`.
- **`calendar:feed-sync-failed`** — "A calendar feed fails to sync". A `calendar_calendars` update watching `subscription_error`. Condition fields: `name`, `subscription_error`, `subscription_url`. Without a rule, the only signal is the owner's "Calendar sync failed" notification; the trigger lets a rule act on the failure too.
- **`calendar:create-event`** — "Create an event". A `kind: 'native'` action with `title`, `description`, `starts_in_days` (number), `duration_minutes` (number), `all_day` (boolean), and `reminder_minutes` (number) params. It is scheduled as an offset from now rather than a calendar date because rule params carry no date arithmetic. An empty title becomes `(untitled)`. An empty, non-numeric, or negative `duration_minutes` becomes 30, and an empty or non-numeric `starts_in_days` becomes 0 (today). An all-day event starts at midnight UTC. A `reminder_minutes` of 0 or less sets no reminder. The event goes on a calendar the rule owner owns, else on one where they are editor; when they have only viewer memberships, the run fails.

`server/automation.go` holds the server-side pieces: `eventOwnerResolver` fans out over `calendar_members` (superseding the ownerField fallback) on the three event triggers; `calendarOwnerResolver` plus a `calendarSyncFailed` filter handle feed-sync-failed; and `actionCreateEvent` routes its write through `MarkEngineWrite`, because `calendar:event-added` watches the very collection it creates into.

Rules are declared with `automation: { definitions: 'automation' }` in `manifest.ts` plus a `"./automation"` entry in the `package.json` exports map; the catalog lives in `tinycld/calendar/automation.ts`. In-app help is `help/rules.md`. See [Automation rules](https://tinycld.org/docs/automation-rules) and [the automation anatomy reference](https://tinycld.org/docs/anatomy/automation).

## Protocol

| Protocol | RFC       | Port | Purpose                         |
|----------|-----------|------|---------------------------------|
| CalDAV   | RFC 4791  | 443  | Read/write calendars & events   |

## Relationship to the app shell

`@tinycld/calendar` is a feature package for the [TinyCld app shell](https://github.com/tinycld/tinycld). The shell nests `@tinycld/core` (auth, routing, storage, UI primitives) at `tinycld/core/`. The app shell ships with **no** feature packages; install this one to add a Calendar app.

This package contributes:

- **Screens** — routes at `/a/calendar`: `index` (the calendar grid), `[id]` (event editor), `settings/[id]` (calendar settings & sharing), under `_layout` (header, quick-create sheet, event-detail popover).
- **Provider** — mounts client-side reminder scheduling (`EventReminders` → `useEventReminders`): OS notifications for upcoming events in visible calendars. Memberships load in `hooks/useCalendarData.ts`; visible-calendar state is the `calendar-ui-store` Zustand store.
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

`<cal>` is a calendar id or name. `add` also takes `--end` (default: one hour after the start), `--all-day`, `--location`, `--description`, `--guest <email>` (repeatable), `--recurrence daily|weekly|monthly|yearly`, `--reminder <minutes>`, and `--busy busy|free`.

Reading requires membership in any role, but writing requires owner or editor — `calendar list`'s ROLE column is the only advance indication of which you have. `rsvp` is refused if you are not on the guest list.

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

- `manifest.ts` — single source of truth for capabilities (routes, nav, sidebar, slots, eventSourceHost, provider, collections, migrations, automation, seed, help, server module, cli, hooks, repository, peerVersions)
- `package.json` — name and exports map; framework deps come from the workspace root, and the `@tinycld/core` pin lives in `manifest.ts` as `peerVersions`
- `tsconfig.json` — thin extend of the app shell's package tsconfig base
- `vitest.config.ts`, `playwright.config.ts` — test configs that extend the app shell's
- `pb-migrations/` — PocketBase migrations
- `pb-hooks/` — server-side TS hooks. `calendar.pb.ts` holds only a no-op `onRecordCreate` and a commented-out `caldavHook` example; it registers no interception points. Add a `*.pb.ts` here to extend calendar behavior
- `server/` — Go server module: `register.go` (wires everything, including `oauth.RegisterPackage`; also holds the CalDAV field map `calDAVSource`, the membership guards, and the invite notification), `subscription.go` (subscription poller), `reminders.go` (reminder scheduler), `recurrence_until.go` (hook that computes `recurrence_until` from a recurrence's `UNTIL`), `lifecycle.go` (personal calendar for a new non-guest user), `offboard.go` (hands over calendars a leaver alone owns), `automation.go`, `search.go` (FTS index + federated search source), `ics_endpoints.go` (iCalendar export/import routes), and `oauth_scopes.go` (`oauthPackage()`: the OAuth scope set)
- `cli/` — Go source for this package's `tinycld` command group
- `help/` — in-app help topics (markdown + frontmatter)
- `tests/` — Playwright e2e specs and package-level vitest tests. More vitest tests sit beside the source (`tinycld/calendar/layout.test.ts`, `lib/*.test.ts`, `components/sharing/add-member-schema.test.ts`); Go tests are `server/*_test.go` and `cli/*_test.go`
- `tinycld/calendar/` — TypeScript source (screens including `settings/[id].tsx`, provider, sidebar, collections, `components/` (the view grids, event blocks and drag ghost, event form and popover, quick create, recurrence picker, calendar list and menu, mini calendar, subscription dialog, FAB, the sharing components in `components/sharing/`, and the event-source host components), `hooks/` (calendar data, events, navigation, view state, month grid, drag, reminders, source events), Zustand stores, `lib/` (recurrence, custom recurrence, drag math, event form schema and seed, editor return, event-source ids), `types.ts`, `layout.ts` (event layout for the timed, all-day and month grids), `automation.ts`, and `seed.ts` (the sample-data seed script, declared as `seed: { script: 'seed' }` and exported as `./seed`))

## License

See the root TinyCld repository for licensing.
