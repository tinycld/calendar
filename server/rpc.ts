import { jobs, reject, rpc, type Tx, type User } from 'ferrobase:server'
import { and, eq } from '@ferrobase/client/filter'
import { viaOf } from '@tinycld/core/server/audit'
import { packageAccessOf, requirePackageWrite } from '@tinycld/core/server/pkgaccess'
import { z } from 'zod'
import {
    findPersonal,
    hasMoreThanAtOnce,
    personalCalendarKept,
    personalCalendarOf,
} from './calendars'
import { DELETE_JOB, type Deletion, deleteKey } from './delete'
import { fields } from './ferrobase-fields.ts'

const CALENDARS = 'calendar/calendars'
const MEMBERS = 'calendar/members'
const member = fields['calendar/members']

const noArgs = z.null()
const giveArgs = z.object({ calendar: z.string(), user: z.string() })
const deleteArgs = z.object({ calendar: z.string() })

function argsOf<T>(schema: z.ZodType<T>, args: unknown, message: string): T {
    const { success, data } = schema.safeParse(args)
    if (!success) throw reject('bad_arguments', message)
    return data
}

// The personal calendar for the calendar screen. It is null for a guest and for a user with read-only access who has none
export const openCalendars = rpc.define('calendar.openCalendars', async (args: null, ctx) => {
    argsOf(noArgs, args, 'Your calendars cannot be opened.')
    const level = await packageAccessOf(ctx.db, ctx.user, 'calendar')
    // This read has the rules of the caller, which give a guest with the level `none` nothing
    if (level === 'readonly' || ctx.user.role === 'guest') {
        return { id: await findPersonal(ctx.db, ctx.user.id) }
    }
    await requirePackageWrite({ db: ctx.db, reject }, ctx.user, 'calendar')
    // No client writes `personal_for`, so the rules of the caller refuse this write. The check above protects it, and the
    // calendar is always one of the caller
    return { id: await personalCalendarOf(ctx.admin.db, ctx.user.id) }
})

/**
 * The calendar for a function that only its owner can call. The read has the rules of the caller, so a person who sees
 * no calendar learns nothing of it. The writes of these functions have full authority, so this is their check.
 */
async function ownedCalendar(tx: Tx, caller: User, id: string) {
    const calendar = await tx.as(caller).get(CALENDARS, id, {
        fields: ['owner', 'personal_for', 'color', 'is_deleting'],
    })
    if (calendar === null) throw reject('no_calendar', 'This calendar is not there.')
    if (calendar.owner !== caller.id) {
        throw reject('not_owner', 'Only the owner of the calendar can do this.')
    }
    // With each level: a guest has no calendar of their own, also with one from the time as a member
    const account = await tx.get('users', caller.id, { fields: ['role'] })
    if (account?.role === 'guest') throw reject('guest_owner', 'A guest cannot do this.')
    await requirePackageWrite({ db: tx, reject }, caller, 'calendar')
    return calendar
}

export const giveCalendar = rpc.define(
    'calendar.giveCalendar',
    async (args: { calendar: string; user: string }, ctx) => {
        const { calendar: id, user } = argsOf(giveArgs, args, 'This calendar cannot be given.')
        // One transaction with full authority: no rule lets a user write `owner`. Of two calls at one time, the second
        // one reads the new owner and is refused
        await ctx.admin.db.transaction(async tx => {
            const calendar = await ownedCalendar(tx, ctx.user, id)
            if (calendar.personal_for !== null) {
                throw reject('personal_calendar', 'Your personal calendar cannot be given away.')
            }
            if (calendar.is_deleting) {
                throw reject('being_deleted', 'This calendar is being deleted.')
            }
            if (user === ctx.user.id) {
                throw reject('already_owner', 'This person is the owner of the calendar.')
            }
            const [membership] = await tx.find(MEMBERS, {
                where: and(eq(member.calendar, id), eq(member.user, user)),
                fields: ['color'],
                limit: 1,
            })
            if (!membership) {
                throw reject('not_member', 'Add this person to the calendar first.')
            }
            const account = await tx.get('users', user, { fields: ['role', 'disabled'] })
            if (account?.disabled !== false) {
                throw reject('disabled_user', 'This person is turned off.')
            }
            if (account.role === 'guest') {
                throw reject('guest_owner', 'A guest cannot own a calendar.')
            }
            // An owner with less cannot change, give away or delete the calendar
            if ((await packageAccessOf(tx, { id: user }, 'calendar')) !== 'full') {
                throw reject(
                    'new_owner_no_access',
                    'This person does not have full access to Calendar. An admin can change the access.'
                )
            }
            await tx.delete(MEMBERS, membership.id)
            // Each person keeps their color: the one of the owner is in the calendar, each other one in the membership
            await tx.update(
                CALENDARS,
                id,
                { owner: user, color: membership.color || calendar.color },
                { record: false }
            )
            await tx.create(
                MEMBERS,
                { calendar: id, user: ctx.user.id, role: 'manager', color: calendar.color },
                { record: false }
            )
        })
        return { owner: user }
    }
)

export const deleteCalendar = rpc.define(
    'calendar.deleteCalendar',
    async (args: { calendar: string }, ctx) => {
        const { calendar: id } = argsOf(deleteArgs, args, 'This calendar cannot be deleted.')
        const state = await ctx.admin.db.transaction(async tx => {
            const calendar = await ownedCalendar(tx, ctx.user, id)
            if (calendar.personal_for !== null) throw personalCalendarKept()
            if (!(await hasMoreThanAtOnce(tx, id))) {
                await tx.as(ctx.user).delete(CALENDARS, id)
                return 'deleted' as const
            }
            // Only server code writes it. It stops new events, and it lets the owner delete the events of a
            // subscribed calendar
            if (!calendar.is_deleting) {
                await tx.update(CALENDARS, id, { is_deleting: true }, { record: false })
            }
            const deletion: Deletion = {
                calendar: id,
                user: ctx.user.id,
                via: viaOf(ctx.session),
            }
            await jobs.enqueue(DELETE_JOB, deletion, { key: deleteKey(id) })
            return 'deleting' as const
        })
        return { state }
    }
)
