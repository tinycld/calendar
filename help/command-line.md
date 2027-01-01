---
title: Calendar from the command line
summary: Read and change your events from a terminal with ferrobase remote
tags: [cli, terminal, automation, script]
order: 110
---

To read or change events from a terminal, use `ferrobase remote`. Calendar has no commands of its own. The commands need the `ferrobase` program of your server's version, from your administrator.

## Sign in

Put your password in a variable, then sign in:

```
read -rs PASSWORD
printf '%s\n' "$PASSWORD" | ferrobase remote login --url https://{{server-host}} --email YOUR_EMAIL --password-stdin
ferrobase remote status
```

If your account has two-step verification, give the code of the second factor too:

```
read -rs PASSWORD
read -r CODE
printf '%s\n%s\n' "$PASSWORD" "$CODE" | ferrobase remote login --url https://{{server-host}} --email YOUR_EMAIL --password-stdin --mfa-code-stdin
```

## Times

`start` and `ends` are in milliseconds since 1 January 1970, UTC. To get the number for a time in UTC, add `000` to the result of this command.

On macOS:

```
date -j -u -f '%Y-%m-%d %H:%M:%S' '2027-03-01 09:00:00' +%s
```

On Linux:

```
date -u -d '2027-03-01 09:00' +%s
```

## List events

First, find the id of your calendar:

```
ferrobase remote record list calendar/calendars --fields name,personal_for --order name
```

Then list its events that start after a time:

```
ferrobase remote record list calendar/events --where '{"calendar":{"_eq":"CALENDAR_ID"},"start":{"_gte":1803891600000}}' --order start --fields title,start,ends --limit 20
```

A repeated event shows one time, with the start of its first date. To find it, leave out the `start` part.

## Add an event

Each event needs a calendar, a start, an end and a new UID:

```
ferrobase remote record create calendar/events --data '{"calendar":"CALENDAR_ID","title":"Dentist","start":1803891600000,"ends":1803895200000,"ical_uid":"'"$(uuidgen)"'"}'
```

The answer has the `id` of the event. Other fields are `location`, `description`, `reminder_minutes`, `recurrence` (such as `FREQ=WEEKLY`) and `visibility` (`default`, `public` or `private`).

For an all-day event, add `"all_day":true`. `start` is then midnight UTC of the first day, and `ends` is midnight UTC of the day after the last day.

## Change an event

```
ferrobase remote record update calendar/events EVENT_ID --data '{"title":"Dentist, second visit","location":"Room 4"}'
ferrobase remote record update calendar/events EVENT_ID --data '{"start":1803898800000,"ends":1803902400000}'
```

A change of a repeated event is for all its dates.

## Delete an event

**This deletes the event for good. You cannot get it back.**

```
ferrobase remote record delete calendar/events EVENT_ID --yes
```

## Scripts

Add `--json` to get one JSON document.

```
ferrobase remote --json record list calendar/events --fields title --limit 5
```

## Sign out

```
ferrobase remote logout
```
