import { zoneFor } from '../shared/zone-clock'
import { intlClock } from './intl-clock'
import type { RuleStart } from './recurrence-text'

/** What the words and the choices of a repeat rule come from. */
export function ruleStartOf(
    start: number,
    allDay: boolean,
    ...zones: (string | null | undefined)[]
): RuleStart {
    const zone = allDay ? 'UTC' : zoneFor(intlClock, ...zones)
    return { start, allDay, zone, clock: intlClock }
}
