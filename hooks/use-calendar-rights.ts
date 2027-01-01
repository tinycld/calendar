import { usePkgAccessResult, usePkgGrant } from '@tinycld/core/client/lib/use-pkg-access'
import { canWrite } from '../lib/can-write'
import { useCalendars } from './use-calendars'

/** The calendars of the user, and in which of them the user can change events. */
export function useCalendarRights() {
    const calendars = useCalendars()
    const { isReady } = usePkgAccessResult('calendar')
    const grant = usePkgGrant('calendar')
    const writes = (id: string) => canWrite(calendars.byId.get(id), grant)
    // The own calendars first: the first one is the default of a new event
    const writable = calendars.list
        .filter(calendar => canWrite(calendar, grant))
        .sort((a, b) => Number(b.group === 'mine') - Number(a.group === 'mine'))
    return { ...calendars, isReady: calendars.isReady && isReady, writes, writable }
}
