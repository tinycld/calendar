import { describe, expect, test } from 'vitest'
import { settingsRights } from './settings-rights'

const calendar = { owner: 'ann', personal_for: null, is_deleting: false }
const NOTHING = {
    canEdit: false,
    canGive: false,
    canDelete: false,
    canLeave: false,
    hasOwnColor: false,
}

describe('what a user can do in the settings of a calendar', () => {
    test('the owner changes, gives and deletes it', () => {
        const rights = settingsRights(calendar, { userId: 'ann', access: 'full' })
        expect(rights).toEqual({ ...NOTHING, canEdit: true, canGive: true, canDelete: true })
    })

    test('the personal calendar stays with its owner', () => {
        const personal = { ...calendar, personal_for: 'ann' }
        const rights = settingsRights(personal, { userId: 'ann', access: 'full' })
        expect(rights).toEqual({ ...NOTHING, canEdit: true })
    })

    test('a manager changes it and can leave', () => {
        const rights = settingsRights(calendar, { userId: 'bo', access: 'full', role: 'manager' })
        expect(rights).toEqual({ ...NOTHING, canEdit: true, canLeave: true, hasOwnColor: true })
    })

    test.each(['editor', 'viewer'] as const)('an %s only picks a color and leaves', role => {
        const rights = settingsRights(calendar, { userId: 'bo', access: 'full', role })
        expect(rights).toEqual({ ...NOTHING, canLeave: true, hasOwnColor: true })
    })

    test('with read-only access there is no control', () => {
        const rights = settingsRights(calendar, { userId: 'ann', access: 'readonly' })
        expect(rights).toEqual(NOTHING)
    })

    test('a calendar that is being deleted has no control', () => {
        const gone = { ...calendar, is_deleting: true }
        expect(settingsRights(gone, { userId: 'ann', access: 'full' })).toEqual(NOTHING)
    })

    test.each([
        'manager',
        'editor',
        'viewer',
    ] as const)('a guest with no level and the role %s only picks a color and leaves', role => {
        const viewer = { userId: 'bo', access: 'shared', role, isGuest: true } as const
        const rights = settingsRights(calendar, viewer)
        expect(rights).toEqual({ ...NOTHING, canLeave: true, hasOwnColor: true })
    })

    test('a guest with full access and an old row manager changes nothing', () => {
        const viewer = { userId: 'bo', access: 'full', role: 'manager', isGuest: true } as const
        const rights = settingsRights(calendar, viewer)
        expect(rights).toEqual({ ...NOTHING, canLeave: true, hasOwnColor: true })
    })

    test.each([
        'shared',
        'full',
    ] as const)('a guest with the grant %s has no control of an own calendar from before', access => {
        const viewer = { userId: 'ann', access, isGuest: true }
        expect(settingsRights(calendar, viewer)).toEqual(NOTHING)
    })

    // A large delete takes a time, and a member need not wait for its end
    test('a member can leave a calendar that is being deleted', () => {
        const gone = { ...calendar, is_deleting: true }
        const rights = settingsRights(gone, { userId: 'bo', access: 'full', role: 'manager' })
        expect(rights).toEqual({ ...NOTHING, canLeave: true })
    })
})
