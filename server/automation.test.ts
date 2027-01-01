import { newId, type Row } from '@ferrobase/client'
import {
    insert,
    remove,
    rows,
    type SignedInClient,
    settleJobs,
    startCoreServer,
    startWithJobs,
    type TestServer,
    testClients,
    update,
} from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, describe, expect, onTestFinished, test } from 'vitest'
import {
    CALENDARS,
    calendarOf,
    EVENTS,
    eventIn,
    GUESTS,
    HOUR,
    invite,
    MEMBERS,
    memberOf,
    stored,
    team,
} from '../tests/server-helpers'

const RULES = 'core/rules'
const DAY = 24 * HOUR
const FIELDS = ['all_day', 'calendar', 'ends', 'location', 'start', 'title']

let server: TestServer
let clients: ReturnType<typeof testClients>

beforeAll(async () => {
    server = await startWithJobs(() => startCoreServer())
    clients = testClients(server)
})

afterAll(async () => {
    clients?.close()
    await server?.stop()
})

const NO_CONDITIONS = { match: 'all', groups: [] }
const only = (field: string, op: string, value?: string) => ({
    match: 'all',
    groups: [{ match: 'all', conditions: [{ field, op, ...(value !== undefined && { value }) }] }],
})

const action = (ref: string, params: Record<string, string> = {}) => ({ uid: 'a', ref, params })
const notify = action('core:notify', { title: 'About {{title}}' })
const createEvent = (params: Record<string, string> = {}) => action('calendar:create-event', params)

const ruleOf = (author: SignedInClient, trigger: string, values: Row = {}) => ({
    id: newId(),
    name: 'rule',
    scope: 'personal',
    owner: author.id,
    trigger_ref: `calendar:${trigger}`,
    conditions: NO_CONDITIONS,
    actions: [notify],
    ...values,
})

/** The tests share the server, so a rule goes after its test. */
async function makeRule(author: SignedInClient, trigger: string, values: Row = {}) {
    const rule = ruleOf(author, trigger, values)
    await insert(author, RULES, rule)
    onTestFinished(() => server.records.delete(RULES, rule.id))
    return rule.id
}

const orgRule = (author: SignedInClient, trigger: string, values: Row = {}) =>
    makeRule(author, trigger, { scope: 'org', ...values })

async function runsOf(client: SignedInClient, rule: string) {
    await settleJobs(server)
    return (await rows(client, 'core/rule_runs')).filter(run => run.rule === rule)
}

const recordsOf = async (client: SignedInClient, rule: string) =>
    (await runsOf(client, rule)).map(run => run.record_id).sort()

const eventsOf = async (who: SignedInClient, calendar: string) =>
    (await rows(who, EVENTS)).filter(row => row.calendar === calendar)

async function personalOf(who: SignedInClient) {
    await settleJobs(server)
    const found = (await rows(who, CALENDARS)).find(row => row.personal_for === who.id)
    if (found === undefined) throw new Error(`${who.id} has no personal calendar`)
    return { id: String(found.id) }
}

