import { describe, expect, test } from 'vitest'
import { addMemberSchema } from './add-member-schema'

const schema = addMemberSchema(new Set(['gus']))
const values = (user: string, role: 'manager' | 'editor') => ({ query: '', user, role })

describe('the form that adds a member', () => {
    test('refuses the role Manager for a guest', () => {
        const result = schema.safeParse(values('gus', 'manager'))
        expect(result.error?.issues).toMatchObject([
            { path: ['role'], message: 'A guest cannot be a Manager.' },
        ])
    })

    test('takes each other choice', () => {
        expect(schema.safeParse(values('gus', 'editor')).success).toBe(true)
        expect(schema.safeParse(values('ann', 'manager')).success).toBe(true)
    })
})
