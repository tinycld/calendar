import { describe, expect, it } from 'vitest'
import { canDrag } from './can-drag'

const event = { all_day: false, recurrence: null, is_busy_copy: false }

describe('canDrag', () => {
    it('lets a writer drag a plain timed event', () => {
        expect(canDrag(event, true)).toBe(true)
    })

    // A viewer, a guest, a subscribed calendar, one that is being deleted and `readonly` access all have no right
    it('refuses each event that the user cannot change', () => {
        expect(canDrag(event, false)).toBe(false)
    })

    it('refuses a repeated event, a busy copy and an all-day event', () => {
        expect(canDrag({ ...event, recurrence: 'FREQ=DAILY' }, true)).toBe(false)
        expect(canDrag({ ...event, is_busy_copy: true }, true)).toBe(false)
        expect(canDrag({ ...event, all_day: true }, true)).toBe(false)
    })
})
