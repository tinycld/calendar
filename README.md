# calendar

Shared calendars, events and reminders, in a TinyCld app on web, iOS and Android. A phone or computer reads and writes the same calendars over CalDAV.

This is a feature package. It lives in `packages/calendar/` of a TinyCld clone. It needs core and the `dav` package of the server.

## What it does

- Day, Week (3 days on a phone), Month and Schedule views.
- Events with a place, a description, guests, a repeat rule, a reminder, a Busy or Free status and a visibility.
- A short form and a full form to add an event. Drag to move an event or to change its length.
- Answers of guests: Yes, No and Maybe.
- Members of a calendar with the roles manager, editor and viewer. A private event shows as "Busy" to a viewer.
- Items of other packages on the calendar.
- Reminder notifications from the server, and in a web browser also notifications of the computer.
- CalDAV, and triggers and an action for automation rules.
- Help topics.

## Files

| Path | Content |
|---|---|
| `manifest.ts` | Name, version, peers, navigation entry and client slots |
| `schema.ts` | The collections and their rules |
| `schema/` | A copy of the rule term of core for the access level `none` |
| `migrations/` | The database migrations |
| `seed.ts` | Sample data, and the data of the test environments |
| `server/` | Server code: hooks, rules of write access, guests, reminders, notifications, automation, audit, the hand-over of calendars and the CalDAV entry. Its tests are beside the modules |
| `shared/` | Pure code for server and client: repeat rules, time zones, all-day events, colors |
| `lib/` | Client code with no component. Its tests are beside the modules |
| `hooks/`, `stores/` | The hooks and the UI state of the screens |
| `components/`, `routes/` | The screens |
| `client/` | The notification types and the key that opens the package |
| `tests/` | The e2e specs. `tests/measure/` has the speed measure |
| `help/` | The help topics in the app |

## CalDAV

The address is `/dav/`, and `/.well-known/caldav` leads there. A device signs in with the email address and an app password. `server/caldav.ts` gives the `dav` package the collections and the field of each property. See `help/caldav.md` for what syncs.

Not proved yet, and to prove before the change from the old app:

- A phone that connects over HTTPS. The iOS Calendar app of the simulator did not connect to the server by plain HTTP. `curl` with the same app password works.
- What a phone shows after an edit in the web app. The server can keep an old value in a line of the event that it does not change (G213).

## Command line

The package has no commands of its own. Use `ferrobase remote`: see `help/command-line.md`.

## Development

From the root of the clone:

```sh
pnpm run check
pnpm run e2e packages/calendar/tests/calendar-events.spec.ts
```

## Speed measure

`tests/measure/` measures the built web app and a real `ferrobase serve` with a new data directory and 5,000 events (the seed `test-many-events`, two years, about 200 in a month). It is not part of the normal e2e run.

- `speed.measure.ts`: the Month view, next month, save, CalDAV `PUT` and `calendar-query`, the memory of the server, and the bytes of a month of events with a large `ics`. Each time is the min, middle and max of 20 runs.
- `work.measure.ts`: the reminder job, the delete job, the busy-copy hook and the query plans, directly after the seed, after a second start, and with the limit of the hooks divided by 4. It takes some minutes, because a job starts at the next minute.

The first command builds the web app:

```sh
pnpm run e2e packages/calendar/tests/calendar-month-load.spec.ts
pnpm exec playwright test -c packages/calendar/tests/measure/playwright.config.ts
node packages/calendar/tests/measure/work.measure.ts
```

Measure on a quiet machine, and write `uptime` before and after.

The numbers of 2027-01-01 on an M4 Pro, with Ferrobase 3569d9f67. Each is the middle of 20 runs in ms. The new stack has three measures, at a load of 7 to 29. The old stack (PocketBase) has one, at a load of 14 to 23.

| Measure | New | Old |
|---|---|---|
| First Month view | 177, 182, 179 | 295 |
| Month button, Week view open | 83, 86, 85 | 230 |
| Next month | 77, 79, 79 | 205 |
| Save | 42, 46, 57 | 71 |
| CalDAV `PUT` | 3.1, 8.0, 3.0 | 2.5 |
| CalDAV `calendar-query`, one month | 32, 82, 33 | 131 |
| CalDAV `calendar-query`, whole calendar | 66, 147, 59 | 131, see below |
| Memory, MB: after a start with the data, idle | 265, 248, 276 | 63 |
| Memory, MB: after the seed and all measures | 432, 437, 432 | 116 |

The CalDAV numbers of the second measure are two times slower or more, and the cause is not known. The old stack ignored the time range of a `calendar-query` and sent all 1,000 events, so its one number is for both rows.

## License

AGPL-3.0-only.
