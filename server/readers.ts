// The people whom the values of an event permit to read it. No object of `ferrobase:server`: a test gives a db of its own
import type { ReadDb } from 'ferrobase:server'
import { and, eq, isNull, not } from '@ferrobase/client/filter'
import { fields } from './ferrobase-fields.ts'
import { allOf } from './parts.ts'

const CALENDARS = 'calendar/calendars'
const MEMBERS = 'calendar/members'
const GUESTS = 'calendar/guests'
const member = fields['calendar/members']
const guest = fields['calendar/guests']
/** The most rows of one read of members or guests. */
const MOST_ROWS = 10_000

/** A calendar that takes notifications: one that is there and is not being deleted. */
export async function openCalendar(db: ReadDb, id: string) {
    const found = await db.get(CALENDARS, id, { fields: ['owner', 'name', 'is_deleting'] })
    return found === null || found.is_deleting ? null : found
}

async function membersOf(db: ReadDb, calendar: string, only?: string) {
    const ofCalendar = eq(member.calendar, calendar)
    const found = await db.find(MEMBERS, {
        where: only === undefined ? and(ofCalendar) : and(ofCalendar, eq(member.user, only)),
        fields: ['user', 'role'],
        limit: MOST_ROWS,
    })
    return allOf(found, MOST_ROWS)
}

export async function guestUsersOf(db: ReadDb, eventId: string, only?: string) {
    const ofEvent = eq(guest.event, eventId)
    const found = await db.find(GUESTS, {
        where:
            only === undefined
                ? and(ofEvent, not(isNull(guest.user)))
                : and(ofEvent, eq(guest.user, only)),
        fields: ['user'],
        limit: MOST_ROWS,
    })
    return allOf(found, MOST_ROWS).flatMap(row => (row.user ? [row.user] : []))
}

/** The values of an event that say who reads it. */
export interface EventReaders {
    calendar: string
    created_by?: string | null
    visibility?: string
}

/** The owner and the members of the calendar who read such an event, as the read rule of `events` says. */
export async function membersWhoRead(
    db: ReadDb,
    event: EventReaders,
    only?: string
): Promise<string[]> {
    const calendar = await openCalendar(db, event.calendar)
    if (calendar === null) return []
    const isPrivate = event.visibility === 'private'
    const members = await membersOf(db, event.calendar, only)
    return [
        calendar.owner,
        ...members
            .filter(row => !isPrivate || row.role !== 'viewer' || row.user === event.created_by)
            .map(row => row.user),
    ]
}

/**
 * Those of `people` who still may read the event. For a send: the audience was read before its transaction, and the
 * event or the calendar can have changed since.
 */
export async function stillReaders(
    db: ReadDb,
    eventId: string,
    event: EventReaders,
    people: readonly string[]
): Promise<string[]> {
    const members = await membersWhoRead(db, event)
    if (members.length === 0) return []
    const now = new Set([...members, ...(await guestUsersOf(db, eventId))])
    return people.filter(id => now.has(id))
}
