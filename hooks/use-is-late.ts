import { useCallback, useSyncExternalStore } from 'react'
import { createLateTimers } from '../lib/late-timers'

// With no answer from the server there is no error for a long time. The limit of the pages of core
const timers = createLateTimers(5_000)

const NOTHING = () => {}

/** True while the load that `key` names waits longer than the limit. One time for each key, also for two callers. */
export function useIsLate(key: string, isWaiting: boolean): boolean {
    // Stable: a new function at each render would start the time again
    const subscribe = useCallback(
        (tell: () => void) => (isWaiting ? timers.watch(key, tell) : NOTHING),
        [key, isWaiting]
    )
    const isLate = () => isWaiting && timers.isLate(key)
    return useSyncExternalStore(subscribe, isLate, isLate)
}
