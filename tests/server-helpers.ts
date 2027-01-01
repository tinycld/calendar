import { newId, type Row } from '@ferrobase/client'
import {
    insert,
    rows,
    type SignedInClient,
    type TestServer,
    type testClients,
} from '@tinycld/core/server-test-helpers'

export const CALENDARS = 'calendar/calendars'
export const MEMBERS = 'calendar/members'
export const EVENTS = 'calendar/events'
export const GUESTS = 'calendar/guests'
export const FEEDS = 'calendar/feeds'
export const REMINDERS = 'calendar/event_reminders'
export const HOUR = 3_600_000
const START = Date.UTC(2027, 2, 1, 9)

export type Clients = ReturnType<typeof testClients>
export type Role = 'manager' | 'editor' | 'viewer'

export const calendarOf = (owner: { id: string }, values: Row = {}) => ({
    id: newId(),
    owner: owner.id,
    name: 'Team',
    ...values,
})

export const memberOf = (calendar: { id: string }, user: { id: string }, role: Role) => ({
    id: newId(),
    calendar: calendar.id,
    user: user.id,
    role,
})

export const eventIn = (calendar: { id: string }, values: Row = {}) => ({
    id: newId(),
    calendar: calendar.id,
    title: 'Plan',
    start: START,
    ends: START + HOUR,
    ical_uid: newId(),
    ...values,
})

export const guestOf = (
    event: { id: string; calendar: string },
    email: string,
    values: Row = {}
) => ({ id: newId(), event: event.id, calendar: event.calendar, email, ...values })

export const emailOf = async (server: TestServer, who: { id: string }) =>
    String((await server.records.get('users', who.id))?.email)

/**
 * The guest row of a user. Server code writes `user`, so the test server makes the row, with full authority.
 * No client can make such a row until the hook of the guests is there.
 */
export async function invite(
    server: TestServer,
    event: { id: string; calendar: string },
    who: { id: string }
) {
    const row = guestOf(event, await emailOf(server, who), { user: who.id })
    await server.records.create(GUESTS, row)
    return row
}

/** A new calendar of a new member, with one member of each role and one event of the owner. */
export async function team(clients: Clients) {
    const owner = await clients.signIn('member')
    const calendar = await insert(owner, CALENDARS, calendarOf(owner))
    const join = async (role: Role): Promise<SignedInClient & { membership: string }> => {
        const who = await clients.signIn('member')
        const { id } = await insert(owner, MEMBERS, memberOf(calendar, who, role))
        return { ...who, membership: id }
    }
    const event = await insert(owner, EVENTS, eventIn(calendar))
    return { owner, calendar, event, join }
}

export const ids = async (who: SignedInClient, address: string) =>
    (await rows(who, address)).map(row => row.id).sort()

export const stored = async (who: SignedInClient, address: string, id: string) =>
    (await rows(who, address)).find(row => row.id === id)
