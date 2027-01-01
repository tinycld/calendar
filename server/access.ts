import { hooks, reject } from 'ferrobase:server'
import { guardPackageWrites } from '@tinycld/core/server/pkgaccess'
import { ofShares } from './shares.ts'

guardPackageWrites(
    { hooks, reject },
    'calendar',
    ['calendar/calendars', 'calendar/members', 'calendar/events', 'calendar/guests'],
    { ofShares }
)

export const unguardedCollections = {
    'calendar/feeds': 'No client writes it: it has no write rule.',
    'calendar/event_reminders': 'No client writes it: it has no write rule.',
}
