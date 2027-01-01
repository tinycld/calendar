---
title: Calendar rules
summary: Start a rule from an event, or let a rule make an event
tags: [rules, automation, workflow]
order: 100
---

A [rule](help://core:rules) can start when an event is added, moved or removed. A rule can also make an event.

## When an event is added

**An event is added** starts for each new event of a calendar that is yours or shared with you, also when another person made it. It also starts for an event that you are a guest of.

A personal rule does not start for a private event that you cannot see. You can set conditions on the title, place, start, end, all day and calendar.

A **rule of the organization** sees each event, **also private events** of other persons.

## When an event is moved or removed

**An event is rescheduled** starts only when the start or the end changes. A new title or place does not start it.

**An event is removed** starts when a person deletes an event. The guests of the event are removed with it. So a rule of a guest does not start for the removal.

## To make an event from a rule

Add the action **Create an event**. Fill in:

- **Title** and **Description.** You can put fields of the trigger in them. An empty title gives "(untitled)".
- **Starts in (days):** 0 is today, 1 is tomorrow. The event starts at the time of day when the rule runs.
- **Duration (minutes):** 30 if you leave it empty.
- **All day:** choose **yes** for an event of one day, which starts at midnight UTC. The duration then has no effect.
- **Remind before (minutes):** 0 or empty gives no reminder.

The event goes into your personal calendar. If you cannot write there, it goes into another calendar of yours, or into one where you are a manager or an editor. With no such calendar, or without full access to Calendar, the action is skipped.

## What a rule cannot do

- Start some time before an event. For that, use the [reminder](help://calendar:reminders) of the event.
- Set an event on a fixed date. A rule counts days from the day when it runs.
- Find an event and change it.
