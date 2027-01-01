interface Timer {
    watchers: Set<() => void>
    timeout: ReturnType<typeof setTimeout>
    isLate: boolean
}

/**
 * One timer for each key that has a watcher. It starts with the first watcher and goes with the last one, so the next
 * load of the same key has the whole time again.
 */
export function createLateTimers(limit: number) {
    const timers = new Map<string, Timer>()

    const start = (key: string) => {
        const timer: Timer = {
            watchers: new Set(),
            isLate: false,
            timeout: setTimeout(() => {
                timer.isLate = true
                for (const tell of timer.watchers) tell()
            }, limit),
        }
        timers.set(key, timer)
        return timer
    }

    return {
        /** `tell` runs when the key becomes late. The result ends the watch. */
        watch(key: string, tell: () => void) {
            const timer = timers.get(key) ?? start(key)
            timer.watchers.add(tell)
            return () => {
                timer.watchers.delete(tell)
                if (timer.watchers.size > 0) return
                clearTimeout(timer.timeout)
                timers.delete(key)
            }
        },
        isLate: (key: string) => timers.get(key)?.isLate === true,
    }
}
