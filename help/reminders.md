---
title: Reminders
summary: Get a notification some minutes before an event starts
tags: [reminder, notification, alert, alarm]
order: 35
---

## To set a reminder

1. Open the event form.
2. In **Reminder (minutes)**, type how many minutes before the start. A new event has 30. Type 0 for no reminder.
3. Choose **Save**.

The reminder is a part of the event. All persons of the calendar and all guests with an account get it. For a private event, a viewer gets it only when they made the event or are a guest of it.

## Where you get it

The server sends a notification for each date of the event. It shows in [your notifications](help://core:notifications), and on your phone when you turned on the notifications of the app. If you choose a shorter time after the notification came, and that time is still to come, a second one comes.

To stop the reminders, turn off **Event reminders** in **Settings → Notifications**. A person who has no access to Calendar gets no reminders.

## In a web browser

A browser can also show a notification of the computer. In the event form, choose **Show reminders on this device**, then allow it when the browser asks. The button is there only before you answered the browser. If you blocked notifications, allow them in the site settings of the browser.

- The browser shows it only while TinyCld is open, and after you opened Calendar there.
- The **Event reminders** switch also stops this notification. After you turn it off, open Calendar one time. Until then, a reminder that was planned before can still show.
- With Calendar open in two tabs, one reminder shows one time.
- After the computer sleeps, a reminder can show late. When the event ended during the sleep, the reminder can be lost.
- Stay in Calendar to keep the planned reminders correct. In another app of TinyCld, a reminder can still show for an event that was moved or deleted.
- Chrome on Android shows none, so the button is not there. Use the app on your phone.

## Known faults for now

- After a change of the clocks (summer time), the notification of the server for a repeated event can come one hour early or late.
- For an all-day event, the minutes count back from midnight UTC, not from midnight at your place.
