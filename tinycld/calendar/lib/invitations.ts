import type { CalendarEvents, CalendarWithGroup } from '../types'

/**
 * Events you are invited to on a calendar you are not a member of. The server
 * lets a guest read such an event, but not its calendar, so the grid files
 * them under this one pseudo-calendar: one colour, and one "Invitations"
 * toggle in the sidebar. The id can never be a PocketBase id (those are 15
 * lowercase letters and digits), so it never matches a real calendar.
 */
export const INVITATIONS_CALENDAR_ID = '__invitations'

export const INVITATIONS_CALENDAR: CalendarWithGroup = {
    id: INVITATIONS_CALENDAR_ID,
    name: 'Invitations',
    description: '',
    // Calendar colours are stored data (hex). This is the picker palette's
    // grey, so an invitation does not look like one of your own calendars.
    color: '#616161',
    subscription_url: '',
    subscription_last_sync: '',
    subscription_error: '',
    created: '',
    updated: '',
    group: 'other',
}

/** An invited event as the grid shows it: filed under the Invitations pseudo-calendar. */
export function asInvitation(event: CalendarEvents): CalendarEvents {
    return { ...event, calendar: INVITATIONS_CALENDAR_ID }
}
