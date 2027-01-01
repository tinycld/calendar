import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { PageEvent, PlannedReminder } from '../shared/next-reminder'
import { intlClock } from './intl-clock'
import { createReminderPlan } from './reminder-plan'

const MINUTE = 60_000
const LEAD = 10
const at = (time: string) => Date.parse(`2027-03-01T${time}:00Z`)

const eventDue = (id: string, due: number): PageEvent => ({
    id,
    title: id,
    start: due + LEAD * MINUTE,
    ends: due + 70 * MINUTE,
    all_day: false,
    recurrence: null,
    timezone: 'UTC',
    calendarZone: null,
    reminder_minutes: LEAD,
})

/** Timers as those of core: a second plan takes the place of the first, and a time in the past shows at once. */
function fakeTimers() {
    const shown: string[] = []
    const waiting = new Map<string, ReturnType<typeof setTimeout>>()
    const cancel = (identifier: string) => {
        clearTimeout(waiting.get(identifier))
        waiting.delete(identifier)
    }
    const schedule = ({ identifier, title, triggerAt }: PlannedReminder) => {
        cancel(identifier)
        const ms = triggerAt.getTime() - Date.now()
        if (ms <= 0) shown.push(title)
        else {
            waiting.set(
                identifier,
                setTimeout(() => shown.push(title), ms)
            )
        }
    }
    return { shown, schedule, cancel }
}

function start() {
    const timers = fakeTimers()
    const plan = createReminderPlan(timers)
    return { shown: timers.shown, plan: (...events: PageEvent[]) => plan(events, intlClock) }
}

/** The computer sleeps: the clock goes on, and no timer fires. */
const sleepUntil = (time: number) => vi.setSystemTime(time)

describe('the reminders of an open page', () => {
    beforeEach(() => {
        vi.useFakeTimers()
        vi.setSystemTime(at('09:55'))
    })
    afterEach(() => vi.useRealTimers())

    test('a due reminder whose timer did not fire is shown one time by the plan of the next hour', () => {
        const { plan, shown } = start()
        const event = eventDue('Review', at('09:59'))
        plan(event)
        sleepUntil(at('10:02'))
        plan(event)
        expect(shown).toEqual(['Review'])
        plan(event)
        vi.advanceTimersByTime(30 * MINUTE)
        expect(shown).toEqual(['Review'])
    })

    test('a reminder that fired does not show again', () => {
        const { plan, shown } = start()
        const event = eventDue('Review', at('09:59'))
        plan(event)
        vi.advanceTimersByTime(5 * MINUTE)
        plan(event)
        plan(event, eventDue('Later', at('10:30')))
        expect(shown).toEqual(['Review'])
    })

    test('a moved and a deleted event are cancelled, also when they are due', () => {
        const { plan, shown } = start()
        plan(eventDue('Moves', at('09:59')), eventDue('Goes', at('09:59')))
        sleepUntil(at('10:02'))
        plan(eventDue('Moves', at('10:20')))
        vi.advanceTimersByTime(10 * MINUTE)
        expect(shown).toEqual([])
        vi.advanceTimersByTime(30 * MINUTE)
        expect(shown).toEqual(['Moves'])
    })

    test('a reminder that was due before the first plan does not show', () => {
        const { plan, shown } = start()
        plan(eventDue('Old', at('09:50')))
        vi.advanceTimersByTime(30 * MINUTE)
        expect(shown).toEqual([])
    })
})
