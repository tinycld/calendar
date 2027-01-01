import { describe, expect, it } from 'vitest'
import { canWrite } from './can-write'

const calendar = { is_subscribed: false, is_deleting: false, group: 'other', role: 'editor' }

describe('canWrite', () => {
    it('lets the owner, a manager and an editor write', () => {
        expect(canWrite({ ...calendar, group: 'mine', role: undefined }, 'full')).toBe(true)
        expect(canWrite({ ...calendar, role: 'manager' }, 'full')).toBe(true)
        expect(canWrite(calendar, 'full')).toBe(true)
    })

    it('refuses a viewer, no calendar and `readonly` access to the package', () => {
        expect(canWrite({ ...calendar, role: 'viewer' }, 'full')).toBe(false)
        expect(canWrite(undefined, 'full')).toBe(false)
        expect(canWrite(calendar, 'readonly')).toBe(false)
    })

    it('refuses a subscribed calendar and one that is being deleted, also of the owner', () => {
        const mine = { ...calendar, group: 'mine' }
        expect(canWrite({ ...mine, is_subscribed: true }, 'full')).toBe(false)
        expect(canWrite({ ...mine, is_deleting: true }, 'full')).toBe(false)
    })
})
