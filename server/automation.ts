// The triggers and the action of a rule
import { db, hooks, type ReadDb, rpc } from 'ferrobase:server'
import { and, eq, inList } from '@ferrobase/client/filter'
// By the package name: the app imports these files too, and a relative import would make them server code
import { BUSY_STATUS } from '@tinycld/calendar/shared/busy-status'
import { labelOf } from '@tinycld/calendar/shared/links'
import { provideAutomation, type TriggerParts } from '@tinycld/core/server/automation/registry'
import { packageAccessOf } from '@tinycld/core/server/pkgaccess'
import type { AutomationDefinitions, FieldRef } from '@tinycld/core/shared/lib/automation/types'
import { fields } from './ferrobase-fields.ts'
import { audienceOf, audienceOfRemoved } from './notify.ts'
import { allOf, partsOf } from './parts.ts'
import { shape } from './shape'

const CALENDARS = 'calendar/calendars'
const MEMBERS = 'calendar/members'
const EVENTS = 'calendar/events'
const calendar = fields['calendar/calendars']
const member = fields['calendar/members']

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
const DEFAULT_MINUTES = 30
// The largest numbers of a param. They keep each date valid
const MOST_DAYS = 36_500
const MOST_MINUTES = MOST_DAYS * 24 * 60
/** The most memberships of one person that the action reads. */
const MOST_MEMBERSHIPS = 10_000

const FIELDS: FieldRef[] = [
    'title',
    'location',
    'start',
    { key: 'ends', label: 'End' },
    { key: 'all_day', label: 'All day' },
    'calendar',
]

const definitions: AutomationDefinitions = {
    triggers: [
        {
            id: 'event-added',
            label: 'An event is added',
            collection: EVENTS,
            on: 'create',
            fields: FIELDS,
            // A feed adds many events at one time, and a rule must be able to leave them out
            extraFields: [
                { key: 'from_subscription', label: 'From a subscribed feed', type: 'boolean' },
            ],
        },
        {
            id: 'event-rescheduled',
            label: 'An event is rescheduled',
            collection: EVENTS,
            on: 'update',
            watch: ['start', 'ends'],
            fields: FIELDS,
        },
        {
            id: 'event-removed',
            label: 'An event is removed',
            collection: EVENTS,
            on: 'delete',
            fields: ['title', 'location', 'start', { key: 'ends', label: 'End' }, 'calendar'],
        },
    ],
    actions: [
        {
            // Not a record action: the server must find the calendar and compute the times
            id: 'create-event',
            label: 'Create an event',
            kind: 'native',
            params: [
                { key: 'title', type: 'text', label: 'Title' },
                { key: 'description', type: 'text', label: 'Description' },
                { key: 'starts_in_days', type: 'number', label: 'Starts in (days)' },
                { key: 'duration_minutes', type: 'number', label: 'Duration (minutes)' },
                { key: 'all_day', type: 'boolean', label: 'All day' },
                { key: 'reminder_minutes', type: 'number', label: 'Remind before (minutes)' },
            ],
        },
    ],
}

const textOf = (value: unknown) => (typeof value === 'string' ? value : null)

// A personal rule belongs to the people who hear of the event. A rule of the organization does not ask this: it sees
// each event, also a private one (a decision of the owner of the product, see `docs/automation.md`)
const eventParts: TriggerParts = {
    ownerFields: ['created_by', 'visibility', 'is_busy_copy'],
    // A busy copy is no event: its event starts the rules
    accepts: record => record.is_busy_copy !== true,
    async owners(record, { db }) {
        if ((await db.get(EVENTS, record.id, { fields: ['calendar'] })) !== null) {
            return audienceOf(db, record.id)
        }
        return audienceOfRemoved(db, {
            calendar: String(record.calendar),
            created_by: textOf(record.created_by),
            visibility: String(record.visibility),
        })
    },
}

/** A calendar that takes a new event: a feed fills a subscribed one, and one that is being deleted takes none. */
const isOpen = and(eq(calendar.is_subscribed, false), eq(calendar.is_deleting, false))

async function firstOpen(
    asOwner: ReadDb,
    ofUser: typeof calendar.owner | typeof calendar.personal_for,
    userId: string
) {
    const [found] = await asOwner.find(CALENDARS, {
        where: and(isOpen, eq(ofUser, userId)),
        orderBy: [
            // A calendar with no place comes after those that the person put in an order
            { field: 'sort', direction: 'asc', nulls: 'last' },
            { field: 'id', direction: 'asc' },
        ],
        fields: ['owner'],
        limit: 1,
    })
    return found?.id ?? null
}

