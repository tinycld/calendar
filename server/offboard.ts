// The removal of a person. It all is in one `before` hook: there the calendars of the leaver still have that owner
import { hooks, type OffboardContext, reject, type Tx } from 'ferrobase:server'
import { and, eq, inList } from '@ferrobase/client/filter'
import { fields } from './ferrobase-fields.ts'
import { partsOf } from './parts.ts'

const CALENDARS = 'calendar/calendars'
const MEMBERS = 'calendar/members'
const calendar = fields['calendar/calendars']
const member = fields['calendar/members']
/** The most rows of one `db.find`. A person has at most 1000 calendars on a phone. */
const MOST_ROWS = 10_000
/** A message has at most 500 characters, and a person chooses the name. */
const MOST_OF_A_NAME = 100

async function ownedBy(db: Tx, userId: string) {
    return db.find(CALENDARS, {
        where: and(eq(calendar.owner, userId)),
        fields: ['name', 'personal_for', 'is_deleting'],
        limit: MOST_ROWS,
    })
}

type Owned = Awaited<ReturnType<typeof ownedBy>>

/**
 * With no new owner, only a manager can still run a calendar that other people use: no one gets the account of the leaver
 * back.
 */
async function refuseUnmanaged(db: Tx, owned: Owned) {
    for (const ids of partsOf(owned.map(row => row.id))) {
        const groups = await db.aggregate(MEMBERS, {
            where: and(inList(member.calendar, ids)),
            groupBy: ['calendar', 'role'],
            measures: [{ fn: 'count', as: 'rows' }],
        })
        const managed = new Set(
            groups.flatMap(({ group }) => (group[1] === 'manager' ? [String(group[0])] : []))
        )
        const used = new Set(groups.map(({ group }) => String(group[0])))
        const left = owned.find(row => used.has(row.id) && !managed.has(row.id))
        if (left === undefined) continue
        const name = left.name.slice(0, MOST_OF_A_NAME)
        // The personal calendar cannot be given away
        const what =
            left.personal_for === null
                ? `Give the calendar "${name}" to another person, or make a member a manager,`
                : `Make a member of the calendar "${name}" a manager`
        throw reject('calendar_needs_owner', `${what} before you delete the account.`)
    }
}

async function handOver({ user, to, db }: OffboardContext) {
    const owned = await ownedBy(db, user.id)
    if (to === null) await refuseUnmanaged(db, owned)

    const leaver = user.name.trim() || user.email || 'a removed person'
    for (const row of owned) {
        const isPersonal = row.personal_for !== null
        if (!isPersonal && !row.is_deleting) continue
        const name = isPersonal && row.name !== leaver ? `${row.name} (${leaver})` : row.name
        // A new owner keeps one personal calendar of their own. A delete that is at work stops: its person is gone
        const set = { personal_for: null, is_deleting: false, name }
        await db.update(CALENDARS, row.id, set, { record: false })
    }

    const theirs = await db.find(MEMBERS, {
        where: and(eq(member.user, user.id)),
        fields: ['calendar'],
        limit: MOST_ROWS,
    })
    const gone = theirs.map(row => row.id)
    // The new owner is no member of a calendar that this person owns now
    if (to !== null) {
        for (const ids of partsOf(owned.map(row => row.id))) {
            const double = await db.find(MEMBERS, {
                where: and(eq(member.user, to.id), inList(member.calendar, ids)),
                fields: ['calendar'],
                limit: ids.length,
            })
            gone.push(...double.map(row => row.id))
        }
    }
    if (gone.length > 0) await db.batch(gone.map(id => ({ delete: MEMBERS, id })))
    return { membershipsRemoved: theirs.length }
}

hooks.offboard.before(handOver)
