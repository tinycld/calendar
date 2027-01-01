import { hooks } from 'ferrobase:server'
import { type AuditHooks, auditCollection } from '@tinycld/core/server/audit'

// An owner or an admin of the organization reads the log, and cannot read a calendar where they are no member. So the
// log says that a change happened, by whom and when, and has no label and no content. Each new field with content goes in
// `redact`: `rules.test.ts` fails for one that is not there.
auditCollection({ hooks }, 'calendar/calendars', { label: [], redact: ['name', 'description'] })

auditCollection({ hooks }, 'calendar/members', { label: [] })

// A busy copy is a derived row, and the entry of its event says what happened. An entry for each copy doubles the audit
// work of a write of private events, which has a time limit (G199)
const withoutCopies: AuditHooks = {
    beforeCommit: (_address, run) =>
        hooks.beforeCommit('calendar/events', ({ changes, user, db }) =>
            run({
                changes: changes.filter(({ record, old }) => !(record ?? old)?.is_busy_copy),
                user,
                db,
            })
        ),
}

auditCollection({ hooks: withoutCopies }, 'calendar/events', {
    label: [],
    redact: [
        'title',
        'description',
        'location',
        'start',
        'ends',
        'all_day',
        'timezone',
        'recurrence',
        'recurrence_end',
        'status',
        'busy_status',
        'organizer_email',
        'visibility',
        'reminder_minutes',
        'ical_uid',
        'ics',
        'ics_mark',
        'dav_name',
    ],
})

auditCollection({ hooks }, 'calendar/guests', {
    label: [],
    // `user` names the person as the address does, and `is_private` says what `visibility` says
    redact: ['email', 'name', 'user', 'role', 'answer', 'is_private', 'added_at'],
})
