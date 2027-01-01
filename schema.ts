import {
    and,
    bool,
    collection,
    date,
    defineSchema,
    enumOf,
    eq,
    exists,
    inList,
    int,
    isNull,
    ne,
    not,
    or,
    type RuleExpr,
    relation,
    session,
    text,
    user,
} from '@ferrobase/client/schema'
import { mayReadPackage } from './schema/package-level'

// A person with the level `none` in Calendar reads nothing of it, also not the own data, so each read rule has this
// term. It is no rule by itself. `event_reminders` has no read rule, so no user reads it: a rule of the term alone would
// open it. With the term, the read rules of `events` and `guests` have 8 of the 8 `exists` that a rule can have
const ofUsers = (rule: RuleExpr): RuleExpr => and(rule, mayReadPackage('calendar'))

// Only server code with full authority writes such a field
const ofServer = { write: () => or() }

// The session kind `server` is each server code that acts as a user: `db.as(user)` of any package, and the DAV sign-in.
// It does not mean "DAV". So no automation action of this package may set a field with one of these rules, or give `ics`
// or `ics_mark`: each read with `db.as(user)` gets them.
const ofServerSession = () => eq(session.kind, 'server')
// No client writes the field
const serverWrites = { write: ofServerSession }
// No client writes or gets the field: the web app does not use it, and a stored text can be many MB
const serverOnly = { read: ofServerSession, write: ofServerSession }

type Ref = Parameters<typeof eq>[0]
type Role = 'manager' | 'editor' | 'viewer'

// A rule names the roles that it allows. "not a viewer" would give each new role the same right
const owns = (calendar: Ref) =>
    exists(calendars, c => and(eq(c.id, calendar), eq(c.owner, user.id)))
const isMember = (calendar: Ref) =>
    exists(members, m => and(eq(m.calendar, calendar), eq(m.user, user.id)))
const hasRole = (calendar: Ref, role: Role) =>
    exists(members, m => and(eq(m.calendar, calendar), eq(m.user, user.id), eq(m.role, role)))
// For what a manager reads of the events and the guests
const manages = (calendar: Ref): RuleExpr => or(owns(calendar), hasRole(calendar, 'manager'))
// A guest of the organization has no calendar of their own, and is never a Manager. A member who becomes a guest can
// still be the owner or have a row `manager`, and is then an editor of that calendar
const isNoGuest = (): RuleExpr => inList(user.role, ['owner', 'admin', 'member'])
// The managing rights: the calendar, its members and the address of its feed
const runs = (calendar: Ref): RuleExpr =>
    and(or(owns(calendar), hasRole(calendar, 'manager')), isNoGuest())
const isGuestOf = (event: Ref) => exists(guests, g => and(eq(g.event, event), eq(g.user, user.id)))
const hasRoleInOwnWrites = (calendar: Ref, role: Role) =>
    exists(members, m => and(eq(m.calendar, calendar), eq(m.user, user.id), eq(m.role, role)), {
        through: [calendars, (c, m) => and(eq(c.id, m.calendar), eq(c.is_subscribed, false))],
    })
// Who can write the events and the guests. A feed fills a subscribed calendar, so no user writes it
const writes = (calendar: Ref): RuleExpr =>
    or(
        exists(calendars, c =>
            and(eq(c.id, calendar), eq(c.owner, user.id), eq(c.is_subscribed, false))
        ),
        hasRoleInOwnWrites(calendar, 'manager'),
        hasRoleInOwnWrites(calendar, 'editor')
    )
// A calendar that is being deleted takes no event. A rule cannot ask if a date is null in `exists`, so it is a bool
const isKept = (calendar: Ref) =>
    exists(calendars, c => and(eq(c.id, calendar), eq(c.is_deleting, false)))
const writesEvents = (calendar: Ref): RuleExpr => and(writes(calendar), isKept(calendar))
// The owner deletes the events of a calendar that is being deleted, also of a subscribed one
const emptiesIt = (calendar: Ref): RuleExpr =>
    and(
        exists(calendars, c =>
            and(eq(c.id, calendar), eq(c.owner, user.id), eq(c.is_deleting, true))
        ),
        isNoGuest()
    )

