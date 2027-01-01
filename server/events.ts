import { hooks, reject } from 'ferrobase:server'
// By the npm name: with a relative import, the build takes the file as server code, and the app cannot import it
import { visibilityOfText } from '@tinycld/calendar/shared/ics-class'
import { recurrenceEnd } from '@tinycld/calendar/shared/recurrence-end'
import { keepAuthor } from './author.ts'

// The UID of a busy copy. A writer with such a UID on another event could stop an event from becoming private, because a
// UID is there one time in a calendar
const COPY_UID = 'busy:'
// A change of only these fields is no change of the event for a phone
const SERVER_FIELDS = new Set(['ics', 'ics_mark', 'dav_name', 'updated'])

function refuseCopyUid(uid: string) {
    if (uid.startsWith(COPY_UID)) {
        throw reject('reserved_uid', 'This event identifier is reserved.', { field: 'ical_uid' })
    }
}

function refuseBadRange(start: number, ends: number) {
    if (ends < start) {
        throw reject('bad_range', 'An event cannot end before it starts.', { field: 'ends' })
    }
}

hooks.before('calendar/events', 'create', ({ record, authority, user }) => {
    if (authority === 'user') refuseCopyUid(record.ical_uid)
    keepAuthor({ record, old: null, authority, user })
    record.updated = Date.now()
    // A busy copy has the values of its event
    if (record.is_busy_copy) return
    refuseBadRange(record.start, record.ends)
    // Only `dav` and other server code write a text, and `dav` computes the end of the series from it. It gives null for
    // an event with no rule, and null means "no end" for a reader
    if (!record.ics) {
        record.recurrence_end = recurrenceEnd(record)
        return
    }
    if (!record.recurrence) record.recurrence_end ??= record.ends
    record.visibility = visibilityOfText(record.ics, null, record.visibility)
})

hooks.before('calendar/events', 'update', ({ record, old, authority, user }) => {
    if (authority === 'user') refuseCopyUid(record.ical_uid)
    // The field rule of `created_by` permits `db.as(user)`, and no user changes the creator of an event
    keepAuthor({ record, old, authority, user })
    if (!record.is_busy_copy) {
        refuseBadRange(record.start, record.ends)
        if (record.ics && record.ics !== old.ics) {
            if (!record.recurrence) record.recurrence_end ??= record.ends
            record.visibility = visibilityOfText(record.ics, old.ics ?? null, record.visibility)
        } else {
            const isMoved =
                record.start !== old.start ||
                record.ends !== old.ends ||
                record.recurrence !== old.recurrence
            record.recurrence_end = isMoved ? recurrenceEnd(record) : old.recurrence_end
        }
    }
    const isChanged = Object.entries(record).some(
        ([field, value]) =>
            !SERVER_FIELDS.has(field) && value !== (old as Record<string, unknown>)[field]
    )
    record.updated = isChanged ? Date.now() : old.updated
})
