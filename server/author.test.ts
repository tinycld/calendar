// The write that these tests stand for: `db.as(user).update` or `.create` of server code. The field rule of `created_by`
// permits it, and no path of a test server makes it
import { describe, expect, test } from 'vitest'
import { keepAuthor } from './author.ts'

const caller = { id: 'caller' }

describe('the author of an event', () => {
    test('a change with the rules of a user keeps the old author', () => {
        for (const old of [{ created_by: 'first' }, { created_by: null }]) {
            const record = { created_by: 'other' }
            keepAuthor({ record, old, authority: 'user', user: caller })
            expect(record).toEqual(old)
        }
    })

    test('a new event has the caller as its author, and none with no caller', () => {
        for (const [user, author] of [
            [caller, caller.id],
            [null, null],
        ] as const) {
            const record = { created_by: 'other' }
            keepAuthor({ record, old: null, authority: 'user', user })
            expect(record.created_by).toBe(author)
        }
    })

    test('server code with full authority writes the value', () => {
        const record = { created_by: 'other' }
        keepAuthor({ record, old: { created_by: 'first' }, authority: 'full', user: null })
        expect(record.created_by).toBe('other')
    })
})