const calendars = collection({
    fields: {
        owner: relation('users', { required: true, onDelete: 'cascade', offboard: 'reassign' }),
        // The user whose personal calendar this is. Null for each other calendar
        personal_for: relation('users', { onDelete: 'setNull' }),
        name: text({ required: true }),
        description: text(),
        color: text(),
        // An IANA zone: `dav` uses it for a time with no zone
        timezone: text(),
        sort: int(),
        is_subscribed: bool({ required: true, default: false }),
        // `calendar.deleteCalendar` sets it while a job deletes the events
        is_deleting: bool({ required: true, default: false }),
    },
    indexes: [{ fields: ['owner'] }, { fields: ['personal_for'], unique: true }],
    rules: {
        read: (calendar): RuleExpr =>
            ofUsers(or(eq(calendar.owner, user.id), isMember(calendar.id))),
        create: (calendar): RuleExpr => and(eq(calendar.owner, user.id), isNoGuest()),
        // `server/members.ts` keeps `owner`
        update: (calendar): RuleExpr =>
            and(or(eq(calendar.owner, user.id), hasRole(calendar.id, 'manager')), isNoGuest()),
        delete: (calendar): RuleExpr => and(eq(calendar.owner, user.id), isNoGuest()),
    },
    fieldRules: { personal_for: ofServer, is_subscribed: ofServer, is_deleting: ofServer },
})

// The owner of a calendar has no row here
const members = collection({
    fields: {
        calendar: relation('calendars', { required: true, onDelete: 'cascade' }),
        user: relation('users', { required: true, onDelete: 'cascade' }),
        role: enumOf(['manager', 'editor', 'viewer'], { required: true }),
        color: text(),
        // The removal of an owner with no new owner takes the oldest manager
        added_at: date(),
    },
    indexes: [{ fields: ['calendar', 'user'], unique: true }, { fields: ['user'] }],
    rules: {
        read: (member): RuleExpr =>
            ofUsers(or(eq(member.user, user.id), owns(member.calendar), isMember(member.calendar))),
        // `ne`: the create check counts the new row too. Without it, a user could add the own row as a manager
        create: (member): RuleExpr => and(ne(member.user, user.id), runs(member.calendar)),
        // `server/members.ts` keeps `calendar`, `user` and `color`
        update: (member): RuleExpr => or(eq(member.user, user.id), runs(member.calendar)),
        delete: (member): RuleExpr => or(eq(member.user, user.id), runs(member.calendar)),
    },
    // Judged on the stored row: no user changes the own role
    fieldRules: { role: { write: member => ne(member.user, user.id) }, added_at: ofServer },
})

// No client writes a busy copy
const realRow = (event: { is_busy_copy: Ref }, rule: RuleExpr): RuleExpr =>
    and(eq(event.is_busy_copy, false), rule)

const events = collection({
    fields: {
        calendar: relation('calendars', { required: true, onDelete: 'cascade' }),
        created_by: relation('users', { onDelete: 'setNull' }),
        title: text(),
        description: text(),
        location: text(),
        start: date({ required: true }),
        ends: date({ required: true }),
        all_day: bool({ required: true, default: false }),
        timezone: text(),
        recurrence: text(),
        recurrence_end: date(),
        status: text(),
        busy_status: text(),
        organizer_email: text(),
        visibility: enumOf(['default', 'public', 'private'], {
            required: true,
            default: 'default',
        }),
        reminder_minutes: int(),
        // A busy copy: the row that a viewer reads in place of the private event `busy_for`
        is_busy_copy: bool({ required: true, default: false }),
        busy_for: relation('events', { onDelete: 'cascade' }),
        ical_uid: text({ required: true }),
        kind: enumOf(['VEVENT'], { required: true, default: 'VEVENT' }),
        // The text as a phone stored it. An attachment makes it large, so it has the limit of one object of `dav`
        ics: text({ maxBytes: 10_485_760 }),
        ics_mark: text(),
        dav_name: text(),
        updated: date(),
    },
    indexes: [
        { fields: ['calendar', 'start'] },
        { fields: ['calendar', 'recurrence_end'] },
        { fields: ['calendar', 'dav_name'], unique: true },
        { fields: ['calendar', 'ical_uid'], unique: true },
        { fields: ['busy_for'], unique: true },
    ],
    search: { fields: ['title', 'description', 'location'], analyzer: 'words' },
    rules: {
        read: (event): RuleExpr =>
            ofUsers(
                or(
                    and(
                        eq(event.is_busy_copy, false),
                        or(
                            manages(event.calendar),
                            hasRole(event.calendar, 'editor'),
                            and(
                                or(ne(event.visibility, 'private'), eq(event.created_by, user.id)),
                                isMember(event.calendar)
                            ),
                            isGuestOf(event.id)
                        )
                    ),
                    and(
                        eq(event.is_busy_copy, true),
                        // `ne` on null is unknown: the author of a private event can be removed
                        or(isNull(event.created_by), ne(event.created_by, user.id)),
                        hasRole(event.calendar, 'viewer'),
                        // A viewer who is a guest reads the event itself
                        not(isGuestOf(event.busy_for))
                    )
                )
            ),
        create: (event): RuleExpr => realRow(event, writesEvents(event.calendar)),
        // Judged on the stored and on the new row: a move needs the right in both calendars
        update: (event): RuleExpr => realRow(event, writesEvents(event.calendar)),
        delete: (event): RuleExpr =>
            realRow(event, or(writes(event.calendar), emptiesIt(event.calendar))),
    },
    fieldRules: {
        // Not given on a busy copy: it would tell a viewer who made the private event
        // A MOVE of `dav` checks the create rules on the stored row, which has a creator. So each session of the kind
        // `server` passes, and `server/events.ts` keeps the value
        created_by: { read: event => eq(event.is_busy_copy, false), write: ofServerSession },
        is_busy_copy: ofServer,
        busy_for: ofServer,
        ics: serverOnly,
        ics_mark: serverOnly,
        dav_name: serverWrites,
    },
})

