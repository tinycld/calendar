import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createLateTimers } from './late-timers'

beforeEach(() => {
    vi.useFakeTimers()
})

afterEach(() => {
    vi.useRealTimers()
})

describe('late timers', () => {
    test('a load that waits past the limit is late, and tells its watcher', () => {
        const timers = createLateTimers(100)
        const told = vi.fn()
        timers.watch('a', told)
        vi.advanceTimersByTime(99)
        expect(timers.isLate('a')).toBe(false)
        vi.advanceTimersByTime(1)
        expect(timers.isLate('a')).toBe(true)
        expect(told).toHaveBeenCalledTimes(1)
    })

    test('a second load of a key has the whole limit again after a good one', () => {
        const timers = createLateTimers(100)
        const stop = timers.watch('a', () => {})
        vi.advanceTimersByTime(10)
        stop()
        vi.advanceTimersByTime(200)
        timers.watch('a', () => {})
        expect(timers.isLate('a')).toBe(false)
        vi.advanceTimersByTime(99)
        expect(timers.isLate('a')).toBe(false)
        vi.advanceTimersByTime(1)
        expect(timers.isLate('a')).toBe(true)
    })

    test('two watchers of one key share the time, and one that stops does not end it', () => {
        const timers = createLateTimers(100)
        const stop = timers.watch('a', () => {})
        vi.advanceTimersByTime(60)
        const told = vi.fn()
        timers.watch('a', told)
        stop()
        vi.advanceTimersByTime(40)
        expect(timers.isLate('a')).toBe(true)
        expect(told).toHaveBeenCalledTimes(1)
    })
})
