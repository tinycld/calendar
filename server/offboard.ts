// The removal of a person. It all is in one `before` hook: there the calendars of the leaver still have that owner
import { hooks, type OffboardContext, reject, type Tx } from 'ferrobase:server'
import { and, eq, inList } from '@ferrobase/client/filter'
import { packageAccessOf } from '@tinycld/core/server/pkgaccess'
import { fields } from './ferrobase-fields.ts'
import { allOf, partsOf } from './parts.ts'

const CALENDARS = 'calendar/calendars'
const MEMBERS = 'calendar/members'
const calendar = fields['calendar/calendars']
const member = fields['calendar/members']
const account = fields.users
/** The most rows of one `db.find`. A person has at most 1000 calendars on a phone. */
const MOST_ROWS = 10_000
/** A message has at most 500 characters, and a person chooses the name. */
const MOST_OF_A_NAME = 100

async function ownedBy(db: Tx, userId: string) {
    return db.find(CALENDARS, {
        where: and(eq(calendar.owner, userId)),
        fields: ['name', 'color', 'personal_for', 'is_deleting'],
        limit: MOST_ROWS,
    })
}

type Owned = Awaited<ReturnType<typeof ownedBy>>

/** The memberships of the managers of these calendars who can still sign in, the one to take first at the start. */
async function managersOf(db: Tx, calendarIds: string[]) {
    const found = await db.find(MEMBERS, {
        where: and(inList(member.calendar, calendarIds), eq(member.role, 'manager')),
        fields: ['calendar', 'user', 'color', 'added_at'],
        limit: MOST_ROWS,
    })
    const rows = allOf(found, MOST_ROWS)
    const active = new Map<string, { isGuest: boolean }>()
    for (const ids of partsOf([...new Set(rows.map(row => row.user))])) {
        const accounts = await db.find('users', {
            where: and(inList(account.id, ids)),
            fields: ['role', 'disabled', 'deleted'],
            limit: ids.length,
        })
        for (const { id, role, disabled, deleted } of accounts) {
            if (!disabled && !deleted) active.set(id, { isGuest: role === 'guest' })
        }
    }
    const full = new Set<string>()
    for (const id of active.keys()) {
        if ((await packageAccessOf(db, { id }, 'calendar')) === 'full') full.add(id)
    }
    // A manager without full access cannot use the calendar as its owner. It is still better than a refusal of the
    // removal: an admin can raise the level
    const accessRankOf = (user: string) => (full.has(user) ? 0 : 1)
    const rankOf = (user: string) => (active.get(user)?.isGuest ? 1 : 0)
    return rows
        .filter(row => active.has(row.user))
        .sort(
            (a, b) =>
                accessRankOf(a.user) - accessRankOf(b.user) ||
                rankOf(a.user) - rankOf(b.user) ||
                (a.added_at ?? 0) - (b.added_at ?? 0) ||
                a.id.localeCompare(b.id)
        )
}

type Membership = Awaited<ReturnType<typeof managersOf>>[number]

/**
 * With no new owner, only a manager can still run a calendar that other people use: no one gets the account of the leaver
 * back. Gives the manager to take for each such calendar, and refuses the removal when one of them has none.
 */
async function successorsOf(db: Tx, owned: Owned) {
    const successors = new Map<string, Membership>()
    for (const ids of partsOf(owned.map(row => row.id))) {
        const used = await db.aggregate(MEMBERS, {
            where: and(inList(member.calendar, ids)),
            groupBy: ['calendar'],
            measures: [{ fn: 'count', as: 'rows' }],
        })
        for (const manager of await managersOf(db, ids)) {
            if (!successors.has(manager.calendar)) successors.set(manager.calendar, manager)
        }
        const usedIds = new Set(used.map(({ group }) => String(group[0])))
        const left = owned.find(row => usedIds.has(row.id) && !successors.has(row.id))
        if (left === undefined) continue
        const name = left.name.slice(0, MOST_OF_A_NAME)
        // The personal calendar cannot be given away
        const what =
            left.personal_for === null
                ? `Give the calendar "${name}" to another person, or make a member a manager,`
                : `Make a member of the calendar "${name}" a manager`
        throw reject('calendar_needs_owner', `${what} before you delete the account.`)
    }
    return successors
}

/** The manager becomes the owner. The personal calendar stays with the account that is removed. */
async function promote(db: Tx, owned: Owned, successors: Map<string, Membership>) {
    const taken: string[] = []
    for (const row of owned) {
        const manager = successors.get(row.id)
        if (manager === undefined || row.personal_for !== null) continue
        // Each person keeps their color: the one of the owner is in the calendar
        const set = { owner: manager.user, color: manager.color || row.color }
        await db.update(CALENDARS, row.id, set, { record: false })
        taken.push(manager.id)
    }
    return taken
}

async function handOver({ user, to, db }: OffboardContext) {
    const owned = await ownedBy(db, user.id)
    // The owner has no row in the members
    const promoted = to === null ? await promote(db, owned, await successorsOf(db, owned)) : []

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
    const gone = [...theirs.map(row => row.id), ...promoted]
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
