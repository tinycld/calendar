---
title: Connecting a calendar client (CalDAV)
summary: Sync your calendars with Apple Calendar, Thunderbird, DAVx5, or GNOME Calendar
tags: [caldav, sync, apple-calendar, davx5, thunderbird, gnome, mobile]
order: 80
---

## What CalDAV gives you

CalDAV is a standard for syncing calendars. Once you connect a CalDAV client to TinyCld:

- **Two-way sync** — an event created on your phone shows up in the web UI within seconds, and vice versa.
- **Every calendar you're a member of** appears in your client — personal and shared. Your role carries over: on a calendar where you're a viewer, clients see the events but writes are refused.
- **Offline access** — most clients cache locally and sync when back online.
- Anything on your OS that reads the system calendar (widgets, meeting joins, notifications) can use your TinyCld events.

## Connection settings

| Setting | Value |
|---|---|
| **Server** | `{{server-host}}` |
| **Endpoint URL** (clients that ask for one) | `https://{{server-host}}/dav/calendar/` |
| **Username** | your TinyCld username |
| **Password** | your TinyCld password, or an [app password](help://core:security-app-passwords) if two-step verification is on |

The server is your TinyCld web address — the hostname in your browser's address bar, shown above. Most clients auto-discover the rest via `/.well-known/caldav`; your calendars live under `/dav/calendar/u/cal/`.

If you connected a client before, with the address `https://{{server-host}}/calendar/`, you do not need to change it: that address still works.

## Connecting Apple Calendar (macOS)

1. Open **Calendar**.
2. **Calendar → Settings → Accounts → +**.
3. Pick **Other CalDAV Account…**, click **Continue**.
4. Account Type: **Automatic**.
5. Username: your TinyCld username.
6. Password: your TinyCld password.
7. Server address: `{{server-host}}` (no `https://`, no path — Calendar auto-discovers via `/.well-known/caldav`).
8. Click **Sign In**.

Each TinyCld calendar you're a member of appears in the sidebar under the new account.

## Connecting Apple Calendar (iOS / iPadOS)

1. **Settings → Calendar → Accounts → Add Account → Other → Add CalDAV Account**.
2. Server: `{{server-host}}`.
3. User Name: your TinyCld username.
4. Password: your TinyCld password.
5. Description: anything you like (e.g. "TinyCld").
6. Tap **Next** — iOS validates and finishes setup.

## Connecting DAVx5 (Android)

DAVx5 is the standard third-party CalDAV/CardDAV client for Android.

1. Open **DAVx5** and tap **+ Add account**.
2. Choose **Login with URL and user name**.
3. Base URL: `https://{{server-host}}/dav/calendar/`.
4. User name: your TinyCld username.
5. Password: your TinyCld password.
6. Tap **Login**, then **Create account**.
7. Open the account's **CALDAV** tab and enable the calendars you want synced.

DAVx5 exposes them to Android's system calendar; any calendar app picks them up.

## Connecting Thunderbird

1. **Calendar → New Calendar → On the Network**.
2. Username: your TinyCld username.
3. Location: `https://{{server-host}}/dav/calendar/`.
4. Click **Find Calendars**, enter your password when prompted.
5. Tick the calendars to subscribe to, then **Subscribe**.

## Connecting GNOME Calendar / Evolution

1. Open **Evolution** (or **GNOME Online Accounts** in Settings).
2. **Edit → Accounts → Add → CalDAV**.
3. URL: `https://{{server-host}}/dav/calendar/`.
4. Username: your TinyCld username.
5. Click **Find** to discover the calendars, then check the ones you want.

GNOME Calendar reads from Evolution's calendars, so they appear there automatically.

## What's synced

Events sync with their title, description, location, start/end times, all-day flag, recurrence rule, guests, reminder, and busy/visibility status. Calendar names and descriptions sync too.

A **private** event syncs in full only to the person who created it, to the calendar's owners and editors, and to the people invited to it. Other members get only the time, titled "Busy" — the same as in the web app. A search, filter, or sort order does not show them the hidden details either.

If you are invited to an event on a calendar you are not a member of, your client shows it in a read-only calendar named **Invitations**. Answer the invitation in the TinyCld app; the client cannot change events in that calendar.

Membership and roles are **not** manageable over CalDAV — invite people and change roles in the web UI. A color you set in a CalDAV client becomes your own color for that calendar in TinyCld, whatever your role; other members keep their own colors. Your client shows your own color, or the calendar's color if you have not picked one. Only an owner can rename a calendar from a client.

## Troubleshooting

- **Auth failed** — use your TinyCld sign-in credentials (username, and your regular password). There is no separate "CalDAV password". With two-step verification on, use an [app password](help://core:security-app-passwords).
- **Client can't find the account** — enter the server as `{{server-host}}` with no path and let the client auto-discover, or give the full endpoint `https://{{server-host}}/dav/calendar/` in clients that want a URL.
- **Edits are refused on one calendar** — check your role there: viewers can read but not write. A deployment can also [restrict CalDAV writes with a server-side hook](help://calendar:caldav-hooks).

## See also

- [Customizing CalDAV behavior](help://calendar:caldav-hooks) (admin)
- [Dragging events](help://calendar:dragging-events)
