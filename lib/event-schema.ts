import { z } from '@tinycld/core/client/ui/form'
import { BUSY_STATUS } from '../shared/busy-status'
import { timedRange } from './timed-range'

const DATE_FIELDS = ['startDate', 'startTime', 'endDate', 'endTime']

/** `2027-01-04` for a day that exists. The text alone lets 30 February through, and `Date` makes March of it. */
function isDay(value: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
    const day = new Date(`${value}T00:00:00Z`)
    return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(value)
}

const isTime = (value: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value)

const day = z.string().refine(isDay, 'Use YYYY-MM-DD format')

// The id is made when the guest goes on the list, so a second try of a save knows the row that the first one stored
const guestDraft = z.object({
    id: z.string(),
    email: z.string(),
    name: z.string(),
    user: z.string().nullable(),
})

const END_FIRST = 'End must be after start'

export const eventSchema = z
    .object({
        title: z.string().trim().min(1, 'Title is required'),
        description: z.string(),
        location: z.string().trim(),
        startDate: day,
        // The times of an all-day event are not shown, so they are checked below
        startTime: z.string(),
        endDate: day,
        endTime: z.string(),
        all_day: z.boolean(),
        recurrence: z.string(),
        calendar: z.string().min(1, 'Choose a calendar'),
        busy_status: z.enum(BUSY_STATUS),
        visibility: z.enum(['default', 'public', 'private']),
        reminder_minutes: z.number().int('Use whole minutes').min(0, 'Use 0 or more'),
        // The changes of the guest list. The stored rows and their answers are not values of the form
        added: z.array(guestDraft),
        removed: z.array(z.string()),
        // Not shown: see `timed-range.ts`
        storedStart: z.number().nullable(),
        storedEnds: z.number().nullable(),
    })
    .superRefine(
        (values, ctx) => {
            const refuse = (path: string, message: string) =>
                ctx.addIssue({ code: 'custom', path: [path], message })
            if (values.all_day) {
                if (values.endDate < values.startDate) refuse('endDate', END_FIRST)
                return
            }
            for (const name of ['startTime', 'endTime'] as const) {
                if (!isTime(values[name])) refuse(name, 'Use HH:MM format')
            }
            if (!isTime(values.startTime) || !isTime(values.endTime)) return
            const { start, ends } = timedRange(values)
            // An event of no length is a reminder of another app
            if (ends < start) refuse('endTime', END_FIRST)
        },
        // Also with an empty title: each message of the form shows at one time
        { when: ({ issues }) => !issues.some(i => DATE_FIELDS.includes(String(i.path?.[0]))) }
    )

export type EventFormValues = z.infer<typeof eventSchema>
export type GuestDraft = EventFormValues['added'][number]
