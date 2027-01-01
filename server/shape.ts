import type { FieldShape, SchemaShape } from '@tinycld/core/server/automation/registry'

const text: FieldShape = { type: 'text' }
const date: FieldShape = { type: 'date' }
const boolean: FieldShape = { type: 'boolean' }

/**
 * The fields that the rules use. Server code cannot import the value of `schema.ts`, so a test compares the two.
 *
 * Never `ics` or `ics_mark`: core gives a rule each small field of this list when a record is too large to read.
 */
export const shape: SchemaShape = {
    'calendar/events': {
        fields: {
            calendar: { type: 'relation', target: 'calendar/calendars' },
            created_by: { type: 'relation', target: 'users', hasReadRule: true },
            title: text,
            location: text,
            start: date,
            ends: date,
            all_day: boolean,
            visibility: { type: 'select', options: ['default', 'public', 'private'] },
            is_busy_copy: boolean,
        },
    },
    'calendar/calendars': { fields: { name: text } },
    users: { fields: { name: text } },
}
