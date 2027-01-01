import { describe, expect, it } from 'vitest'
import { canChangeColor, canWrite } from './can-write'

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

    // `shared` is a guest with no level, who has only what another person shared
    it('lets a guest with no level write by the role of a membership, or in an own calendar', () => {
        expect(canWrite(calendar, 'shared')).toBe(true)
        expect(canWrite({ ...calendar, role: 'manager' }, 'shared')).toBe(true)
        expect(canWrite({ ...calendar, role: 'viewer' }, 'shared')).toBe(false)
        // From the time as a member: the guest is an editor of it
        expect(canWrite({ ...calendar, group: 'mine', role: undefined }, 'shared')).toBe(true)
        expect(canWrite({ ...calendar, is_subscribed: true }, 'shared')).toBe(false)
    })

    it('lets a guest choose the color of a membership only', () => {
        const member = { membershipId: 'm1' }
        const owner = { membershipId: undefined }
        expect(canChangeColor(member, { grant: 'shared', isGuest: true })).toBe(true)
        expect(canChangeColor(member, { grant: 'full', isGuest: true })).toBe(true)
        expect(canChangeColor(owner, { grant: 'shared', isGuest: true })).toBe(false)
        expect(canChangeColor(owner, { grant: 'full', isGuest: true })).toBe(false)
        expect(canChangeColor(owner, { grant: 'full', isGuest: false })).toBe(true)
        expect(canChangeColor(member, { grant: 'readonly', isGuest: false })).toBe(false)
    })

    it('refuses a subscribed calendar and one that is being deleted, also of the owner', () => {
        const mine = { ...calendar, group: 'mine' }
        expect(canWrite({ ...mine, is_subscribed: true }, 'full')).toBe(false)
        expect(canWrite({ ...mine, is_deleting: true }, 'full')).toBe(false)
    })
})
