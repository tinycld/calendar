// The table of the next reminder of each event, and the job that sends the due ones
import { type AdminDb, cron, hooks, jobs, log, type Tx } from 'ferrobase:server'
import { and, eq, gt, inList, lte, or } from '@ferrobase/client/filter'
// By the package name: the app imports these files too, and a relative import would make them server code
import { eventPath, titleOf } from '@tinycld/calendar/shared/links'
import { nextReminder, reminderBody } from '@tinycld/calendar/shared/next-reminder'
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
    const writes = moved.flatMap<Write>(({ id, record }) => {
        const next = nextReminder(record, now, clock)
        const row = rows.get(id)
        if (next === null) return row ? [{ delete: REMINDERS, id: row }] : []
        if (row) return [{ update: REMINDERS, id: row, set: next }]
        return [{ create: REMINDERS, record: { event: id, ...next } }]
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
                    { key: `reminder:${event}:${occurrence}` }
                )
            }
            // After this instance, and not one that is too late to send
            const after = Math.max(occurrence - (minutes ?? 0) * 60_000 + 1, now - LATE_MS)
            const next = nextReminder(found, after, clock)
            if (next === null) await tx.delete(REMINDERS, id)
            else await tx.update(REMINDERS, id, next, { record: false })
        },
        { key: `reminder-${id}-${at}` }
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
            await send(db, row, now)
        } catch (error) {
            log.warn('calendar.reminders', 'a reminder was not sent', {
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
