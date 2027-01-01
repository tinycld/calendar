// The table of the next reminder of each event, and the job that sends the due ones
import { type AdminDb, cron, hooks, jobs, log, type Tx } from 'ferrobase:server'
import { and, eq, gt, inList, lte, or } from '@ferrobase/client/filter'
// By the package name: the app imports these files too, and a relative import would make them server code
import { eventPath, titleOf } from '@tinycld/calendar/shared/links'
import {
    NOT_COMPUTED,
    nextReminder,
    nextReminderWithin,
    type Reminder,
    reminderBody,
} from '@tinycld/calendar/shared/next-reminder'
import { utcClock } from '@tinycld/calendar/shared/zone-clock'
import { fields } from './ferrobase-fields.ts'
import { audienceOf, notifications } from './notify.ts'
import { partsOf } from './parts.ts'
import { stillReaders } from './readers.ts'

const EVENTS = 'calendar/events'
const REMINDERS = 'calendar/event_reminders'
const reminder = fields['calendar/event_reminders']
const JOB = 'calendar.reminders'
/** The most rows of one run. */
const MOST_ROWS = 200
/** Half of the 10 s that one run has. */
const RUN_BUDGET_MS = 5_000
/** A reminder that is later than this says a wrong time, so nobody gets it. */
const LATE_MS = 10 * 60_000
/** The fields of an event that move its reminder. */
const TIMING = ['start', 'recurrence', 'reminder_minutes', 'all_day', 'timezone'] as const
/** The `occurrence` of a row whose next reminder is not computed yet. The job computes it, from the `at` of the row. */
const PENDING = 0
/**
 * The work of the walks of one write, of all its events together (`Work` of `shared/recurrence.ts`). The hook has 100 ms
 * for all hooks of the events, and the limit does not grow with the rows of a write (G199). With this number, a write of
 * 100 events whose walks use all of it passed 20 of 20 times at a limit of 25 ms: a margin of 4 for a slow server. An
 * event of a simple rule uses about 6, so 500 of them fit. Measure it again before you make it larger.
 */
const MOST_WALK_WORK = 3_000

const rowOf = (next: Reminder | typeof NOT_COMPUTED, from: number) =>
    next === NOT_COMPUTED ? { at: from, occurrence: PENDING } : next

type Write = Parameters<AdminDb['batch']>[0][number]

// Until G51 is in the pin, server code has no time zone: a series is computed in UTC, and after a time change its
// reminder is one hour wrong
const clock = utcClock

hooks.beforeCommit(EVENTS, async ({ changes, db }) => {
    const moved = changes.flatMap(({ id, record, old }) => {
        if (record === null || record.is_busy_copy) return []
        const isMoved = old === null || TIMING.some(field => record[field] !== old[field])
        return isMoved ? [{ id, record, old }] : []
    })
    // Only an event that had a reminder can have a row
    const withRow = moved.flatMap(({ id, old }) => (old?.reminder_minutes ? [id] : []))
    const rows = new Map<string, string>()
    for (const ids of partsOf(withRow)) {
        const found = await db.find(REMINDERS, {
            where: and(inList(reminder.event, ids)),
            fields: ['event'],
            limit: ids.length,
        })
        for (const row of found) rows.set(row.event, row.id)
    }

    const now = Date.now()
    const work = { left: MOST_WALK_WORK }
    const writes = moved.flatMap<Write>(({ id, record }) => {
        const next = nextReminderWithin(record, now, clock, work)
        const row = rows.get(id)
        if (next === null) return row ? [{ delete: REMINDERS, id: row }] : []
        const values = rowOf(next, now)
        if (row) return [{ update: REMINDERS, id: row, set: values }]
        return [{ create: REMINDERS, record: { event: id, ...values } }]
    })
    if (writes.length > 0) await db.batch(writes)
})

interface Place {
    at: number
    id: string
}

interface Due extends Place {
    event: string
    occurrence: number
}

const eventOf = (db: Pick<Tx, 'get'>, id: string) =>
    db.get(EVENTS, id, {
        fields: [
            'title',
            'start',
            'ends',
            'all_day',
            'recurrence',
            'timezone',
            'reminder_minutes',
            'calendar',
            'created_by',
            'visibility',
        ],
    })

