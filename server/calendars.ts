// The personal calendar of a user, and the delete of a calendar
import { hooks, reject, type Tx } from 'ferrobase:server'
import { and, eq } from '@ferrobase/client/filter'
import { packageAccessOf } from '@tinycld/core/server/pkgaccess'
import { fields } from './ferrobase-fields.ts'

const CALENDARS = 'calendar/calendars'
const calendar = fields['calendar/calendars']
const event = fields['calendar/events']
const guest = fields['calendar/guests']
const DEFAULT_COLOR = '#3b82f6'

/**
 * Interim for G199: the delete of a calendar removes its events and their guests in one transaction, and a
 * `beforeCommit` hook has a CPU limit that does not grow with the number of rows. So a direct delete takes at most this
 * number of rows, events (busy copies counted) and guests together, and `calendar.deleteCalendar` does a larger one in
 * parts. This bound goes at the pin that has the fix.
 */
export const MOST_DELETED_AT_ONCE = 200

export async function hasMoreThanAtOnce(
    db: Pick<Tx, 'find' | 'aggregate'>,
    id: string
): Promise<boolean> {
    const events = await db.find('calendar/events', {
        where: eq(event.calendar, id),
        fields: ['calendar'],
        limit: MOST_DELETED_AT_ONCE + 1,
    })
    if (events.length > MOST_DELETED_AT_ONCE) return true
    const [guests] = await db.aggregate('calendar/guests', {
        where: eq(guest.calendar, id),
        measures: [{ fn: 'count', as: 'rows' }],
    })
    return events.length + Number(guests?.values.rows ?? 0) > MOST_DELETED_AT_ONCE
}

export function personalCalendarKept() {
    return reject('personal_calendar', 'Your personal calendar cannot be deleted.')
}

export async function findPersonal(db: Pick<Tx, 'find'>, userId: string): Promise<string | null> {
    const [found] = await db.find(CALENDARS, {
        where: and(eq(calendar.personal_for, userId)),
        fields: ['owner'],
        limit: 1,
    })
    return found?.id ?? null
}

// The unique index on `personal_for`: another call made the calendar between the read and the write of this one
const isTaken = (error: unknown) =>
    error instanceof Error &&
    'code' in error &&
    error.code === 'conflict' &&
    'field' in error &&
    error.field === 'personal_for'

/** The id of the personal calendar, which it makes when there is none. `db` has full authority: no client writes `personal_for`. */
export async function personalCalendarOf(
    db: Pick<Tx, 'get' | 'find' | 'create'>,
    userId: string
): Promise<string> {
    const found = await findPersonal(db, userId)
    if (found !== null) return found
    const account = await db.get('users', userId, { fields: ['name', 'email'] })
    try {
        const made = await db.create(CALENDARS, {
            owner: userId,
            personal_for: userId,
            name: account?.name?.trim() || account?.email || 'Calendar',
            color: DEFAULT_COLOR,
        })
        return made.id
    } catch (error) {
        if (!isTaken(error)) throw error
        const other = await findPersonal(db, userId)
        if (other === null) throw error
        return other
    }
}

hooks.after('users', 'create', async ({ record, db }) => {
    // A guest cannot make a calendar, so a guest gets none
    if (record.role === 'guest') return
    // This run can be late, so the user can be gone or disabled by now
    await db.transaction(async tx => {
        if ((await packageAccessOf(tx, record, 'calendar')) !== 'full') return
        await personalCalendarOf(tx, record.id)
    })
})

// A direct delete: a write of the web app, CalDAV and `db.as(user)`. The job of a large calendar comes here at its last
// step, with no event left
hooks.before(CALENDARS, 'delete', async ({ record, authority, db }) => {
    if (authority !== 'user') return
    if (record.personal_for !== null) throw personalCalendarKept()
    if (await hasMoreThanAtOnce(db, record.id)) {
        throw reject(
            'calendar_too_large',
            'This calendar has too many events to delete in this way. Delete it in the settings of the calendar.'
        )
    }
})
