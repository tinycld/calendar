// The job that deletes a calendar with more event rows than one transaction takes
import { type AdminDb, jobs, log, type Tx } from 'ferrobase:server'
import { and, eq } from '@ferrobase/client/filter'
// By the npm name: with a relative import, the build takes the file as server code, and the app cannot import it
import { MOST_ROWS_DELETED_AT_ONCE } from '@tinycld/calendar/shared/write-limits'
import { auditEvent } from '@tinycld/core/server/audit'
import { packageAccessOf } from '@tinycld/core/server/pkgaccess'
import { z } from 'zod'
import { fields } from './ferrobase-fields.ts'
import { tellDeleteStopped } from './notify.ts'

const CALENDARS = 'calendar/calendars'
const EVENTS = 'calendar/events'
const event = fields['calendar/events']
export const DELETE_JOB = 'calendar.delete'
const ATTEMPTS = 5
/**
 * The most events of one transaction. A busy copy goes with its event, so the events and copies of a part are within the
 * bound of a direct delete. The guests of these events go with them and do not count: a write of a job has no entry in the
 * audit log, so a guest costs the hooks almost nothing here. 10,000 guest rows in one part passed with each limit at a
 * quarter.
 */
const PART = MOST_ROWS_DELETED_AT_ONCE / 2
/** Half of the 10 s that one run has. */
const RUN_BUDGET_MS = 5_000

const payloadOf = z.object({
    calendar: z.string(),
    user: z.string(),
    via: z.enum(['api_token', 'impersonation', 'package']).nullable(),
})

export type Deletion = z.infer<typeof payloadOf>

export const deleteKey = (calendarId: string) => `${DELETE_JOB}:${calendarId}`

/**
 * Frees a calendar of which the delete does not go on: it takes events again, and the owner can delete it again. The
 * person who asked for the delete hears of it.
 */
async function release(tx: Tx, { calendar: id, user }: Deletion, jobId: string) {
    await tx.update(CALENDARS, id, { is_deleting: false }, { record: false })
    await tellDeleteStopped(tx, id, user, jobId)
}

/**
 * One transaction: a part of the events, or the calendar when no event is left. Each write has the rules of the person who
 * asked for the delete. True when nothing is left to do.
 */
async function deletePart(tx: Tx, deletion: Deletion, jobId: string): Promise<boolean> {
    const { calendar: id, user: userId, via } = deletion
    const calendar = await tx.get(CALENDARS, id, { fields: ['owner', 'is_deleting'] })
    if (calendar === null) return true
    if (!calendar.is_deleting) {
        log.warn('calendar.delete', 'the delete was stopped', { calendar: id })
        return true
    }
    const account = await tx.get('users', userId, { fields: ['role'] })
    const level = await packageAccessOf(tx, { id: userId }, 'calendar')
    // A guest deletes no calendar, also with full access
    const isRefused = level !== 'full' || account?.role === 'guest'
    if (calendar.owner !== userId || isRefused || !account?.role) {
        log.warn('calendar.delete', 'the person lost the right to delete the calendar', {
            calendar: id,
        })
        await release(tx, deletion, jobId)
        return true
    }
    const user = tx.as({ id: userId, role: account.role })
    // Not the busy copies: no user deletes one. They go with their events
    const events = await tx.find(EVENTS, {
        where: and(eq(event.calendar, id), eq(event.is_busy_copy, false)),
        fields: ['calendar'],
        limit: PART,
    })
    if (events.length > 0) {
        await user.batch(events.map(row => ({ delete: EVENTS, id: row.id })))
        return false
    }
    await user.delete(CALENDARS, id)
    // A job is no user for the log of the records, so it writes the entry of the calendar itself
    // A person chooses the id of a calendar and can use it again, so the job names the delete
    await auditEvent(tx, {
        key: jobId,
        verb: 'deleted',
        resourceType: CALENDARS,
        resourceId: id,
        actor: userId,
        via,
    })
    return true
}

async function deleteInParts(db: AdminDb, deletion: Deletion, jobId: string): Promise<boolean> {
    const end = Date.now() + RUN_BUDGET_MS
    const { calendar: id } = deletion
    while (Date.now() < end) {
        const [first] = await db.find(EVENTS, {
            where: and(eq(event.calendar, id), eq(event.is_busy_copy, false)),
            fields: ['calendar'],
            limit: 1,
        })
        // The key of the part: a run again finds other events, so the place of a write in the run says nothing
        const key = first ? `delete-part-${first.id}` : `delete-calendar-${id}`
        const isDone = await db.transaction(tx => deletePart(tx, deletion, jobId), { key })
        if (isDone) return true
    }
    return false
}

jobs.define<Deletion>(
    DELETE_JOB,
    async ({ payload, job, db }) => {
        // Any installed package can enqueue a job, so the job trusts only the rows: `is_deleting` and `owner`
        const deletion = payloadOf.parse(payload)
        try {
            if (!(await deleteInParts(db, deletion, job.id))) {
                await jobs.enqueue(DELETE_JOB, deletion, { key: deleteKey(deletion.calendar) })
            }
        } catch (error) {
            // No job comes after the last attempt, so the calendar must not stay "being deleted"
            if (job.attempt >= ATTEMPTS) {
                await db.transaction(async tx => {
                    const found = await tx.get(CALENDARS, deletion.calendar, { fields: ['owner'] })
                    if (found !== null) await release(tx, deletion, job.id)
                })
            }
            throw error
        }
    },
    { attempts: ATTEMPTS }
)