/**
 * Sends one due reminder and gives its row the next instance, in one transaction: a run that stops does both or none.
 * The audience is read before it, because the rules answer outside of it.
 */
async function send(db: AdminDb, { id, at, event, occurrence }: Due, now: number) {
    const isLate = now - at > LATE_MS
    const people = isLate ? [] : await audienceOf(db, event)
    await db.transaction(
        async tx => {
            const row = await tx.get(REMINDERS, id, { fields: ['at'] })
            // Another run took it, or the event moved
            if (row === null || row.at !== at) return
            const found = await eventOf(tx, event)
            if (found === null) return
            const minutes = found.reminder_minutes
            // The event and its calendar can have changed since the read of the audience
            const readers =
                people.length > 0 ? await stillReaders(tx, event, found, people) : people
            if (readers.length > 0 && minutes) {
                await notifications.notifyUsers(
                    readers,
                    {
                        type: 'calendar_reminder',
                        title: titleOf(found.title),
                        body: reminderBody(minutes),
                        path: eventPath(event, occurrence),
                        record: { collection: EVENTS, id: event },
                    },
                    { key: `reminder:${event}:${occurrence}` }
                )
            }
            // After this instance, and not one that is too late to send
            const after = Math.max(occurrence - (minutes ?? 0) * 60_000 + 1, now - LATE_MS)
            const next = nextReminderWithin(found, after, clock, { left: MOST_WALK_WORK })
            if (next === null) await tx.delete(REMINDERS, id)
            else await tx.update(REMINDERS, id, rowOf(next, after), { record: false })
        },
        { key: `reminder-${id}-${at}` }
    )
}

/**
 * Computes the next reminder of a row that a write left as `PENDING`. The walk can be long, so it runs outside the
 * transaction, and the transaction writes only when the row and the times of the event are still the same.
 */
async function compute(db: AdminDb, { id, at, event }: Due, now: number) {
    const found = await eventOf(db, event)
    if (found === null) return
    // From the time of the write, so a reminder that came due since then is not lost
    const next = nextReminder(found, Math.max(at, now - LATE_MS), clock)
    await db.transaction(
        async tx => {
            const row = await tx.get(REMINDERS, id, { fields: ['at', 'occurrence'] })
            if (row === null || row.at !== at || row.occurrence !== PENDING) return
            const current = await eventOf(tx, event)
            if (current === null || TIMING.some(field => current[field] !== found[field])) return
            if (next === null) await tx.delete(REMINDERS, id)
            else await tx.update(REMINDERS, id, next, { record: false })
        },
        { key: `compute-${id}-${at}` }
    )
}

const dueAfter = (now: number, after: Place | null) => {
    const isDue = lte(reminder.at, now)
    if (after === null) return and(isDue)
    return and(
        isDue,
        or(gt(reminder.at, after.at), and(eq(reminder.at, after.at), gt(reminder.id, after.id)))
    )
}

// A row that fails stays due, and the run of the next minute tries it again. The cursor keeps it from this run
jobs.define<Place | null>(JOB, async ({ payload, db }) => {
    const end = Date.now() + RUN_BUDGET_MS
    const now = Date.now()
    const rows = await db.find(REMINDERS, {
        where: dueAfter(now, payload),
        orderBy: [
            { field: 'at', direction: 'asc' },
            { field: 'id', direction: 'asc' },
        ],
        fields: ['event', 'at', 'occurrence'],
        limit: MOST_ROWS,
    })
    let last: Place | null = null
    for (const row of rows) {
        if (last !== null && Date.now() >= end) break
        try {
            await (row.occurrence === PENDING ? compute : send)(db, row, now)
        } catch (error) {
            log.warn('calendar.reminders', 'a reminder was not computed or not sent', {
                event: row.event,
                error: error instanceof Error ? error.message : String(error),
            })
        }
        last = { at: row.at, id: row.id }
    }
    const isAll = rows.length < MOST_ROWS && last?.id === rows.at(-1)?.id
    if (last !== null && !isAll) await jobs.enqueue(JOB, last, { key: `${JOB}.${last.id}` })
})

cron.schedule(JOB, '* * * * *', JOB)
