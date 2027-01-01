import { defineSeed, type SeedContext, type SeedUserRecord } from '@ferrobase/client/seed'
import {
    CALENDARS,
    type CalendarKey,
    EVENTS,
    MANY_EVENTS,
    MEMBERS,
    manyEvent,
    PERSONAL,
    PERSONAL_COLOR,
    SEED_ZONE,
    type SeedEvent,
    seedTimes,
} from '@tinycld/calendar/shared/seed-data'

const OWNER = 'user@tinycld.org'
const OTHER = 'collaborator@tinycld.org'

interface SeedCalendar {
    id: string
    owner: string
}

type Calendars = Map<CalendarKey, SeedCalendar>

export default defineSeed(async ctx => {
    // A server that nobody has set up
    if (ctx.env === 'firstrun') return
    const owner = await ctx.users.get(OWNER)
    if (owner === null) throw new Error(`the seed of core makes ${OWNER}`)
    // `test-setup-alone` has only the owner
    const other = await ctx.users.get(OTHER)
    const calendars = await putCalendars(ctx, owner, other)
    await putEvents(ctx, calendars, owner.id)
    if (ctx.env === 'test-many-events') await putManyEvents(ctx, owner.id)
})

async function putCalendars(
    ctx: SeedContext,
    owner: SeedUserRecord,
    other: SeedUserRecord | null
): Promise<Calendars> {
    const personal = await putPersonal(ctx, owner)
    const calendars: Calendars = new Map([[PERSONAL, { id: personal, owner: owner.id }]])
    for (const { key, name, color, description, isShared } of CALENDARS) {
        const holder = isShared ? other : owner
        if (holder === null) continue
        const id = ctx.id(`calendar:${key}`)
        await ctx.put('calendar/calendars', {
            id,
            owner: holder.id,
            name,
            color,
            description,
            timezone: SEED_ZONE,
        })
        calendars.set(key, { id, owner: holder.id })
    }
    for (const { calendar, role } of MEMBERS) {
        const shared = calendars.get(calendar)
        if (shared === undefined) continue
        const id = ctx.id(`member:${calendar}`)
        await ctx.put('calendar/members', { id, calendar: shared.id, user: owner.id, role })
    }
    return calendars
}

async function findPersonal(ctx: SeedContext, user: string) {
    const [calendar] = await ctx.db.find('calendar/calendars', {
        where: { personal_for: { _eq: user } },
        fields: ['id'],
        limit: 1,
    })
    return calendar?.id ?? null
}

// The unique index on `personal_for`: the hook made a calendar since the read
const isTaken = (error: unknown) =>
    error instanceof Error && 'code' in error && error.code === 'conflict'

// The hook of a new user can run before the seed of this package, or during it. A calendar of the hook is not one of the
// seed, and `put` refuses such a row. So the seed then uses that calendar. The values here are those of the hook, so a
// server has the same calendar in each case
async function putPersonal(ctx: SeedContext, user: SeedUserRecord) {
    const id = ctx.id(`calendar:${user.email}`)
    const found = await findPersonal(ctx, user.id)
    // A later run puts the calendar of the seed again: else the seed deletes it
    if (found !== null && found !== id) return found
    try {
        await ctx.put('calendar/calendars', {
            id,
            owner: user.id,
            personal_for: user.id,
            name: user.name,
            color: PERSONAL_COLOR,
        })
        return id
    } catch (error) {
        if (!isTaken(error)) throw error
        const made = await findPersonal(ctx, user.id)
        if (made === null) throw error
        return made
    }
}

function eventRow(ctx: SeedContext, event: SeedEvent, { id: calendar, owner }: SeedCalendar) {
    const { title, description, location, recurrence, visibility } = event
    const id = ctx.id(`event:${event.key}`)
    return {
        id,
        calendar,
        created_by: owner,
        title,
        description,
        location,
        ...seedTimes(event, ctx.clock),
        all_day: event.all_day,
        timezone: SEED_ZONE,
        recurrence,
        visibility,
        busy_status: event.busy_status,
        reminder_minutes: event.reminder_minutes,
        ical_uid: `${id}@tinycld.org`,
    }
}

// The server makes the busy copy of a private event, and the seed writes none
async function putEvents(ctx: SeedContext, calendars: Calendars, user: string) {
    for (const event of EVENTS) {
        const calendar = calendars.get(event.calendar)
        if (calendar === undefined) continue
        const row = eventRow(ctx, event, calendar)
        await ctx.put('calendar/events', row)
        for (const { email, name, answer, role } of event.guests) {
            await ctx.put('calendar/guests', {
                // The server links an address alone only to an account that proved it
                ...(email === OWNER ? { user } : {}),
                id: ctx.id(`guest:${event.key}:${email}`),
                event: row.id,
                calendar: calendar.id,
                email,
                name,
                answer,
                role,
            })
        }
    }
}

// The most events of one write: the hooks of a write share their time (G199)
const MANY_AT_ONCE = 100

// Thousands of `ctx.put` are one transaction each, so these rows go in batches with `ctx.db`. The seed does not own
// them: a second run finds a batch and leaves it
async function putManyEvents(ctx: SeedContext, owner: string) {
    const calendars: SeedCalendar[] = []
    for (let number = 1; number <= MANY_EVENTS.calendars; number += 1) {
        const id = ctx.id(`calendar:load${number}`)
        const name = `Load ${number}`
        await ctx.put('calendar/calendars', { id, owner, name, timezone: SEED_ZONE })
        calendars.push({ id, owner })
    }
    for (let first = 1; first <= MANY_EVENTS.count; first += MANY_AT_ONCE) {
        const last = Math.min(first + MANY_AT_ONCE - 1, MANY_EVENTS.count)
        const rows = Array.from({ length: last - first + 1 }, (_, index) => {
            const event = manyEvent(first + index)
            return eventRow(ctx, event, calendars[event.calendarNumber])
        })
        if (await ctx.db.get('calendar/events', rows[0].id)) continue
        await ctx.db.transaction(async tx => {
            for (const row of rows) await tx.create('calendar/events', row)
        })
    }
}
