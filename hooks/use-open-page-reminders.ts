// The web gets no push (G8), so a page that is open plans the reminders of the next day itself. A phone gets the push of
// the server: see `use-open-page-reminders.native.ts`
import { usePackage } from '@ferrobase/client/react'
import { and, eq, gt, gte, isNull, lte, or } from '@tanstack/db'
import { materialize, useLiveQuery } from '@tanstack/react-db'
import { cancelNotification, scheduleNotification } from '@tinycld/core/client/lib/notify/local'
import { useEffect, useState } from 'react'
import { intlClock } from '../lib/intl-clock'
import schema from '../schema'
import { remindersBetween } from '../shared/next-reminder'
import { useNotificationPermissionStore } from '../stores/notification-permission-store'

const HOUR = 3_600_000
const DAY = 24 * HOUR
// An event whose reminder is further before its start than this is not planned here
const MOST_LEAD = 31 * DAY
const CHECK_MS = 5 * 60_000

const thisHour = () => Math.floor(Date.now() / HOUR) * HOUR

// The identifiers that this tab planned, so that the reminder of an event that changed or went away is cancelled
let planned = new Set<string>()

/** The hour of now, so that the events of the next day are read again as time goes on. */
function useHour() {
    const [hour, setHour] = useState(thisHour)
    useEffect(() => {
        const timer = setInterval(() => setHour(thisHour()), CHECK_MS)
        return () => clearInterval(timer)
    }, [])
    return hour
}

export function useOpenPageReminders() {
    const calendar = usePackage('calendar')
    const events = calendar.collection(schema.events)
    const calendars = calendar.collection(schema.calendars)
    const hour = useHour()
    // The rules give the people of an event its row, and a viewer of a private event only the busy copy
    const { data } = useLiveQuery({
        queryKey: ['open-page-reminders', hour],
        query: q =>
            q
                .from({ event: events })
                .where(({ event }) =>
                    and(
                        eq(event.is_busy_copy, false),
                        gt(event.reminder_minutes, 0),
                        lte(event.start, hour + DAY + MOST_LEAD),
                        or(isNull(event.recurrence_end), gte(event.recurrence_end, hour))
                    )
                )
                .select(({ event }) => ({
                    id: event.id,
                    title: event.title,
                    start: event.start,
                    ends: event.ends,
                    all_day: event.all_day,
                    recurrence: event.recurrence,
                    timezone: event.timezone,
                    reminder_minutes: event.reminder_minutes,
                    // A guest who is no member does not read the calendar
                    home: materialize(
                        q
                            .from({ calendar: calendars })
                            .where(({ calendar }) => eq(calendar.id, event.calendar))
                            .findOne()
                    ),
                })),
    })

    // With no permission a plan does nothing, so the plan runs again when the user gives it
    const permission = useNotificationPermissionStore(s => s.permission)
    useEffect(() => {
        if (data === undefined || permission !== 'granted') return
        const rows = data
            .filter(({ home }) => !home?.is_deleting)
            .map(({ home, ...row }) => ({ ...row, calendarZone: home?.timezone ?? null }))
        // It also runs again each hour: `hour` is in the key of the query
        const now = Date.now()
        const reminders = remindersBetween(rows, now, now + DAY, intlClock)
        const wanted = new Set(reminders.map(({ identifier }) => identifier))
        for (const identifier of planned) {
            if (!wanted.has(identifier)) void cancelNotification(identifier)
        }
        planned = wanted
        // They stay planned after the page goes: the user can be on another page of the app
        for (const reminder of reminders) void scheduleNotification(reminder)
    }, [data, permission])
}
