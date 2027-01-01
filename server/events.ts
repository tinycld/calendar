import { hooks, reject } from 'ferrobase:server'

// The UID of a busy copy. A writer with such a UID on another event could stop an event from becoming private, because a
// UID is there one time in a calendar
const COPY_UID = 'busy:'

function refuseCopyUid(uid: string) {
    if (uid.startsWith(COPY_UID)) {
        throw reject('reserved_uid', 'This event identifier is reserved.', { field: 'ical_uid' })
    }
}

hooks.before('calendar/events', 'create', ({ record, authority, user }) => {
    if (authority !== 'user') return
    refuseCopyUid(record.ical_uid)
    if (user !== null) record.created_by = user.id
})

hooks.before('calendar/events', 'update', ({ record, authority }) => {
    if (authority === 'user') refuseCopyUid(record.ical_uid)
})
