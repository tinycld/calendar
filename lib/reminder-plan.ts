import { type PageEvent, type PlannedReminder, remindersBetween } from '../shared/next-reminder'
import type { ZoneClock } from '../shared/zone-clock'

const DAY = 86_400_000

interface Timers {
    schedule: (reminder: PlannedReminder) => void
    cancel: (identifier: string) => void
}

interface Pending {
    at: number
    // Made after the timer of `schedule`, for the same time: when it fires, the reminder is shown
    shown: ReturnType<typeof setTimeout>
}

/** The reminders of the next day that a page holds. */
export function createReminderPlan({ schedule, cancel }: Timers) {
    const pending = new Map<string, Pending>()

    const forget = (identifier: string) => {
        clearTimeout(pending.get(identifier)?.shown)
        pending.delete(identifier)
    }

    return (events: readonly PageEvent[], clock: ZoneClock) => {
        const now = Date.now()
        // A pending one can be due: a computer that slept did not fire its timer. The range starts before it, so that
        // it is still one of the reminders when its event still wants it
        const from = Math.min(now, ...[...pending.values()].map(({ at }) => at - 1))
        const reminders = remindersBetween(events, from, now + DAY, clock).filter(
            ({ identifier, triggerAt }) =>
                triggerAt.getTime() > now || pending.get(identifier)?.at === triggerAt.getTime()
        )
        const wanted = new Set(reminders.map(({ identifier }) => identifier))
        for (const identifier of pending.keys()) {
            if (wanted.has(identifier)) continue
            cancel(identifier)
            forget(identifier)
        }
        for (const reminder of reminders) {
            const { identifier } = reminder
            const at = reminder.triggerAt.getTime()
            // A due one shows at once, and is not pending any more
            schedule(reminder)
            forget(identifier)
            if (at <= now) continue
            const shown = setTimeout(() => pending.delete(identifier), at - now)
            pending.set(identifier, { at, shown })
        }
    }
}
