// The table of the next reminder of each event, and the job that sends the due ones
import { type AdminDb, cron, hooks, jobs, log, type Tx } from 'ferrobase:server'
import { and, eq, inList, isNull, lt, lte, not, or } from '@ferrobase/client/filter'
// By the package name: the app imports these files too, and a relative import would make them server code
import { eventPath, titleOf } from '@tinycld/calendar/shared/links'
import {
    MOST_ROW_WORK,
    NOT_COMPUTED,
    nextReminderWithin,
    type Reminder,
    reminderBody,
} from '@tinycld/calendar/shared/next-reminder'
import { utcClock } from '@tinycld/calendar/shared/zone-clock'
import { fields } from './ferrobase-fields.ts'
import { audienceOf, notifications } from './notify.ts'
import { partsOf } from './parts.ts'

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
 * event of a simple rule uses about 6. Measure it again before you make it larger.
 */
const MOST_WALK_WORK = 3_000

/** The values of a row. `tried: null`: no try of the job is open, see `jobs.define` below. */
const rowOf = (next: Reminder | typeof NOT_COMPUTED, from: number) => ({
    ...(next === NOT_COMPUTED ? { at: from, occurrence: PENDING } : next),
    tried: null,
})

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

interface Due {
    id: string
    at: number
    event: string
    occurrence: number
}

const eventOf = (db: Pick<Tx, 'get'>, id: string) =>
    db.get(EVENTS, id, {
        fields: ['title', 'start', 'ends', 'all_day', 'recurrence', 'timezone', 'reminder_minutes'],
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
            // The audience can have changed since it was read. The delivery of core asks `canRead` of the kind again, in
            // its own transaction, so a person who lost the access gets nothing
            if (people.length > 0 && minutes) {
                await notifications.notifyUsers(
                    people,
                    {
                        type: 'calendar_reminder',
                        title: titleOf(found.title),
                        body: reminderBody(minutes),
                        path: eventPath(event, occurrence),
                        record: { collection: EVENTS, id: event },
                    },
                    // With the minutes: a person can choose a shorter time after the first reminder came
                    { key: `reminder:${event}:${occurrence}:${minutes}` }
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
    const from = Math.max(at, now - LATE_MS)
    const computed = nextReminderWithin(found, from, clock, { left: MOST_ROW_WORK })
    if (computed === NOT_COMPUTED) {
        log.warn('calendar.reminders', 'an event gets no reminder: its rule needs too much work', {
            event,
        })
    }
    const next = computed === NOT_COMPUTED ? null : computed
    await db.transaction(
        async tx => {
            const row = await tx.get(REMINDERS, id, { fields: ['at', 'occurrence'] })
            if (row === null || row.at !== at || row.occurrence !== PENDING) return
            const current = await eventOf(tx, event)
            if (current === null || TIMING.some(field => current[field] !== found[field])) return
            if (next === null) await tx.delete(REMINDERS, id)
            else await tx.update(REMINDERS, id, rowOf(next, from), { record: false })
        },
        { key: `compute-${id}-${at}` }
    )
}

/**
 * The due rows of one kind: those with no open try first, then the oldest try. A row that had its try since `since` is
 * left out, so a chain of runs tries each row one time.
 */
const dueRows = (db: AdminDb, isPending: boolean, now: number, since: number, limit: number) =>
    db.find(REMINDERS, {
        where: and(
            lte(reminder.at, now),
            or(isNull(reminder.tried), lt(reminder.tried, since)),
            isPending ? eq(reminder.occurrence, PENDING) : not(eq(reminder.occurrence, PENDING))
        ),
        orderBy: [
            { field: 'tried', direction: 'asc', nulls: 'first' },
            { field: 'at', direction: 'asc' },
            { field: 'id', direction: 'asc' },
        ],
        fields: ['event', 'at', 'occurrence'],
        limit,
    })

async function runRow(db: AdminDb, row: Due, now: number) {
    try {
        // Before the work: a row that fails, or that ends the run, keeps this mark, and each other row goes before it.
        // A try that finishes takes it away with its own write
        await db.update(REMINDERS, row.id, { tried: Date.now() }, { record: false })
        await (row.occurrence === PENDING ? compute : send)(db, row, now)
    } catch (error) {
        log.warn('calendar.reminders', 'a reminder was not computed or not sent', {
            event: row.event,
            error: error instanceof Error ? error.message : String(error),
        })
    }
}

jobs.define<{ since: number } | null>(JOB, async ({ payload, db }) => {
    const end = Date.now() + RUN_BUDGET_MS
    const now = Date.now()
    const since = payload?.since ?? now
    // The due reminders go out before the long work of the rows that are not computed yet
    const toSend = await dueRows(db, false, now, since, MOST_ROWS)
    const room = MOST_ROWS - toSend.length
    const toCompute = room > 0 ? await dueRows(db, true, now, since, room) : []
    const rows = [...toSend, ...toCompute]
    let done = 0
    for (const row of rows) {
        if (done > 0 && Date.now() >= end) break
        await runRow(db, row, now)
        done += 1
    }
    const isAll = rows.length < MOST_ROWS && done === rows.length
    const last = rows[done - 1]
    if (!isAll && last) await jobs.enqueue(JOB, { since }, { key: `${JOB}.${last.id}` })
})

cron.schedule(JOB, '* * * * *', JOB)
