import { hooks, reject } from 'ferrobase:server'

// A rule cannot compare the old row with the new one. So these hooks keep the parts of a row that a user cannot change.
// `authority === 'user'` is each write with the rules of a user: a client, `db.as(user)` and `dav`

// The function that gives a calendar to another person writes with full authority
hooks.before('calendar/calendars', 'update', ({ record, old, authority }) => {
    if (authority === 'user' && record.owner !== old.owner) {
        throw reject('owner_fixed', 'Only the owner can give a calendar to another person.', {
            field: 'owner',
        })
    }
})

hooks.before('calendar/members', 'create', async ({ record, db }) => {
    const calendar = await db.get('calendar/calendars', record.calendar, { fields: ['owner'] })
    if (calendar?.owner === record.user) {
        throw reject('already_owner', 'This person is the owner of the calendar.', {
            field: 'user',
        })
    }
    record.added_at = Date.now()
})

// The role needs no hook: a field rule in the schema keeps the own one
hooks.before('calendar/members', 'update', ({ record, old, authority, user }) => {
    if (authority !== 'user') return
    if (record.calendar !== old.calendar || record.user !== old.user) {
        throw reject('member_fixed', 'A membership cannot move to another calendar or person.')
    }
    if (record.color !== old.color && old.user !== user?.id) {
        throw reject('own_color_only', 'Only the member can change their color.', {
            field: 'color',
        })
    }
})
