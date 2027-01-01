import {
    denied,
    insert,
    remove,
    startCoreServer,
    type TestServer,
    testClients,
    unseen,
    update,
} from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import {
    CALENDARS,
    calendarOf,
    EVENTS,
    ids,
    MEMBERS,
    memberOf,
    stored,
    team,
} from '../tests/server-helpers'

const alreadyOwner = { code: 'rejected', reason: 'already_owner' }
const fixed = { code: 'rejected', reason: 'member_fixed' }
const ownColor = { code: 'rejected', reason: 'own_color_only' }

let server: TestServer
let clients: ReturnType<typeof testClients>

beforeAll(async () => {
    server = await startCoreServer()
    clients = testClients(server)
    await clients.signIn('owner')
})

afterAll(async () => {
    clients?.close()
    await server?.stop()
})

const roleOf = async (id: string) => (await server.records.get(MEMBERS, id))?.role

describe('members', () => {
    test('no member changes the own role', async () => {
        const { join } = await team(clients)
        for (const role of ['manager', 'editor', 'viewer'] as const) {
            const who = await join(role)
            const next = role === 'manager' ? 'editor' : 'manager'
            await expect(
                update(who, MEMBERS, who.membership, { role: next })
            ).rejects.toMatchObject(denied)
            expect(await roleOf(who.membership)).toBe(role)
        }
    })

    test('a member cannot add the own user', async () => {
        const { owner, calendar, join } = await team(clients)
        const viewer = await join('viewer')
        const outsider = await clients.signIn('member')
        for (const who of [owner, viewer, outsider]) {
            await expect(
                insert(who, MEMBERS, memberOf(calendar, who, 'manager'))
            ).rejects.toMatchObject(denied)
        }
    })

    test('the calendar and the user of a membership never change', async () => {
        const { owner, calendar, join } = await team(clients)
        const manager = await join('manager')
        const editor = await join('editor')
        const other = await clients.signIn('member')
        const second = await insert(owner, CALENDARS, calendarOf(owner))
        const own = await insert(editor, CALENDARS, calendarOf(editor))
        for (const who of [owner, manager]) {
            await expect(
                update(who, MEMBERS, editor.membership, { user: other.id })
            ).rejects.toMatchObject(fixed)
        }
        await expect(
            update(owner, MEMBERS, editor.membership, { calendar: second.id })
        ).rejects.toMatchObject(fixed)
        // The own row into a calendar of the member, where the role would count
        await expect(
            update(editor, MEMBERS, editor.membership, { calendar: own.id })
        ).rejects.toMatchObject(fixed)
        expect(await server.records.get(MEMBERS, editor.membership)).toMatchObject({
            calendar: calendar.id,
            user: editor.id,
        })
    })

    test('the color changes only in the own row', async () => {
        const { owner, join } = await team(clients)
        const manager = await join('manager')
        const editor = await join('editor')
        for (const who of [owner, manager]) {
            await expect(
                update(who, MEMBERS, editor.membership, { color: '#000000' })
            ).rejects.toMatchObject(ownColor)
        }
        await update(manager, MEMBERS, manager.membership, { color: '#000000' })
        expect(await stored(owner, MEMBERS, manager.membership)).toMatchObject({ color: '#000000' })
    })

    test('two members changed in one write: each is checked', async () => {
        const { owner, join } = await team(clients)
        const manager = await join('manager')
        const editor = await join('editor')
        const viewer = await join('viewer')
        const roles = (...changes: [string, string][]) =>
            changes.map(([id, role]) => ({
                op: 'update' as const,
                collection: MEMBERS,
                id,
                set: { role },
            }))
        // The second change is of the own row, so no change of the write stays
        await expect(
            manager.connection.write(
                roles([editor.membership, 'viewer'], [manager.membership, 'editor'])
            )
        ).rejects.toMatchObject(denied)
        expect(await roleOf(editor.membership)).toBe('editor')
        await owner.connection.write(
            roles([editor.membership, 'viewer'], [viewer.membership, 'editor'])
        )
        expect(await roleOf(editor.membership)).toBe('viewer')
        expect(await roleOf(viewer.membership)).toBe('editor')
    })

    test('a member cannot raise the own role with two changes in one write', async () => {
        const { calendar, event, join } = await team(clients)
        const viewer = await join('viewer')
        const manager = await join('manager')
        const accomplice = await clients.signIn('member')
        const leave = { op: 'delete' as const, collection: MEMBERS, id: viewer.membership }
        const add = (user: { id: string }, role: 'manager' | 'editor') => ({
            op: 'insert' as const,
            collection: MEMBERS,
            row: memberOf(calendar, user, role),
        })
        for (const write of [
            [leave, add(viewer, 'editor')],
            [add(accomplice, 'manager'), leave, add(viewer, 'manager')],
        ]) {
            await expect(viewer.connection.write(write)).rejects.toMatchObject(denied)
        }
        // A manager also cannot make the own row again with another role
        await expect(
            manager.connection.write([
                { op: 'delete', collection: MEMBERS, id: manager.membership },
                add(manager, 'manager'),
            ])
        ).rejects.toMatchObject(denied)
        expect(await roleOf(viewer.membership)).toBe('viewer')
        await expect(update(viewer, EVENTS, event.id, { title: 'No' })).rejects.toMatchObject(
            denied
        )
    })

    test('a member leaves, and reads nothing then', async () => {
        const { calendar, event, join } = await team(clients)
        const manager = await join('manager')
        await remove(manager, MEMBERS, manager.membership)
        expect(await ids(manager, CALENDARS)).not.toContain(calendar.id)
        expect(await ids(manager, EVENTS)).toEqual([])
        await expect(update(manager, EVENTS, event.id, { title: 'No' })).rejects.toMatchObject(
            unseen
        )
    })

    test('the owner cannot be a member', async () => {
        const { owner, calendar, join } = await team(clients)
        const manager = await join('manager')
        await expect(
            insert(manager, MEMBERS, memberOf(calendar, owner, 'viewer'))
        ).rejects.toMatchObject(alreadyOwner)
        await expect(
            insert(owner, MEMBERS, memberOf(calendar, owner, 'viewer'))
        ).rejects.toMatchObject(denied)
        expect(await ids(owner, MEMBERS)).toEqual([manager.membership])
    })
})