describe('a rule of a person', () => {
    test('starts for the new event of another member', async () => {
        const { owner, calendar, join } = await team(clients)
        const editor = await join('editor')
        const viewer = await join('viewer')
        const ofOwner = await makeRule(owner, 'event-added')
        const ofViewer = await makeRule(viewer, 'event-added')
        const outsider = await clients.signIn('member')
        const ofOutsider = await makeRule(outsider, 'event-added')

        const made = await insert(editor, EVENTS, eventIn(calendar, { location: 'Room 1' }))

        for (const [who, rule] of [
            [owner, ofOwner],
            [viewer, ofViewer],
        ] as const) {
            const runs = await runsOf(who, rule)
            expect(runs).toMatchObject([
                {
                    record_id: made.id,
                    matched: true,
                    results: [{ ref: 'core:notify', status: 'ok' }],
                    trigger_summary: { title: 'Plan', location: 'Room 1', calendar: calendar.id },
                },
            ])
            expect(Object.keys(runs[0]?.trigger_summary ?? {}).sort()).toEqual(FIELDS)
        }
        expect(await runsOf(outsider, ofOutsider)).toEqual([])
    })

    test('never starts for a private event of a viewer, and one time for one who reads it', async () => {
        const { owner, calendar, join } = await team(clients)
        const viewer = await join('viewer')
        const ofOwner = await makeRule(owner, 'event-added')
        const ofViewer = await makeRule(viewer, 'event-added')
        const movedOfViewer = await makeRule(viewer, 'event-rescheduled')
        const goneOfViewer = await makeRule(viewer, 'event-removed')
        const movedOfOwner = await makeRule(owner, 'event-rescheduled')
        const goneOfOwner = await makeRule(owner, 'event-removed')

        const secret = await insert(owner, EVENTS, eventIn(calendar, { visibility: 'private' }))
        await settleJobs(server)
        await update(owner, EVENTS, secret.id, {
            start: secret.start + HOUR,
            ends: secret.ends + HOUR,
        })
        await settleJobs(server)
        await remove(owner, EVENTS, secret.id)

        expect(await recordsOf(owner, ofOwner)).toEqual([secret.id])
        expect(await recordsOf(owner, movedOfOwner)).toEqual([secret.id])
        expect(await recordsOf(owner, goneOfOwner)).toEqual([secret.id])
        // Core itself refuses a record that the owner of a personal rule cannot read, so these two hold with each
        // `owners`. A removed record has no such check: the third one fails with a wrong `owners`
        expect(await runsOf(viewer, ofViewer)).toEqual([])
        expect(await runsOf(viewer, movedOfViewer)).toEqual([])
        expect(await runsOf(viewer, goneOfViewer)).toEqual([])
    })

    // Not even a run with a refusal: its time says that an event was removed
    test('never starts for a member with the package level none', async () => {
        const admin = await clients.signIn('admin')
        const { owner, calendar, join } = await team(clients)
        const editor = await join('editor')
        await insert(admin, 'core/org_pkg_access', {
            id: newId(),
            user: editor.id,
            pkg: 'calendar',
            access: 'none',
        })
        const added = await makeRule(editor, 'event-added')
        const moved = await makeRule(editor, 'event-rescheduled')
        const gone = await makeRule(editor, 'event-removed')
        const ofOwner = await makeRule(owner, 'event-removed')

        const event = await insert(owner, EVENTS, eventIn(calendar))
        await settleJobs(server)
        await update(owner, EVENTS, event.id, { start: event.start + 1, ends: event.ends + 1 })
        await settleJobs(server)
        await remove(owner, EVENTS, event.id)

        expect(await recordsOf(owner, ofOwner)).toEqual([event.id])
        for (const rule of [added, moved, gone]) expect(await runsOf(editor, rule)).toEqual([])
    })

    test('starts for a guest of the event, and not for a removed event of this guest', async () => {
        const { owner, calendar, join } = await team(clients)
        const editor = await join('editor')
        const guest = await clients.signIn('member')
        const moved = await makeRule(guest, 'event-rescheduled')
        const gone = await makeRule(guest, 'event-removed')
        const goneOfEditor = await makeRule(editor, 'event-removed')
        const event = await insert(owner, EVENTS, eventIn(calendar))
        await invite(server, event, guest)

        await update(owner, EVENTS, event.id, { start: event.start + 1, ends: event.ends + 1 })
        expect(await recordsOf(guest, moved)).toEqual([event.id])
        await remove(owner, EVENTS, event.id)

        expect(await recordsOf(editor, goneOfEditor)).toEqual([event.id])
        expect((await rows(owner, GUESTS)).filter(row => row.event === event.id)).toEqual([])
        expect(await runsOf(guest, gone)).toEqual([])
    })

    test('a new title does not start event-rescheduled, and a new time does', async () => {
        const { owner, event } = await team(clients)
        const rule = await makeRule(owner, 'event-rescheduled')

        await update(owner, EVENTS, event.id, { title: 'Other', location: 'Room 2' })
        expect(await runsOf(owner, rule)).toEqual([])
        await update(owner, EVENTS, event.id, { ends: event.ends + HOUR })
        expect(await runsOf(owner, rule)).toHaveLength(1)
        await update(owner, EVENTS, event.id, { start: event.start + 1 })
        expect(await runsOf(owner, rule)).toHaveLength(2)
    })

    test('knows if an event is of a subscribed calendar', async () => {
        const { owner, calendar } = await team(clients)
        const feed = calendarOf(owner, { is_subscribed: true })
        await server.records.create(CALENDARS, feed)
        const ofFeeds = await makeRule(owner, 'event-added', {
            conditions: only('fields.from_subscription', 'is_true'),
        })
        const ofPeople = await makeRule(owner, 'event-added', {
            conditions: only('fields.from_subscription', 'is_false'),
        })

        const imported = eventIn(feed)
        await server.records.create(EVENTS, imported)
        const made = await insert(owner, EVENTS, eventIn(calendar))

        const matched = async (rule: string) =>
            (await runsOf(owner, rule)).filter(run => run.matched).map(run => run.record_id)
        expect(await matched(ofFeeds)).toEqual([imported.id])
        expect(await matched(ofPeople)).toEqual([made.id])
    })

    test('a test of the conditions finds the events of the person', async () => {
        const { event, join } = await team(clients)
        const viewer = await join('viewer')
        const answer = await viewer.connection.call(
            'calendar.automationDryRun' as never,
            {
                trigger: 'calendar:event-added',
                triggerConfig: {},
                conditions: NO_CONDITIONS,
                scope: 'personal',
            } as never
        )
        expect(answer).toMatchObject({ total: 1, matches: [{ id: event.id }] })
    })
})

