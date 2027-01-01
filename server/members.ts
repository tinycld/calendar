import { hooks, reject, type Tx } from 'ferrobase:server'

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

// Of each writer, also server code. A member who becomes a guest can keep an old row `manager`: the rules of
// `schema.ts` give it no managing right
async function refuseGuestManager(db: Pick<Tx, 'get'>, row: { user: string; role: string }) {
    if (row.role !== 'manager') return
    const account = await db.get('users', row.user, { fields: ['role'] })
    if (account?.role === 'guest') {
        throw reject('guest_manager', 'A guest cannot be a Manager.', { field: 'role' })
    }
}

hooks.before('calendar/members', 'create', async ({ record, db }) => {
    await refuseGuestManager(db, record)
    const calendar = await db.get('calendar/calendars', record.calendar, { fields: ['owner'] })
    if (calendar?.owner === record.user) {
        throw reject('already_owner', 'This person is the owner of the calendar.', {
            field: 'user',
        })
    }
    record.added_at = Date.now()
})

// The role needs no hook: a field rule in the schema keeps the own one
hooks.before('calendar/members', 'update', async ({ record, old, authority, user, db }) => {
    // An update that gives nobody the role passes, as of the color of an old row
    if (record.role !== old.role || record.user !== old.user) await refuseGuestManager(db, record)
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
