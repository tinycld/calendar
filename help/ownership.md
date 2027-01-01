---
title: Calendar sharing and ownership
summary: Share a calendar, give it to another person, leave it or delete it
tags: [owner, sharing, members, roles, manager, delete, leave]
order: 10
---

## To open the settings of a calendar

In the sidebar, open the menu beside the calendar, then choose **Settings & sharing**.

The page shows the controls that you can use. To change, share, give or delete a calendar, you need full access to Calendar. A [guest of the organization](#guests-of-the-organization) can change their own color and leave.

## Owner and roles

Each calendar has one **owner**. The other persons with access are members, and each member has one role:

| Role | Can |
|---|---|
| **Manager** | Change the calendar and its members, and all that an editor can do |
| **Editor** | Add, change and delete events, and see private events |
| **Viewer** | Read events. A private event of another person shows only as **Busy** |

A viewer who made a private event, or who is a guest of it, sees the event.

You have a **personal calendar** from the start. You cannot delete it or give it away. A guest of the organization gets none.

## Guests of the organization

A guest of the organization with no set access to Calendar can use only the calendars that are shared with them, and the events that they are invited to.

- As a **Viewer**, the guest reads events and answers invitations.
- As an **Editor**, the guest also adds, changes and deletes events, and invites persons to them.
- The guest can change **Your color** and can leave the calendar.
- The guest cannot make, change, give or delete a calendar, cannot share one, and cannot be a **Manager**.
- A [rule](help://core:rules) of a guest does not run.
- A member who becomes a guest is an **Editor** of each calendar that they own or managed, also with full access.

An admin can set the access of a guest to **Read-only** or **None**. With full access, a guest can do what the role permits, but is never a Manager.

## To change a calendar

The owner and the managers can change **Name**, **Description** and the color of the calendar. Then choose **Save**.

A member can also choose **Your color**, which only that member sees.

## To share a calendar

The owner and the managers can do this.

1. Open the settings of the calendar.
2. Below **People**, choose **Add member**, or press `a`.
3. In **Search people**, type a name or an email address, then choose the person.
4. In **Role**, choose a role, then choose **Add**.

You can also add a guest of the organization, as a **Viewer** or an **Editor**.

To change a role or to remove a person, open the menu beside the person, then choose a role or **Remove from calendar**. You cannot change your own role.

## To give a calendar to another person

Only the owner can do this. The person must be a member of the calendar.

1. Open the menu beside the person.
2. Choose **Give this calendar to…**.
3. Choose **Give**.

The person becomes the owner, and you become a manager. A guest of the organization cannot get a calendar. A person without full access to Calendar cannot get one.

## To leave a calendar

Open its settings and choose **Leave this calendar**, then choose **Leave**. You then do not see its events any more. The owner cannot leave: give the calendar away first.

## To delete a calendar

Only the owner can do this. **Delete removes the calendar and all its events. You cannot undo this.**

1. Open the settings of the calendar.
2. Choose **Delete calendar**.
3. Choose **Delete**.

A large calendar takes some time. The page says that the calendar is being deleted, and it takes no new events.

## When a delete does not complete

The delete of a calendar with many events takes some time. If it cannot
complete, you get a notification. The calendar stays, but some of its events
can be gone. Delete the calendar again. If you cannot, ask an
administrator.

## When a person is removed from the organization

An owner or an admin of the organization [removes a member](help://core:organizations) and chooses what happens to the work.

**Give their work to another person:** that person becomes the owner of all calendars of the removed person, also of the personal calendar. This includes the private events. Members keep their access. A new owner whose [access to Calendar](#access-to-calendar) is **None** or **Read-only** also gets the calendars, but can manage them only after an admin gives that person full access. A guest of the organization cannot be the new owner.

**Keep their work:** on each calendar that other persons use, a manager becomes the owner. A guest of the organization never does. If such a calendar has no manager, the removal is refused. Make a member a manager first. The personal calendar stays with the removed account.

## When you delete your own account

See [Account settings](help://core:account-settings) for the steps.

On each calendar that other persons use, a manager becomes the owner. A manager with full access to Calendar comes first, then the manager who was added to the calendar first. A guest of the organization is not a candidate. If such a calendar has no manager, you cannot delete your account. Make a member a manager, or give the calendar away.

Your personal calendar stays with your account and does not get a new owner. If you shared it, you must also make a member a manager.

## Access to Calendar

An owner or an admin of the organization sets the [access of a person to each app](help://core:organizations).

- **Read-only:** you see your calendars and events. You cannot change them.
- **None:** you see nothing of Calendar, also not your own calendars and events, and a calendar app on your phone gets nothing. You get no new reminders and no new notifications of Calendar. The server keeps your data, and you see it again when you get access again.
