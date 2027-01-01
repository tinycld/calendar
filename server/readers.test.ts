// The check of a send, in its transaction. A test of the server cannot change a row between the read of the audience and
// that transaction, so this test gives the function a db with the rows of that later time
import type { ReadDb } from 'ferrobase:server'
import { describe, expect, test } from 'vitest'
import { stillReaders } from './readers.ts'

interface Rows {
    calendar: { owner: string; is_deleting?: boolean } | null
    members?: { user: string; role: string }[]
    guests?: { user: string }[]
}

const dbOf = ({ calendar, members = [], guests = [] }: Rows) =>
    ({
        get: async () => calendar,
        find: async (collection: string) => (collection === 'calendar/members' ? members : guests),
    }) as unknown as ReadDb

// The people whom the send read before: the owner, an editor and a viewer
const PLANNED = ['owner', 'editor', 'viewer']
const MEMBERS = [
    { user: 'editor', role: 'editor' },
    { user: 'viewer', role: 'viewer' },
]
const still = (rows: Rows, visibility = 'default') =>
    stillReaders(dbOf(rows), 'event', { calendar: 'calendar', visibility }, PLANNED)

describe('the people of a send, in its transaction', () => {
    const calendar = { owner: 'owner' }

    test('each one, when nothing changed', async () => {
        expect(await still({ calendar, members: MEMBERS })).toEqual(PLANNED)
    })

    test('no viewer of an event that became private, but a viewer who is a guest', async () => {
        const rows = { calendar, members: MEMBERS }
        expect(await still(rows, 'private')).toEqual(['owner', 'editor'])
        expect(await still({ ...rows, guests: [{ user: 'viewer' }] }, 'private')).toEqual(PLANNED)
    })

    test('not the old owner of a calendar with a new one, and no new person', async () => {
        expect(await still({ calendar: { owner: 'heir' }, members: MEMBERS })).toEqual([
            'editor',
            'viewer',
        ])
    })

    test('nobody for a calendar that is gone or is being deleted', async () => {
        const guests = [{ user: 'viewer' }]
        expect(await still({ calendar: null, guests })).toEqual([])
        expect(await still({ calendar: { ...calendar, is_deleting: true }, guests })).toEqual([])
    })
})
