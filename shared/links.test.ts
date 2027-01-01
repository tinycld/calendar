import { expect, test } from 'vitest'
import { labelOf } from './links'

test('the name of an event in a rule is its title, and not that of a private event', () => {
    expect(labelOf(' Plan ', 'default')).toBe('Plan')
    expect(labelOf('', 'public')).toBe('Untitled event')
    expect(labelOf('Doctor', 'private')).toBe('Private event')
})
