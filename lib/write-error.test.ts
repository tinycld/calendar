import { FerrobaseError } from '@ferrobase/client'
import { UserError } from '@tinycld/core/client/lib/user-error'
import { describe, expect, test } from 'vitest'
import { writeError } from './write-error'

const failed = (code: string) => new FerrobaseError(code, 'text of the server')

const textOf = (code: string) => {
    const error = writeError(failed(code), 'delete the event')
    expect(error).toBeInstanceOf(UserError)
    return (error as UserError).message
}

describe('writeError', () => {
    test('a refusal of a rule says what cannot be done', () => {
        expect(textOf('rule_denied')).toBe(
            'You cannot delete the event. Your rights may have changed. Nothing changed.'
        )
    })

    test('a row that is gone', () => {
        expect(textOf('not_found')).toBe(
            'You cannot delete the event: it is not there any more. Nothing changed.'
        )
    })

    test('a write that does not end in time', () => {
        expect(textOf('hook_timeout')).toBe(
            'The server could not finish this in time. Try again. Nothing changed.'
        )
    })

    test.each([
        [
            'generation_changed',
            'The app changed on the server, so it could not delete the event. Nothing changed. Load the page again.',
        ],
        [
            'user_disabled',
            'This account is disabled, so you cannot delete the event. Nothing changed. Ask an administrator.',
        ],
        [
            'conflict',
            'Another change came first, so the server could not delete the event. Nothing changed. Look at what is there now, then try again.',
        ],
    ])('%s says what to do', (code, text) => {
        expect(textOf(code)).toBe(text)
    })

    test.each([
        'server_error',
        'storage',
        'server_busy',
        'invalid_row',
        'new_code',
    ])('%s never shows the text of the server', code => {
        expect(textOf(code)).toBe(
            'The server could not delete the event. Nothing changed. Try again.'
        )
    })

    // Our server wrote the text of `rejected` for the user, and core has words for the others
    test.each([
        'rejected',
        'offline',
        'unknown_outcome',
        'write_too_large',
        'signed_out',
    ])('%s stays as it is', code => {
        const error = failed(code)
        expect(writeError(error, 'delete the event')).toBe(error)
    })

    test('an error that is not of the server stays as it is', () => {
        const error = new UserError('Choose a person')
        expect(writeError(error, 'delete the event')).toBe(error)
    })
})