async function firstShared(asOwner: ReadDb, userId: string) {
    const found = await asOwner.find(MEMBERS, {
        where: and(eq(member.user, userId), inList(member.role, ['manager', 'editor'])),
        orderBy: [
            { field: 'added_at', direction: 'asc' },
            { field: 'id', direction: 'asc' },
        ],
        fields: ['calendar'],
        limit: MOST_MEMBERSHIPS,
    })
    const wanted = allOf(found, MOST_MEMBERSHIPS).map(row => row.calendar)
    for (const ids of partsOf(wanted)) {
        const open = await asOwner.find(CALENDARS, {
            where: and(isOpen, inList(calendar.id, ids)),
            fields: ['owner'],
            limit: ids.length,
        })
        const openIds = new Set(open.map(row => row.id))
        const first = ids.find(id => openIds.has(id))
        if (first !== undefined) return first
    }
    return null
}

/** The personal calendar, else the first own one, else the first one where the person is a manager or an editor. */
const targetCalendar = async (asOwner: ReadDb, userId: string) =>
    (await firstOpen(asOwner, calendar.personal_for, userId)) ??
    (await firstOpen(asOwner, calendar.owner, userId)) ??
    (await firstShared(asOwner, userId))

/** A whole number of a param, up to `most` in each direction. `fallback` for each other text. */
function wholeNumber(text: string | undefined, fallback: number, most: number) {
    const value = Number(text?.trim() || Number.NaN)
    return Number.isInteger(value) && Math.abs(value) <= most ? value : fallback
}

function timesOf(params: Readonly<Record<string, string>>, now: number) {
    const start = now + wholeNumber(params.starts_in_days, 0, MOST_DAYS) * DAY
    if (params.all_day?.trim().toLowerCase() === 'true') {
        const midnight = Math.floor(start / DAY) * DAY
        return { all_day: true, start: midnight, ends: midnight + DAY }
    }
    const given = wholeNumber(params.duration_minutes, DEFAULT_MINUTES, MOST_MINUTES)
    const minutes = given < 0 ? DEFAULT_MINUTES : given
    return { all_day: false, start, ends: start + minutes * MINUTE }
}

provideAutomation('calendar', definitions, {
    server: { db, hooks, rpc },
    schema: shape,
    triggers: {
        'event-added': {
            ...eventParts,
            async fields({ db, record }) {
                const id = textOf(record.calendar)
                const found =
                    id === null ? null : await db.get(CALENDARS, id, { fields: ['is_subscribed'] })
                const value = found?.is_subscribed ?? null
                const label = 'From a subscribed feed'
                return [{ key: 'from_subscription', label, type: 'boolean', value }]
            },
        },
        'event-rescheduled': eventParts,
        'event-removed': eventParts,
    },
    actions: {
        'create-event': {
            // `owner` is the owner of the rule, also in a rule of the organization: the event goes into a calendar of
            // this person
            async run({ params, owner, db: asOwner, write, skip }) {
                const level = await packageAccessOf(asOwner, owner, 'calendar')
                if (level !== 'full') {
                    return skip(
                        level === 'readonly'
                            ? 'Your access to Calendar is read-only.'
                            : 'You do not have access to Calendar.'
                    )
                }
                const target = await targetCalendar(asOwner, owner.id)
                if (target === null) return skip('You have no calendar that you can write to.')
                const reminder = wholeNumber(params.reminder_minutes, 0, MOST_MINUTES)
                const event = {
                    calendar: target,
                    title: params.title?.trim() || '(untitled)',
                    description: params.description ?? '',
                    ...timesOf(params, Date.now()),
                    busy_status: BUSY_STATUS.busy,
                    reminder_minutes: reminder > 0 ? reminder : null,
                    ical_uid: crypto.randomUUID(),
                }
                // With the rules of the person, and with the mark of the rule, which stops rules that start each other
                const made = await write(tx => tx.create(EVENTS, event))
                // A job has no caller, so a write with the rules of a user gets no author (`author.ts`). The rules
                // permitted the event, so the server itself names the person
                await db.update(EVENTS, made.id, { created_by: owner.id }, { record: false })
            },
        },
    },
    recordLabels: {
        [EVENTS]: ({ title, visibility }) => labelOf(textOf(title), visibility),
    },
})
