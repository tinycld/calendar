import { describe, expect, test } from 'vitest'
import { MOST_GUESTS_IN_A_WRITE } from '../shared/write-limits'
import { type EventWrite, guestsOfChange, timeoutError, writeTimeoutError } from './write-timeout'

const timeout = Object.assign(new Error('the server could not do this write in time'), {
    code: 'hook_timeout',
})
const refusal = Object.assign(new Error('no'), { code: 'rejected' })

const COUNTED: EventWrite[] = ['create', 'change', 'delete']

const textOf = (write: EventWrite, guests: number | null) =>
    (writeTimeoutError(timeout, write, guests) as Error).message

describe('the text of a write of an event that did not end in time', () => {
    test('names the count of the write, what to do, and that nothing changed', () => {
        expect(textOf('create', 1234)).toContain('This save adds 1,234 guests.')
        expect(textOf('change', 1234)).toContain('This save changes 1,234 guests.')
        expect(textOf('delete', 1234)).toContain('This event has 1,234 guests.')
        for (const write of COUNTED) {
            expect(textOf(write, 1234)).toContain(`${MOST_GUESTS_IN_A_WRITE}`)
            expect(textOf(write, 1234)).toMatch(/Nothing changed\.$/)
        }
    })

    // A drag does not know the guests
    test('says what the drag did', () => {
        expect(textOf('move', null)).toContain('could not move the event')
        expect(textOf('resize', null)).toContain('could not change the length of the event')
        expect(textOf('resize', null)).not.toContain('move the event')
        for (const write of ['move', 'resize'] as const) {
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
        for (const error of [refusal, new Error('no'), null, 'hook_timeout']) {
            expect(writeTimeoutError(error, 'change', 300)).toBe(error)
            expect(timeoutError(error)).toBe(error)
        }
    })

    test('has a text for a write that is not of an event', () => {
        expect((timeoutError(timeout) as Error).message).toBe(
            'The server could not finish this in time. Try again. Nothing changed.'
        )
    })
})

describe('the guest rows that a save goes over', () => {
    test('are the added and the removed ones', () => {
        const save = { stored: 500, added: 2, removed: 1, touchesAll: false }
        expect(guestsOfChange(save)).toBe(3)
        expect(guestsOfChange({ ...save, stored: 0, added: 200, removed: 0 })).toBe(200)
    })

    // A change of the visibility or of the calendar goes over each guest row
    test('are all of them for a change that marks each one', () => {
        expect(guestsOfChange({ stored: 500, added: 2, removed: 1, touchesAll: true })).toBe(502)
    })
})
