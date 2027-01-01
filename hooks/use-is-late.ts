import { useQuery } from '@tanstack/react-query'

// With no answer from the server there is no error for a long time. The limit of the pages of core
const LATE_MS = 5_000

/**
 * True when the load that `key` names waits longer than the limit. One time for each key, also for more than one caller.
 */
export function useIsLate(key: string, isWaiting: boolean): boolean {
    const { data } = useQuery({
        queryKey: ['calendar-late', key],
        queryFn: () => new Promise<boolean>(resolve => setTimeout(() => resolve(true), LATE_MS)),
        enabled: isWaiting,
        staleTime: Number.POSITIVE_INFINITY,
        gcTime: 0,
        // Also with no network: that is a load with no answer
        networkMode: 'always',
    })
    return data === true
}
