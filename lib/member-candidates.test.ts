import { describe, expect, test } from 'vitest'
import { memberCandidates } from './member-candidates'

const person = (id: string, name: string, more: { email?: string; isGuest?: boolean } = {}) => ({
    id,
    name,
    email: more.email ?? null,
    isGuest: more.isGuest ?? false,
})

const persons = [
    person('ann', 'Ann'),
    person('cy', 'Cy', { email: 'cy@example.com' }),
    person('bo', 'Bo'),
    person('gus', 'Gus', { isGuest: true }),
    person('gil', 'Gil', { isGuest: true }),
]
const ids = (options: Partial<Parameters<typeof memberCandidates>[1]>) =>
    memberCandidates(persons, {
        taken: new Set(),
        guestAccess: new Map(),
        query: '',
        ...options,
    }).map(found => found.id)

describe('the persons that can be added to a calendar', () => {
    test('the owner and the members are not offered, and the names are in order', () => {
        expect(ids({ taken: new Set(['ann', 'gil', 'gus']) })).toEqual(['bo', 'cy'])
    })

    test('a guest is offered, but not one with the level none', () => {
        expect(ids({})).toEqual(['ann', 'bo', 'cy', 'gil', 'gus'])
        const guestAccess = new Map([
            ['gus', 'readonly'],
            ['gil', 'none'],
        ])
        expect(ids({ guestAccess })).toEqual(['ann', 'bo', 'cy', 'gus'])
    })

    test('the search finds a part of the name or of the email', () => {
        expect(ids({ query: ' AN ' })).toEqual(['ann'])
        expect(ids({ query: 'example' })).toEqual(['cy'])
    })
})
