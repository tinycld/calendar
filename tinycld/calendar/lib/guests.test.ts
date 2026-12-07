import { describe, expect, it } from 'vitest'
import type { EventGuest } from '../types'
import { makeAddGuestSchema } from './guest-schema'
import { findGuest, mergeGuests, rsvpLabel } from './guests'

const ada: EventGuest = {
    name: 'Ada',
    email: 'Ada@Example.com',
    rsvp: 'accepted',
    role: 'attendee',
}
const chair: EventGuest = {
    name: 'Grace',
    email: 'grace@example.com',
    rsvp: 'pending',
    role: 'organizer',
}

describe('mergeGuests', () => {
    it('adds a new guest pending, as an attendee, the shape the CLI writes', () => {
        expect(mergeGuests([{ email: ' new@example.com ', name: '' }], [])).toEqual([
            { name: '', email: 'new@example.com', rsvp: 'pending', role: 'attendee' },
        ])
    })

    it('keeps the stored answer and role of a guest already on the list', () => {
        const merged = mergeGuests(
            [
                { email: 'ada@example.com', name: 'Ada' },
                { email: 'grace@example.com', name: 'Grace' },
            ],
            [ada, chair]
        )
        expect(merged).toEqual([ada, chair])
    })

    it('drops a guest the editor removed', () => {
        expect(mergeGuests([{ email: 'grace@example.com', name: '' }], [ada, chair])).toEqual([
            chair,
        ])
    })
})

describe('findGuest', () => {
    it('finds a guest by address in any case, and nobody for an empty address', () => {
        expect(findGuest([ada], 'ada@example.COM')).toBe(ada)
        expect(findGuest([ada], '')).toBeUndefined()
    })
})

describe('rsvpLabel', () => {
    it('names an unanswered invitation', () => {
        expect(rsvpLabel('pending')).toBe('Awaiting')
        expect(rsvpLabel('declined')).toBe('No')
    })
})

describe('makeAddGuestSchema', () => {
    const schema = makeAddGuestSchema(['ada@example.com'])

    it('accepts a new address and trims it', () => {
        expect(schema.parse({ email: ' new@example.com ' })).toEqual({ email: 'new@example.com' })
    })

    it('refuses an address that is not an email', () => {
        expect(schema.safeParse({ email: 'not-an-email' }).success).toBe(false)
    })

    it('refuses a guest already on the list, in any case', () => {
        const result = schema.safeParse({ email: 'ADA@example.com' })
        expect(result.success).toBe(false)
        expect(result.error?.issues[0].message).toBe('Already on the guest list')
    })
})