/** A rule of the organization sees the events of each person, also private ones, and its run history shows them. */
describe('a rule of the organization', () => {
    test('starts for a private event of a calendar where its admin is no member, and only an admin reads the run', async () => {
        const admin = await clients.signIn('admin')
        const { owner, calendar, join } = await team(clients)
        const viewer = await join('viewer')
        const rule = await orgRule(admin, 'event-added')

        const secret = await insert(
            owner,
            EVENTS,
            eventIn(calendar, { title: 'Doctor', visibility: 'private' })
        )

        expect(await runsOf(admin, rule)).toMatchObject([
            { record_id: secret.id, trigger_summary: { title: 'Doctor' } },
        ])
        expect(await stored(admin, EVENTS, secret.id)).toBeUndefined()
        expect(await runsOf(owner, rule)).toEqual([])
        expect(await runsOf(viewer, rule)).toEqual([])
    })

    test('never starts for a busy copy', async () => {
        const admin = await clients.signIn('admin')
        const { owner, calendar, join } = await team(clients)
        const viewer = await join('viewer')
        const added = await orgRule(admin, 'event-added')
        const moved = await orgRule(admin, 'event-rescheduled')
        const gone = await orgRule(admin, 'event-removed')

        const secret = await insert(owner, EVENTS, eventIn(calendar, { visibility: 'private' }))
        const [copy] = (await eventsOf(viewer, calendar.id)).filter(row => row.is_busy_copy)
        expect(copy).toBeDefined()
        expect(await recordsOf(admin, added)).toEqual([secret.id])

        await update(owner, EVENTS, secret.id, { start: secret.start + 1, ends: secret.ends + 1 })
        expect(await recordsOf(admin, moved)).toEqual([secret.id])

        // The copy goes away, and the event stays
        await update(owner, EVENTS, secret.id, { visibility: 'default' })
        expect(await recordsOf(admin, gone)).toEqual([])

        // The event and its new copy go
        await update(owner, EVENTS, secret.id, { visibility: 'private' })
        await remove(owner, EVENTS, secret.id)
        expect(await recordsOf(admin, gone)).toEqual([secret.id])
        expect(await recordsOf(admin, added)).toEqual([secret.id])
    })
})

