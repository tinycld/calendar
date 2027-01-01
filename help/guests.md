---
title: Inviting guests and answering invitations
summary: Add or remove an event's guests, and answer Yes, No, or Maybe to an event you are invited to.
tags: [guests, invite, rsvp, attendees, "yes no maybe"]
order: 30
---

## To invite guests to an event

1. Open the event editor: press **+ Create** (on a phone, the **+** button), or open an event and press the pencil.
2. In **Add guests**, type a name or an email address.
3. To add a person from the list below the field, press their name. The list shows the people of your organization, and your contacts when the Contacts app is installed.
4. To add an address that is not in the list, type the full address and press **Enter** or **Add**.
5. Press **Save**. Guests are not stored until you save the event. **Save** also adds an address that is still in the field.

Each new guest starts as **Awaiting**. A guest who uses the app sees the invitation in their calendar (see below) and gets an "Invitation" notification. To stop these notifications, turn off **Invitations to events** in **Settings → Notifications**.

## To remove a guest

1. Open the event and press the pencil.
2. Press the **×** next to the guest.
3. Press **Save**.

## To see who is coming

Open the event. Each guest shows their answer: **Yes**, **No**, **Maybe**, or **Awaiting**. The list updates while it is open, when a guest answers.

## To find events you are invited to

When your email address is on an event's guest list, the event shows in your calendar:

- If the event is on a calendar that is shared with you, it shows with that calendar.
- If not, it shows under **Invitations** in the sidebar, in grey. To hide these events, clear the **Invitations** check box. To show them again, select it.

## To answer an invitation

1. Open the event in the calendar.
2. Next to **Going?**, press **Yes**, **No**, or **Maybe**. With a keyboard, press `Y`, `N`, or `M`.

You can change your answer at any time. For a repeating event, the answer is for all of its events. You can answer if you are an owner, editor, or viewer of the event's calendar, or if the calendar is not shared with you at all.

A link in a notification about an event opens the calendar on the event's day with the event open, so you can answer at once.

**Going?** does not show for an event that came from a subscribed calendar: the next update of the subscription replaces its guest list, so an answer would not last.

You can also answer from a terminal with `tinycld calendar rsvp` (see [the command line](help://calendar:command-line)). A CalDAV app can change your answer only on a calendar you own or edit. Events from calendars that are not shared with you show in the app's read-only **Invitations** calendar, where you cannot answer: answer those in TinyCld.

## Who can change an event

Only an **Owner** or **Editor** of the event's calendar can edit, delete, or drag an event. If you only view the calendar, or you are a guest on an event from a calendar that is not shared with you, the event has no edit or delete buttons. When you create an event, you can only put it on a calendar that you own or edit.
