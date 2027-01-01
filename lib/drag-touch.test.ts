import { describe, expect, it } from 'vitest'
import { edgeHeight, pressOpens } from './drag-touch'

describe('edgeHeight', () => {
    it('is the thin line of a mouse on the web', () => {
        expect(edgeHeight(18, false)).toBe(8)
        expect(edgeHeight(600, false)).toBe(8)
    })

    // The rest of the block must stay for the move and the tap
    it('is wider for a finger, and at most a third of a short block', () => {
        expect(edgeHeight(60, true)).toBe(16)
        expect(edgeHeight(30, true)).toBe(10)
        expect(edgeHeight(18, true)).toBe(6)
    })
})

describe('pressOpens', () => {
    it('opens nothing for the click that ends a drag of a mouse', () => {
        expect(pressOpens(false, true)).toBe(false)
        expect(pressOpens(false, false)).toBe(true)
    })

    // The drag takes each touch there, so a press comes from a screen reader only
    it('always opens in the phone app', () => {
        expect(pressOpens(true, true)).toBe(true)
    })
})