// The row is in the calendar of its event. Without this, a writer of one calendar could name an event of another one
const inCalendarOfEvent = (guest: { event: Ref; calendar: Ref }) =>
    exists(events, e => and(eq(e.id, guest.event), eq(e.calendar, guest.calendar)))

// A field write rule is judged on the new row at a create, and on the stored row at an update. The server writes
// `added_at` after the create rules, and no client does. So `isNull(added_at)` says: this write is the create
const atCreate = (guest: { added_at: Ref }) => isNull(guest.added_at)

// The event, the address and the role of the guest of a user never change: the user of such a row could else move it to
// a private event and read that event
const fixedForUser = {
    write: (guest: { user: Ref; added_at: Ref }) => or(isNull(guest.user), atCreate(guest)),
}

const guests = collection({
    fields: {
        event: relation('events', { required: true, onDelete: 'cascade' }),
        calendar: relation('calendars', { required: true, onDelete: 'cascade' }),
        email: text({ required: true }),
        name: text(),
        user: relation('users', { onDelete: 'setNull' }),
        role: enumOf(['organizer', 'attendee'], { required: true, default: 'attendee' }),
        answer: enumOf(['pending', 'accepted', 'declined', 'tentative'], {
            required: true,
            default: 'pending',
        }),
        is_private: bool({ required: true, default: false }),
        added_at: date(),
    },
    indexes: [
        { fields: ['event', 'email'], unique: true },
        { fields: ['user'] },
        { fields: ['email'] },
        // The number of guest rows of a calendar, before its delete
        { fields: ['calendar'] },
    ],
    rules: {
        read: (guest): RuleExpr =>
            ofUsers(
                or(
                    eq(guest.user, user.id),
                    manages(guest.calendar),
                    hasRole(guest.calendar, 'editor'),
                    and(eq(guest.is_private, false), isMember(guest.calendar)),
                    exists(guests, o => and(eq(o.event, guest.event), eq(o.user, user.id))),
                    exists(events, e => and(eq(e.id, guest.event), eq(e.created_by, user.id)), {
                        through: [
                            members,
                            (m, e) => and(eq(m.calendar, e.calendar), eq(m.user, user.id)),
                        ],
                    })
                )
            ),
        create: (guest): RuleExpr => and(inCalendarOfEvent(guest), writes(guest.calendar)),
        update: (guest): RuleExpr =>
            and(inCalendarOfEvent(guest), or(eq(guest.user, user.id), writes(guest.calendar))),
        delete: (guest): RuleExpr => writes(guest.calendar),
    },
    fieldRules: {
        // At the create, a writer can name the account of the person (`server/guests.ts` checks it)
        user: { write: atCreate },
        added_at: ofServer,
        is_private: ofServer,
        event: fixedForUser,
        email: fixedForUser,
        name: fixedForUser,
        role: fixedForUser,
    },
})

// The address of a feed is often a secret link, so only the owner and the managers read it. No client writes a row
const feeds = collection({
    fields: {
        calendar: relation('calendars', { required: true, onDelete: 'cascade' }),
        url: text({ required: true }),
        last_sync: date(),
        last_error: text(),
        etag: text(),
    },
    indexes: [{ fields: ['calendar'], unique: true }],
    rules: { read: (feed): RuleExpr => ofUsers(runs(feed.calendar)) },
})

// The next reminder of each event. Only server code reads and writes it
const event_reminders = collection({
    fields: {
        event: relation('events', { required: true, onDelete: 'cascade' }),
        at: date({ required: true }),
        occurrence: date({ required: true }),
        // The start of a try of the job that did not finish. No value: none is open
        tried: date(),
    },
    indexes: [{ fields: ['event'], unique: true }, { fields: ['at'] }],
})

export default defineSchema({ calendars, members, events, guests, feeds, event_reminders })
