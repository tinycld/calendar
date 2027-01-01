// The data of the seed. The seed, the unit test and the specs read it
import { at, type DaySpec, dayAt, type SeedAnchor, type SeedInterval } from '@ferrobase/client/seed'
import { allDayRange } from './all-day.ts'
import { BUSY_STATUS, type BusyStatus } from './busy-status.ts'

// The server has no zones (G51), so the seed writes each hour in UTC. A spec that reads an hour of the seed gives its
// browser this zone: `test.use({ timezoneId: SEED_ZONE })`
export const SEED_ZONE = 'UTC'

/** The personal calendar of `user@tinycld.org`. Its name is that of the user, as the server makes it. */
export const PERSONAL = 'personal'
export const PERSONAL_COLOR = '#3b82f6'

/** The other calendars. `user@` owns Work, and `collaborator@` owns the shared ones. */
export const CALENDARS = [
    {
        key: 'work',
        name: 'Work',
        color: '#6366f1',
        description: 'Work calendar',
        isShared: false,
    },
    {
        key: 'team',
        name: 'Team',
        color: '#14b8a6',
        description: 'Shared team calendar',
        isShared: true,
    },
    {
        key: 'holidays',
        name: 'Holidays',
        color: '#ef4444',
        description: 'Company holidays',
        isShared: true,
    },
    // `user@` is no member: an event of it shows only as an invitation
    {
        key: 'partner',
        name: 'Partner',
        color: '#f59e0b',
        description: 'Calendar of a partner',
        isShared: true,
    },
] as const

export type CalendarKey = typeof PERSONAL | (typeof CALENDARS)[number]['key']

/** The roles of `user@tinycld.org` in the calendars of `collaborator@`. */
export const MEMBERS = [
    { calendar: 'team', role: 'editor' },
    { calendar: 'holidays', role: 'viewer' },
] as const

interface SeedGuest {
    name: string
    email: string
    answer: 'pending' | 'accepted' | 'declined' | 'tentative'
    role: 'organizer' | 'attendee'
}

interface Details {
    description?: string
    location?: string
    guests?: readonly SeedGuest[]
    reminder?: number
    isFree?: boolean
    visibility?: 'default' | 'public' | 'private'
    recurrence?: string
}

type When =
    | { all_day: false; day: DaySpec; from: SeedInterval; to: SeedInterval }
    | { all_day: true; first: DaySpec; last: DaySpec }

export type SeedEvent = When & {
    key: string
    calendar: CalendarKey
    title: string
    description: string
    location: string
    guests: readonly SeedGuest[]
    reminder_minutes: number
    busy_status: BusyStatus
    visibility: 'default' | 'public' | 'private'
    recurrence: string
}

const rest = ({
    description = '',
    location = '',
    guests = [],
    reminder = 0,
    isFree = false,
    visibility = 'default',
    recurrence = '',
}: Details) => ({
    description,
    location,
    guests,
    reminder_minutes: reminder,
    busy_status: isFree ? BUSY_STATUS.free : BUSY_STATUS.busy,
    visibility,
    recurrence,
})

function timed(
    calendar: CalendarKey,
    days: number,
    from: SeedInterval,
    to: SeedInterval,
    title: string,
    details: Details = {}
): SeedEvent {
    const when = { all_day: false as const, day: { days }, from, to }
    return { ...when, ...rest(details), key: `${days}:${title}`, calendar, title }
}

function allDay(
    calendar: CalendarKey,
    first: number,
    last: number,
    title: string,
    details: Details = {}
): SeedEvent {
    const when = { all_day: true as const, first: { days: first }, last: { days: last } }
    return { ...when, ...rest(details), key: `${first}:${title}`, calendar, title }
}

const guest =
    (name: string, email: string) =>
    (answer: SeedGuest['answer'], role: SeedGuest['role'] = 'attendee'): SeedGuest => ({
        name,
        email,
        answer,
        role,
    })
// The seeded user, whose account the seed links to the row
const me = guest('Test User', 'user@tinycld.org')
const alice = guest('Alice Chen', 'alice@acme.co')
const bob = guest('Bob Smith', 'bob@acme.co')
const carol = guest('Carol Wu', 'carol@acme.co')
const dave = guest('Dave Johnson', 'dave@acme.co')
const eve = guest('Eve Miller', 'eve@acme.co')

