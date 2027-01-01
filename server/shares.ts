// What a guest of the organization with no level can write: what a share permits. The rules of `schema.ts` run too, so
// this only takes away. A write that is not here is closed: the calendars, and a member row of another person.
// Tests: `guest-shares.test.ts`
import { and, eq, inList } from '@ferrobase/client/filter'
import type { ShareCheck, ShareChecks } from '@tinycld/core/server/pkgaccess'
import { fields } from './ferrobase-fields.ts'

const MEMBERS = 'calendar/members'
const member = fields['calendar/members']

type Context = Parameters<ShareCheck>[1]

/**
 * A membership of this user as an editor or a manager, in a calendar that no feed fills. An owner has no arm: a guest
 * can own a calendar only from the time before they were a guest.
 */
async function isEditorOf(calendar: unknown, { user, db }: Context) {
    if (typeof calendar !== 'string') return false
    const found = await db.find(MEMBERS, {
        where: and(
            eq(member.calendar, calendar),
            eq(member.user, user.id),
            inList(member.role, ['editor', 'manager'])
        ),
        fields: ['role'],
        limit: 1,
    })
    if (found.length === 0) return false
    const row = await db.get('calendar/calendars', calendar, { fields: ['is_subscribed'] })
    return row?.is_subscribed === false
}

const inEditedCalendar: ShareCheck = (row, context) => isEditorOf(row.calendar, context)

// The answer to an invitation. The field rules of `guests` keep each other field of the row
const isOwnInvitation: ShareCheck = async (row, { user, db }) => {
    if (typeof row.id !== 'string') return false
    const stored = await db.get('calendar/guests', row.id, { fields: ['user'] })
    return stored?.user === user.id
}

// The own color, and to leave. The row that is asked about must keep the calendar, the person and the role
const isOwnMembership: ShareCheck = async (row, { user, db }) => {
    if (typeof row.id !== 'string') return false
    const stored = await db.get(MEMBERS, row.id, { fields: ['calendar', 'user', 'role'] })
    return (
        stored?.user === user.id &&
        row.user === stored.user &&
        row.calendar === stored.calendar &&
        row.role === stored.role
    )
}

export const ofShares: ShareChecks = {
    'calendar/events': {
        create: inEditedCalendar,
        update: inEditedCalendar,
        delete: inEditedCalendar,
    },
    // An editor invites, as each editor does
    'calendar/guests': {
        create: inEditedCalendar,
        update: async (row, context) =>
            (await inEditedCalendar(row, context)) || (await isOwnInvitation(row, context)),
        delete: inEditedCalendar,
    },
    // No create: a guest adds nobody
    'calendar/members': { update: isOwnMembership, delete: isOwnMembership },
}
