---
title: Calendar rules
summary: Create events automatically when something happens
tags: [rules, automation, workflow, reminders]
order: 100
---

Calendar takes part in [automation rules](help://core:rules) two ways: a rule
can start when an event is added, rescheduled, or removed, or when a
subscribed feed fails to sync, and any rule can create an event as one of its
actions.

## When an event is added

The trigger **An event is added** fires for every new event on any calendar you
belong to — not only events you created yourself. It also fires for an event
you are invited to as a guest, also on a calendar you do not belong to. It does
not fire for a private event whose details you cannot see (you are a viewer of
its calendar, did not create it, and are not a guest). You can filter on title,
location, start, end, all-day, which calendar it landed on, and whether it came
from a subscribed feed.

That last one matters if you subscribe to an external calendar. A feed sync can
import hundreds of events at once, so a rule that reacts to every new event
will react to all of them. Add the condition **From a subscribed feed is
false** to limit a rule to events people actually created.

## When an event moves or disappears

**An event is rescheduled** fires only when the start or end time changes —
editing a title or location is not a reschedule, so a rule watching for moves
stays quiet through ordinary edits.

**An event is removed** fires when an event is deleted.

Both cover the same events as **An event is added**: every event on a calendar
you belong to and every event you are invited to, but not a private event whose
details you cannot see.

## When a subscribed feed stops working

**A calendar feed fails to sync** fires when a subscribed calendar can't be
fetched — the URL moved, access was revoked, the server is down. Without a rule,
the calendar's owner gets only a "Calendar sync failed" notification; a rule
lets you act on the failure too.

It fires on the failure only, not when a feed recovers. Pair it with a
notification if you rely on a subscribed calendar being current.

## Creating an event from a rule

The action **Create an event** adds an event to your calendar. Instead of a
date, you say how far ahead it should start:

- **Starts in (days)** — 0 for today, 1 for tomorrow, and so on.
- **Duration (minutes)** — defaults to 30.
- **All day** — anchors the event to midnight UTC of that day rather than the
  current time. The event lasts that one day, and the duration is ignored.
- **Remind before (minutes)** — sends the usual event reminder. 0 or empty
  sets no reminder.

Title and description accept placeholders, so the event can describe whatever
started the rule. An empty title becomes "(untitled)".

The event goes on a calendar you own. If you own none, it goes on a calendar
where you are an editor. If you are only a viewer on every calendar, the rule
run fails.

## The recipe this exists for

**Turn a message into a reminder.** When a message arrives, if the subject
contains `invoice`, create an event titled `{{ subject }}` starting in 3 days
with a 60-minute reminder. The `{{ }}` button in the builder inserts the
placeholder.

This needs the mail package installed. If it isn't, that trigger simply won't
appear in the list.

## What rules can't do yet

- **Timing relative to an event.** "Fifteen minutes before this starts" isn't
  expressible — rules react to an event being *added or changed*, not to time
  passing. Use the event's own reminder for that.
- **A specific date.** Events are scheduled as an offset from now, not as a
  calendar date, because rule parameters carry no date arithmetic yet.
- **Changing an existing event.** A rule can create an event, but it can't find
  one and move it. Only the record that started the rule can be updated.