// At most two events overlap on the days near today. No timed event of today starts before 09:00: the spec of the drag
// makes one at 08:00
export const EVENTS: readonly SeedEvent[] = [
    timed('work', -7, '+9h', '+11h', 'Quarterly Planning', {
        description: 'Full-day planning session',
        location: 'Board Room',
        guests: [alice('accepted', 'organizer')],
        reminder: 30,
    }),
    timed(PERSONAL, -7, '+12h30m', '+13h', 'Lunch Run', { isFree: true }),

    timed('work', -6, '+9h', '+10h', 'Kickoff Meeting', { location: 'Room 101', reminder: 10 }),
    timed('team', -6, '+10h30m', '+11h30m', 'Architecture Review', {
        location: 'Room 101',
        reminder: 10,
    }),
    timed('work', -6, '+14h', '+15h', 'Design Sync', { location: 'Zoom', reminder: 10 }),

    timed(PERSONAL, -5, '+9h', '+12h', 'Deep Work Block', { description: 'Long focus session' }),
    timed('work', -5, '+13h', '+13h15m', 'Quick Standup', {
        location: 'Slack huddle',
        guests: [bob('accepted')],
        reminder: 5,
    }),

    timed('work', -4, '+10h', '+11h', 'Interview: Round 1', {
        location: 'Room A',
        guests: [carol('accepted')],
        reminder: 15,
        visibility: 'private',
    }),
    timed('work', -4, '+13h', '+14h', 'Interview: Round 2', {
        location: 'Room A',
        guests: [dave('accepted')],
        reminder: 15,
        visibility: 'private',
    }),
    timed('work', -4, '+15h', '+15h30m', 'Debrief', { location: 'Room A', visibility: 'private' }),

    timed('work', -3, '+9h30m', '+10h30m', 'Exec Sync', {
        location: 'Board Room',
        guests: [alice('accepted', 'organizer')],
        reminder: 10,
    }),
    timed(PERSONAL, -3, '+11h', '+11h30m', 'Coffee Chat', { location: 'Lobby', isFree: true }),
    timed('team', -3, '+14h', '+15h30m', 'Sprint Retro', {
        location: 'Room B',
        guests: [bob('accepted'), carol('tentative')],
        reminder: 10,
    }),

    timed('work', -2, '+9h', '+9h30m', 'Morning Standup', { location: 'Slack', reminder: 5 }),
    timed('work', -2, '+10h30m', '+11h30m', 'Code Review', { reminder: 5 }),
    timed('team', -2, '+14h', '+15h30m', 'Design Workshop', { location: 'Room C', reminder: 10 }),

    timed('work', -1, '+9h', '+11h', 'Strategy Session', {
        location: 'Board Room',
        guests: [alice('accepted', 'organizer'), dave('pending')],
        reminder: 30,
    }),
    timed('work', -1, '+12h30m', '+14h', 'Client Lunch', {
        location: 'Cafe Milano',
        guests: [bob('accepted', 'organizer')],
        reminder: 30,
    }),
    timed('work', -1, '+15h', '+16h', 'Platform Sync', { location: 'Zoom' }),

    timed('work', 0, '+9h', '+9h30m', 'Team Standup', {
        description: 'Daily sync',
        location: 'Room A',
        recurrence: 'FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR',
        guests: [alice('accepted', 'organizer'), bob('accepted'), carol('tentative')],
        reminder: 10,
    }),
    timed('work', 0, '+10h30m', '+11h30m', 'Design Review', {
        location: 'Figma',
        guests: [dave('pending')],
        reminder: 15,
    }),
    timed('team', 0, '+12h', '+13h', 'Lunch & Learn', {
        location: 'Kitchen',
        reminder: 10,
        isFree: true,
    }),
    timed('work', 0, '+14h', '+15h', 'Product Review', {
        location: 'Room C',
        guests: [alice('accepted', 'organizer')],
        reminder: 15,
    }),
    timed(PERSONAL, 0, '+15h30m', '+17h', 'Focus Time'),
    // A viewer of Holidays sees "Busy" in its place
    timed('holidays', 0, '+17h', '+18h', 'Salary Review', {
        description: 'Numbers of each person',
        visibility: 'private',
    }),

    timed(PERSONAL, 1, '+6h30m', '+7h30m', 'Gym', {
        location: 'Fitness Center',
        reminder: 15,
        isFree: true,
        visibility: 'private',
    }),
    timed('work', 1, '+10h', '+10h45m', '1:1 with Manager', {
        location: 'Office',
        recurrence: 'FREQ=WEEKLY',
        reminder: 10,
        visibility: 'private',
    }),
    timed(PERSONAL, 1, '+20h', '+22h30m', 'Board Game Night', {
        location: "Bob's place",
        guests: [bob('accepted', 'organizer'), eve('accepted')],
        reminder: 60,
        isFree: true,
    }),

    timed('team', 2, '+10h', '+11h30m', 'Product Demo', {
        location: 'Main Room',
        guests: [alice('accepted', 'organizer'), dave('pending')],
        reminder: 30,
        visibility: 'public',
    }),
    timed('work', 2, '+14h', '+15h', 'Vendor Call', { location: 'Zoom', reminder: 10 }),

    timed(PERSONAL, 3, '+10h', '+11h', 'Dentist', {
        location: 'Dr. Smith Office',
        reminder: 120,
        visibility: 'private',
    }),
    timed(PERSONAL, 3, '+18h', '+19h', 'Yoga Class', {
        location: 'Downtown Studio',
        reminder: 60,
        isFree: true,
    }),

    // `user@` is a guest of both, and a member of Team only
    timed('partner', 2, '+16h', '+17h', 'Partner Lunch', { guests: [me('pending')] }),
    timed('team', 2, '+17h', '+18h', 'Roadmap Talk', { guests: [me('accepted')] }),

    timed('team', 4, '+9h', '+9h45m', 'Sync: Frontend', { reminder: 5 }),
    timed('team', 4, '+11h', '+11h45m', 'Sync: Backend', { reminder: 5 }),
    timed('team', 4, '+14h', '+15h30m', 'All-Hands', {
        location: 'Auditorium',
        guests: [alice('accepted', 'organizer')],
        reminder: 30,
        visibility: 'public',
    }),

    timed('team', 5, '+10h', '+11h', 'Breakout Session', { location: 'Room E', reminder: 10 }),

    timed('work', 7, '+23h', '+23h59m', 'Deploy Window', {
        description: 'Late-night maintenance window',
        reminder: 60,
    }),

    // A day of last month with many overlaps, for a look at the layout: six at 14:00, a long block with two small
    // events in it, and meetings with no gap
    timed(PERSONAL, -35, '+9h', '+13h', 'Deep Work Block', {
        description: 'Long focus session split by tiny events',
    }),
    timed('work', -35, '+10h', '+10h15m', 'Fire Drill', {
        description: 'Tiny event inside the block',
    }),
    timed('work', -35, '+10h30m', '+11h30m', 'Interview: Round 1', {
        description: 'Back-to-back, zero gap',
        location: 'Room A',
        reminder: 15,
        visibility: 'private',
    }),
    timed('work', -35, '+11h30m', '+12h30m', 'Interview: Round 2', {
        description: 'Starts exactly when Round 1 ends',
        location: 'Room A',
        reminder: 15,
        visibility: 'private',
    }),
    timed('work', -35, '+13h', '+15h', 'Exec Sync', {
        description: 'Six-way overlap peaking at 14:00',
        location: 'Board Room',
        guests: [alice('accepted', 'organizer')],
        reminder: 10,
    }),
    timed('team', -35, '+13h30m', '+14h30m', 'Bug Triage', { reminder: 5 }),
    timed('work', -35, '+14h', '+15h30m', 'Vendor Call', { location: 'Zoom', reminder: 10 }),
    timed(PERSONAL, -35, '+14h', '+14h30m', 'Coffee Chat', { location: 'Lobby', isFree: true }),
    timed('work', -35, '+14h15m', '+15h', '1:1 with PM', {
        location: 'Office',
        reminder: 10,
        visibility: 'private',
    }),
    timed('team', -35, '+14h30m', '+16h', 'Sprint Retro', { location: 'Room B', reminder: 10 }),

    allDay('team', -7, -1, 'Sprint 42', { description: 'Full sprint marker', isFree: true }),
    allDay('team', -5, -2, 'Alice OOO', { description: 'Vacation', isFree: true }),
    allDay('work', -3, -3, 'Release Day', { visibility: 'public' }),
    allDay('work', -2, 1, 'Contractor Visit', { description: 'Spans across the week boundary' }),
    allDay('team', 0, 0, 'Matt OOO', { description: 'Out of office', isFree: true }),
    allDay('work', 0, 4, 'Feature Freeze', { visibility: 'public' }),
    allDay('holidays', 6, 6, 'Company Holiday', {
        description: 'Office closed',
        isFree: true,
        visibility: 'public',
    }),
    allDay('team', 5, 7, 'Team Offsite', {
        location: 'Mountain Lodge',
        guests: [alice('accepted', 'organizer'), bob('accepted'), carol('tentative')],
        reminder: 1440,
    }),
]

