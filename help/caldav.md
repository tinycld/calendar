---
title: Connecting a calendar app (CalDAV)
summary: Sync your calendars with the calendar of a phone or computer
tags: [caldav, sync, apple-calendar, davx5, thunderbird, gnome, phone]
order: 80
---

## What you need

- The address: `https://{{server-host}}/dav/`
- Your user name: the email address of your account.
- A password: make an [app password](help://core:security-app-passwords).

Some apps need only the server name, `{{server-host}}`.

## iPhone, iPad and Mac

1. Open the settings of your calendar accounts, and add an account of the type **CalDAV**.
2. Server: `{{server-host}}`.
3. Type your email and the app password.

## Android with DAVx5

1. In DAVx5, add an account with a URL and a user name.
2. Base URL: `https://{{server-host}}/dav/`.
3. Type your email and the app password.
4. Turn on the calendars that you want to sync.

## Thunderbird and GNOME

Add a CalDAV calendar. Use the address `https://{{server-host}}/dav/`, your email and the app password.

## If you set up an account before

An account with an address that ends in `/calendar/` does not work any more. Remove it from the device, then add it again with the address above.

## Your calendars on the device

The device shows your own calendars and the calendars that are shared with you. On a calendar where you are a **Viewer**, you can read and you cannot change. A private event of another person shows there only as **Busy**, with its time.

A calendar that you make on the device is also a calendar in TinyCld. A [guest of the organization](help://calendar:ownership) cannot make one. A color that you set on the device is your own color: other persons keep theirs.

An event that you are a guest of, on a calendar that is not shared with you, does not show on the device. There is no "Invitations" calendar there. Open TinyCld to see it and to answer.

## What syncs

Title, description, place, start, end, all day, time zone, repeat and the Busy or Free status sync in both directions.

## What does not sync yet

- **Guests.** Guests of TinyCld do not show on the device, and guests that you add on the device do not show in TinyCld.
- **Reminders.** A reminder of TinyCld is not an alarm on the device. An alarm of the device does not show in TinyCld, and TinyCld sends no reminder for it.
- **One date of a repeated event.** If you move, change or delete only one date on the device, TinyCld still shows that date as before.

## Private events

If you mark an event as private on the device, it is also private in TinyCld.

**The other direction does not work yet.** An event that you make private in TinyCld has no private mark on the device. If you copy it there into another calendar, **the copy can be public**.

## Access to Calendar

The access that an admin gives you to Calendar also applies to the device.

- **Read-only:** the device shows your calendars. The server refuses each change with the error **403**.
- **None:** the device gets no calendar and no event. To a request for a calendar or an event that the device knows, the server answers **404**. To a request for a new calendar, it answers **403**. A device can then remove its copy. The calendars come back when you get access again.

## To delete a calendar

Only the owner can delete a calendar. **This removes all its events for good.**

A device cannot delete your personal calendar. It also cannot delete a calendar with more than 100 events and guests together. A private event counts two times, because of its **Busy** copy. Delete a large calendar in TinyCld: see [Calendar sharing and ownership](help://calendar:ownership).

## If it does not connect

- Type your email address as the user name.
- Use an app password. With two-step verification on, the password of your account does not work.

## See also

- [Inviting guests and answering invitations](help://calendar:guests)
- [Reminders](help://calendar:reminders)
