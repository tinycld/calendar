import { type AdminDb, hooks, newId } from 'ferrobase:server'
import { and, inList } from '@ferrobase/client/filter'
import { fields } from './ferrobase-fields.ts'
import { allOf, partsOf } from './parts.ts'

const EVENTS = 'calendar/events'
const GUESTS = 'calendar/guests'
const event = fields['calendar/events']
const guest = fields['calendar/guests']

// The fields of the event that its busy copy has. Each other field can say something private. `private.test.ts` fails
// for a field of the schema that it does not know
const COPIED = [
    'calendar',
    'created_by',
    'start',
    'ends',
    'all_day',
    'timezone',
    'recurrence',
    'recurrence_end',
    'busy_status',
] as const

type Write = Parameters<AdminDb['batch']>[0][number]

const isPrivate = (row: { readonly visibility: string } | null) => row?.visibility === 'private'

// The most guest rows that one write reads
const MOST_GUESTS = 10_000

// One hook for all changes of a write, with one read and one write: it shares 100 ms with the audit log.
// There is no cap of events in one write or of guests on one event, and no screen makes that many. The promise is
// `MOST_PRIVATE_EVENTS_IN_A_WRITE` of `shared/write-limits.ts`, and an event with 100 guests, each measured with a
// quarter of the limit. A much larger write can fail with `hook_timeout`, as a whole, so nothing is left open (G199).
hooks.beforeCommit(EVENTS, async ({ changes, db }) => {
    // The writes of this hook are copies. A copy goes with its event by the cascade
    const real = changes.flatMap(({ id, record, old }) =>
        record === null || record.is_busy_copy ? [] : [{ id, record, old }]
    )
    const ofCopies = real.filter(({ record, old }) => {
        if (isPrivate(record) !== isPrivate(old)) return true
        return isPrivate(record) && COPIED.some(field => record[field] !== old?.[field])
    })
    // A guest row has the calendar and the mark of its event. The rows that this write makes are right by their hooks
    const ofGuests = real.flatMap(({ id, record, old }) =>
        old !== null && (isPrivate(record) !== isPrivate(old) || record.calendar !== old.calendar)
            ? [{ id, calendar: record.calendar, is_private: isPrivate(record) }]
            : []
    )
    if (ofCopies.length === 0 && ofGuests.length === 0) return

    const copies = new Map<string, string>()
    const withCopy = ofCopies.filter(({ old }) => isPrivate(old)).map(({ id }) => id)
    for (const ids of partsOf(withCopy)) {
        const found = await db.find(EVENTS, {
            where: and(inList(event.busy_for, ids)),
            fields: ['busy_for'],
            limit: ids.length,
        })
        for (const copy of found) copies.set(String(copy.busy_for), copy.id)
    }
    const writes = ofCopies.flatMap<Write>(({ id, record }) => {
        const copy = copies.get(id)
        if (!isPrivate(record)) return copy ? [{ delete: EVENTS, id: copy }] : []
        const values = Object.fromEntries(COPIED.map(field => [field, record[field]])) as Pick<
            typeof record,
            (typeof COPIED)[number]
        >
        if (copy) return [{ update: EVENTS, id: copy, set: values }]
        return [
            {
                create: EVENTS,
                record: {
                    ...values,
                    title: 'Busy',
                    is_busy_copy: true,
                    busy_for: id,
                    ical_uid: `busy:${id}`,
                    // With no name, `dav` gives the copy the address `<id>.ics`, and a writer who does not see the copy
                    // can make an event with that name. A random name that only its readers see has the unique index
                    dav_name: `busy-${newId()}.ics`,
                },
            },
        ]
    })

    const wanted = new Map(ofGuests.map(change => [change.id, change]))
    for (const ids of partsOf([...wanted.keys()])) {
        const rows = await db.find(GUESTS, {
            where: inList(guest.event, ids),
            fields: ['event', 'calendar', 'is_private'],
            limit: MOST_GUESTS,
        })
        for (const row of allOf(rows, MOST_GUESTS)) {
            const next = wanted.get(row.event)
            if (next === undefined) continue
            const set = { calendar: next.calendar, is_private: next.is_private }
            writes.push({ update: GUESTS, id: row.id, set })
        }
    }

    if (writes.length > 0) await db.batch(writes)
})
