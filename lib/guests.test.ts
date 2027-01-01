import { describe, expect, it } from 'vitest'
import { addGuestSchema, answerLabel, suggestionsOf } from './guests'

const persons = [
    { id: 'u1', name: 'Ada Lovelace', email: 'Ada@Example.com', isGuest: false },
    { id: 'u2', name: 'Guest Gus', email: 'gus@example.com', isGuest: true },
    { id: 'u3', name: 'No Address', email: null, isGuest: false },
]
const contacts = [
    { id: 'c1', name: 'Ada at home', email: 'ada@example.com' },
    { id: 'c2', name: 'Grace Hopper', email: 'grace@example.com' },
]

describe('suggestionsOf', () => {
    it('offers nothing for an empty text', () => {
        expect(suggestionsOf('  ', persons, contacts, [])).toEqual([])
    })

    it('offers persons before contacts, and one address one time', () => {
        expect(suggestionsOf('example.com', persons, contacts, [])).toEqual([
            { key: 'user:u1', name: 'Ada Lovelace', email: 'ada@example.com', user: 'u1' },
            {
                key: 'contact:c2',
                name: 'Grace Hopper',
                email: 'grace@example.com',
                user: null,
            },
        ])
    })

    it('finds by name, and leaves out an address that is on the list', () => {
        expect(suggestionsOf('love', persons, [], [])).toHaveLength(1)
        expect(suggestionsOf('love', persons, [], ['ada@example.com'])).toEqual([])
    })
})

describe('addGuestSchema', () => {
    const schema = addGuestSchema(['ada@example.com'])

    it('takes a new address in the form of a guest row', () => {
        expect(schema.parse({ email: ' New@Example.com ' })).toEqual({ email: 'new@example.com' })
    })

    it('refuses a text that is no address, and one on the list', () => {
        expect(schema.safeParse({ email: 'not-an-email' }).success).toBe(false)
        const result = schema.safeParse({ email: 'ADA@example.com' })
        expect(result.error?.issues[0]?.message).toBe('Already on the guest list')
    })
})

describe('answerLabel', () => {
    it('names each answer', () => {
        expect(answerLabel('pending')).toBe('Awaiting')
        expect(answerLabel('accepted')).toBe('Yes')
        expect(answerLabel('declined')).toBe('No')
        expect(answerLabel('tentative')).toBe('Maybe')
    })
})