describe('the action that makes an event', () => {
    const isStart = only('title', 'equals', 'Start')

    /** A member with a rule that makes an event when the member adds one with the title "Start". */
    async function ready(params: Record<string, string> = {}, values: Row = {}) {
        const member = await clients.signIn('member')
        const personal = await personalOf(member)
        const rule = await makeRule(member, 'event-added', {
            conditions: isStart,
            actions: [createEvent(params)],
            ...values,
        })
        return { member, personal, rule }
    }

    const startIn = (who: SignedInClient, calendar: { id: string }) =>
        insert(who, EVENTS, eventIn(calendar, { title: 'Start' }))

    const resultOf = async (who: SignedInClient, rule: string) =>
        (await runsOf(who, rule)).flatMap(run => run.results ?? [])

    const madeIn = async (who: SignedInClient, calendar: string) =>
        (await eventsOf(who, calendar)).filter(row => row.title !== 'Start')

    test('makes it in the personal calendar, with each default', async () => {
        const { member, personal, rule } = await ready()
        const before = Date.now()
        await startIn(member, personal)

        expect(await resultOf(member, rule)).toMatchObject([{ status: 'ok' }])
        const [made, ...more] = await madeIn(member, personal.id)
        expect(more).toEqual([])
        expect(made).toMatchObject({
            title: '(untitled)',
            created_by: member.id,
            all_day: false,
            busy_status: 'OPAQUE',
            visibility: 'default',
            reminder_minutes: null,
        })
        expect(made?.start).toBeGreaterThanOrEqual(before)
        expect(made?.start).toBeLessThanOrEqual(Date.now())
        expect(made?.ends).toBe(Number(made?.start) + HOUR / 2)
    })

    test('takes the values of the params', async () => {
        const { member, personal, rule } = await ready({
            title: ' Read {{title}} ',
            description: 'From {{title}}',
            starts_in_days: '3',
            duration_minutes: '90',
            reminder_minutes: '60',
        })
        const before = Date.now() + 3 * DAY
        await startIn(member, personal)

        expect(await resultOf(member, rule)).toMatchObject([{ status: 'ok' }])
        const [made] = await madeIn(member, personal.id)
        expect(made).toMatchObject({
            title: 'Read Start',
            description: 'From Start',
            reminder_minutes: 60,
        })
        expect(made?.start).toBeGreaterThanOrEqual(before)
        expect(made?.ends).toBe(Number(made?.start) + 1.5 * HOUR)
    })

    test('an all-day event starts at 00:00 UTC and lasts one day', async () => {
        const { member, personal, rule } = await ready({
            all_day: 'true',
            starts_in_days: '2',
            duration_minutes: '5',
        })
        const day = Math.floor((Date.now() + 2 * DAY) / DAY) * DAY
        await startIn(member, personal)

        expect(await resultOf(member, rule)).toMatchObject([{ status: 'ok' }])
        expect(await madeIn(member, personal.id)).toMatchObject([
            { all_day: true, start: day, ends: day + DAY },
        ])
    })

    test('values that are no numbers of use give the defaults', async () => {
        const { member, personal, rule } = await ready({
            // A placeholder can give a text that is no number
            starts_in_days: '{{title}}',
            duration_minutes: '-5',
            reminder_minutes: '0',
        })
        await startIn(member, personal)

        expect(await resultOf(member, rule)).toMatchObject([{ status: 'ok' }])
        const [made] = await madeIn(member, personal.id)
        expect(made?.start).toBeLessThanOrEqual(Date.now())
        expect(made?.ends).toBe(Number(made?.start) + HOUR / 2)
        expect(made?.reminder_minutes).toBeNull()
    })

    test('with no personal calendar it takes an own one, then one where the person is an editor', async () => {
        const { member, personal, rule } = await ready()
        const other = await clients.signIn('member')
        const add = async (values: Row, role?: 'editor' | 'manager' | 'viewer') => {
            const calendar = calendarOf(role ? other : member, values)
            await server.records.create(CALENDARS, calendar)
            if (role) await server.records.create(MEMBERS, memberOf(calendar, member, role))
            return calendar
        }
        await add({ sort: 1, is_subscribed: true })
        await add({ sort: 1, is_deleting: true })
        await add({ sort: 1 }, 'viewer')
        await add({ is_subscribed: true }, 'editor')
        await add({ is_deleting: true }, 'manager')
        const second = await add({ sort: 3 })
        const first = await add({ sort: 2 })
        // One with no place comes after those that the person put in an order
        const unplaced = await add({})
        const shared = await add({}, 'editor')
        await server.records.delete(CALENDARS, personal.id)

        // The event of the trigger is in a calendar of another person, so no calendar here goes away with it
        const trigger = calendarOf(other)
        await server.records.create(CALENDARS, trigger)
        await server.records.create(MEMBERS, memberOf(trigger, member, 'viewer'))
        const run = async () => {
            await startIn(other, trigger)
            await settleJobs(server)
        }

        await run()
        expect(await madeIn(member, first.id)).toHaveLength(1)
        await server.records.delete(CALENDARS, first.id)
        await run()
        expect(await madeIn(member, second.id)).toHaveLength(1)
        await server.records.delete(CALENDARS, second.id)
        await run()
        expect(await madeIn(member, unplaced.id)).toHaveLength(1)
        await server.records.delete(CALENDARS, unplaced.id)
        await run()
        expect(await madeIn(member, shared.id)).toMatchObject([{ created_by: member.id }])
        await server.records.delete(CALENDARS, shared.id)
        await run()

        const skipped = {
            status: 'skipped',
            message: 'You have no calendar that you can write to.',
        }
        const results = await resultOf(member, rule)
        expect(results).toHaveLength(5)
        expect(results).toContainEqual(expect.objectContaining(skipped))
    })

    test('a person with read-only access gets a skipped action and no calendar', async () => {
        const { member, personal, rule } = await ready()
        const admin = await clients.signIn('admin')
        await insert(admin, 'core/org_pkg_access', {
            id: newId(),
            user: member.id,
            pkg: 'calendar',
            access: 'readonly',
        })
        await server.records.delete(CALENDARS, personal.id)
        const work = calendarOf(member)
        await server.records.create(CALENDARS, work)
        await server.records.create(EVENTS, eventIn(work, { title: 'Start' }))

        expect(await resultOf(member, rule)).toMatchObject([
            { status: 'skipped', message: 'Your access to Calendar is read-only.' },
        ])
        expect(await madeIn(member, work.id)).toEqual([])
        expect((await rows(member, CALENDARS)).map(row => row.id)).toEqual([work.id])
    })

    // No event of the package starts a rule of such a person, so this one runs by hand
    test('a person with the level none gets a skipped action and no event', async () => {
        const member = await clients.signIn('member')
        const personal = await personalOf(member)
        const admin = await clients.signIn('admin')
        await insert(admin, 'core/org_pkg_access', {
            id: newId(),
            user: member.id,
            pkg: 'calendar',
            access: 'none',
        })
        const rule = await makeRule(member, 'event-added', {
            trigger_ref: 'core:manual',
            actions: [createEvent()],
        })

        await member.connection.call('core.automationRun' as never, { ruleId: rule } as never)

        expect(await resultOf(member, rule)).toMatchObject([
            { status: 'skipped', message: 'You do not have access to Calendar.' },
        ])
        expect(await eventsOf(member, personal.id)).toEqual([])
    })

    // Core runs no rule of a guest, so the action has no arm for a share
    test('a rule of a person who is a guest now makes no event, also as an editor', async () => {
        const { member, personal, rule } = await ready({ title: 'Made' })
        const other = await clients.signIn('member')
        const shared = calendarOf(other)
        await server.records.create(CALENDARS, shared)
        await server.records.create(MEMBERS, memberOf(shared, member, 'editor'))
        await server.records.update('users', member.id, { role: 'guest' })
        await startIn(other, shared)
        await settleJobs(server)

        // A guest reads no rule and no run. The change of the role ends the socket
        const guest = await clients.signInAgain(member)
        expect(await madeIn(guest, shared.id)).toEqual([])
        expect(await madeIn(guest, personal.id)).toEqual([])
        expect(await server.records.get(RULES, rule)).toMatchObject({ owner: member.id })
    })

    test('a rule of the organization writes into the calendar of its author, who is the creator', async () => {
        const admin = await clients.signIn('admin')
        const personal = await personalOf(admin)
        const member = await clients.signIn('member')
        const theirs = await personalOf(member)
        // A rule cannot choose another author
        const chosen = ruleOf(admin, 'event-added', {
            scope: 'org',
            actions: [createEvent({ created_by: member.id })],
        })
        await expect(insert(admin, RULES, chosen)).rejects.toThrow('The action has no such value.')
        const rule = await orgRule(admin, 'event-added', {
            conditions: isStart,
            actions: [createEvent({ title: 'Copy' })],
        })

        await startIn(member, theirs)

        expect(await resultOf(admin, rule)).toMatchObject([{ status: 'ok' }])
        expect(await madeIn(admin, personal.id)).toMatchObject([
            { title: 'Copy', created_by: admin.id },
        ])
        expect(await madeIn(member, theirs.id)).toEqual([])
    })

    test('rules that make an event at each new event stop at the depth limit of core', async () => {
        const always = { conditions: NO_CONDITIONS }
        const { member, personal, rule } = await ready({ title: 'Again' }, always)
        await startIn(member, personal)
        // One rule does not start itself
        expect(await resultOf(member, rule)).toHaveLength(1)
        expect(await eventsOf(member, personal.id)).toHaveLength(2)

        // Two rules start each other: two events at each depth from 0 to 3
        const other = await makeRule(member, 'event-added', {
            actions: [createEvent({ title: 'Back' })],
        })
        await startIn(member, personal)
        expect(await resultOf(member, rule)).toHaveLength(5)
        expect(await resultOf(member, other)).toHaveLength(4)
        expect(await eventsOf(member, personal.id)).toHaveLength(2 + 9)
    })
})
