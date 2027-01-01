import { expect, test } from 'vitest'
import schema from '../schema'
import { shape } from './shape'

const COLLECTIONS = { 'calendar/events': 'events', 'calendar/calendars': 'calendars' } as const

test('the shape of the fields agrees with the schema', () => {
    for (const [address, name] of Object.entries(COLLECTIONS)) {
        const { fields } = schema.compiled.collections[name] ?? {}
        for (const [key, given] of Object.entries(shape[address]?.fields ?? {})) {
            const field = fields?.[key]
            const type = { bool: 'boolean', enum: 'select' }[String(field?.type)] ?? field?.type
            // The compiled schema names a collection of its own package with no package name, and `users` as it is
            const to = field?.type === 'relation' ? field.target : undefined
            const target = to ? { target: to === 'users' ? to : `calendar/${to}` } : {}
            const options = field?.type === 'enum' ? { options: field.values } : {}
            const rule = field?.read === undefined ? {} : { hasReadRule: true }
            expect(given, key).toEqual({ type, ...target, ...options, ...rule })
        }
    }
    expect(Object.keys(shape)).toEqual([...Object.keys(COLLECTIONS), 'users'])
})

// A rule of a person reads as the session kind `server`, which gets these two
test('no rule can have the text of a phone', () => {
    const keys = Object.keys(shape['calendar/events']?.fields ?? {})
    expect(keys).not.toContain('ics')
    expect(keys).not.toContain('ics_mark')
})
