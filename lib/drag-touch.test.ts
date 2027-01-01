import { describe, expect, it } from 'vitest'
import { edgeHeight, isStillPress, pressOpens } from './drag-touch'

describe('isStillPress', () => {
    const from = { x: 100, y: 200 }

    it('is true for a finger that rests or moves a little', () => {
        expect(isStillPress(from, from)).toBe(true)
        expect(isStillPress(from, { x: 110, y: 190 })).toBe(true)
    })

    it('is false for a swipe, in each direction', () => {
        expect(isStillPress(from, { x: 111, y: 200 })).toBe(false)
        expect(isStillPress(from, { x: 20, y: 200 })).toBe(false)
        expect(isStillPress(from, { x: 100, y: 211 })).toBe(false)
        expect(isStillPress(from, { x: 100, y: 189 })).toBe(false)
    })

    // A key and a screen reader press at no place
    it('is true with no place of the press-in or of the press', () => {
        expect(isStillPress(undefined, from)).toBe(true)
        expect(isStillPress(from, undefined)).toBe(true)
        expect(isStillPress(undefined, undefined)).toBe(true)
    })
})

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