/** The stored times of an event at the anchor of `clock`. */
export function seedTimes(event: SeedEvent, clock: SeedAnchor): { start: number; ends: number } {
    if (event.all_day) return allDayRange(dayAt(event.first, clock), dayAt(event.last, clock))
    const day = { ...clock, day: dayAt(event.day, clock) }
    return { start: at(event.from, day), ends: at(event.to, day) }
}

/**
 * The events that only the environment `test-many-events` has, in calendars of their own of `user@tinycld.org`. The
 * measures of the speed use them.
 */
export const MANY_EVENTS = { calendars: 5, count: 5_000, repeatEach: 25 } as const

/** The event `number`, from 1 to `MANY_EVENTS.count`. They fill two years around the anchor. */
export function manyEvent(number: number): SeedEvent & { calendarNumber: number } {
    const perCalendar = MANY_EVENTS.count / MANY_EVENTS.calendars
    const hour = 9 + (number % 9)
    const event = timed(
        'work',
        ((number * 7) % 730) - 365,
        `+${hour}h`,
        `+${hour + 1}h`,
        `Load event ${number}`,
        {
            location: number % 3 === 0 ? 'Room A' : '',
            description: number % 4 === 0 ? 'A row of the measure' : '',
            recurrence: number % MANY_EVENTS.repeatEach === 0 ? 'FREQ=WEEKLY' : '',
        }
    )
    return { ...event, calendarNumber: Math.floor((number - 1) / perCalendar) }
}
