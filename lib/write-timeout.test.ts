import { describe, expect, test } from 'vitest'
import { MOST_GUESTS_IN_A_WRITE } from '../shared/write-limits'
import { type EventWrite, writeTimeoutError } from './write-timeout'

const timeout = Object.assign(new Error('the server could not do this write in time'), {
    code: 'hook_timeout',
})

const WRITES: EventWrite[] = ['create', 'change', 'delete']

const textOf = (write: EventWrite, guests: number | null) =>
    (writeTimeoutError(timeout, write, guests) as Error).message

describe('the text of a write of an event that did not end in time', () => {
    test('names the guests with their count, what to do, and that nothing changed', () => {
        for (const write of WRITES) {
            expect(textOf(write, 1234)).toContain('This event has 1,234 guests.')
            expect(textOf(write, 1234)).toContain(`${MOST_GUESTS_IN_A_WRITE}`)
            expect(textOf(write, 1234)).toMatch(/Nothing changed\.$/)
        }
        expect(textOf('create', 300)).not.toBe(textOf('delete', 300))
    })

    test('has no count when it is not known', () => {
        for (const write of WRITES) {
            expect(textOf(write, null)).toContain('very many guests')
            expect(textOf(write, null)).toMatch(/Nothing changed\.$/)
        }
    })

    // So many pass with time to spare, so they are not the reason
    test('says nothing of guests for a number that one write takes', () => {
        for (const guests of [0, MOST_GUESTS_IN_A_WRITE]) {
            expect(textOf('change', guests)).not.toContain('guest')
            expect(textOf('change', guests)).toMatch(/Nothing changed\.$/)
        }
    })

    test('keeps each other error', () => {
        const refusal = Object.assign(new Error('no'), { code: 'rejected' })
        for (const error of [refusal, new Error('no'), null, 'hook_timeout']) {
            expect(writeTimeoutError(error, 'change', 300)).toBe(error)
        }
    })
})
