import { describe, expect, test } from 'vitest'
import { allOf } from './parts'

describe('allOf', () => {
    test('gives the rows of a read that is below its limit', () => {
        expect(allOf([1, 2], 3)).toEqual([1, 2])
    })

    test('throws for a read that reached its limit, because rows can be missing', () => {
        expect(() => allOf([1, 2, 3], 3)).toThrow('limit of 3')
    })
})
