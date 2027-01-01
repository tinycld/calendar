import { z } from '@tinycld/core/client/ui/form'
import { buildRule, parseRule, type Rule, type RuleParts, WEEKDAYS } from '../shared/rrule'
import { type RuleStart, startWall, untilWall, weekdayOf, weekdayPosition } from './recurrence-text'

export const DAY_CODES: string[] = [...WEEKDAYS]

const baseSchema = z.object({
    freq: z.enum(['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY']),
    interval: z.number().int().min(1, 'Repeat at least every 1').max(99, 'Repeat at most every 99'),
    byDay: z.array(z.string()),
    monthlyMode: z.enum(['dayOfMonth', 'dayOfWeek']),
})

// Every variant carries both end fields because the form keeps them all
// (switching "Ends" back and forth does not lose what was typed); only the
// picked end type's field is validated.
const endFields = { untilDate: z.string(), count: z.number() }

export const customRecurrenceSchema = z
    .discriminatedUnion('endType', [
        baseSchema.extend({ ...endFields, endType: z.literal('never') }),
        baseSchema.extend({
            ...endFields,
            endType: z.literal('on'),
            untilDate: z.iso.date('Use YYYY-MM-DD format'),
        }),
        baseSchema.extend({
            ...endFields,
            endType: z.literal('after'),
            count: z
                .number()
                .int()
                .min(1, 'End after at least 1 occurrence')
                .max(999, 'End after at most 999 occurrences'),
        }),
    ])
    .superRefine((values, ctx) => {
        if (values.freq === 'WEEKLY' && values.byDay.length === 0) {
            ctx.addIssue({ code: 'custom', path: ['byDay'], message: 'Pick at least one day' })
        }
    })

export type CustomRecurrence = z.output<typeof customRecurrenceSchema>

export interface CustomRecurrenceFormValues {
    freq: CustomRecurrence['freq']
    interval: number
    byDay: string[]
    endType: CustomRecurrence['endType']
    untilDate: string
    count: number
    monthlyMode: CustomRecurrence['monthlyMode']
}

const pad = (n: number) => String(n).padStart(2, '0')

function endValues(rule: Rule, start: RuleStart): Partial<CustomRecurrenceFormValues> {
    if (rule.count) return { endType: 'after', count: rule.count }
    const until = untilWall(rule, start)
    if (until === null) return {}
    const untilDate = `${until.year}-${pad(until.month)}-${pad(until.day)}`
    return { endType: 'on', untilDate }
}

function dayValues(rule: Rule): Partial<CustomRecurrenceFormValues> {
    if (rule.byDay.length === 0) return {}
    if (rule.freq === 'MONTHLY') return { monthlyMode: 'dayOfWeek' }
    return { byDay: rule.byDay.map(wanted => DAY_CODES[wanted.day] ?? 'SU') }
}

export function customRecurrenceDefaults(
    start: RuleStart,
    initialValue?: string
): CustomRecurrenceFormValues {
    const defaults: CustomRecurrenceFormValues = {
        freq: 'WEEKLY',
        interval: 1,
        byDay: [DAY_CODES[weekdayOf(startWall(start))] ?? 'SU'],
        endType: 'never',
        untilDate: '',
        count: 13,
        monthlyMode: 'dayOfMonth',
    }

    const rule = initialValue ? parseRule(initialValue) : null
    if (rule === null) return defaults
    return {
        ...defaults,
        freq: rule.freq,
        interval: rule.interval,
        ...dayValues(rule),
        ...endValues(rule, start),
    }
}

// RFC 5545: the `UNTIL` of an all-day event is a date, and of a timed event an instant. The picked day is a whole day in
// the zone of the event
function untilText(day: string, { allDay, zone, clock }: RuleStart) {
    const digits = day.replaceAll('-', '')
    if (allDay) return digits
    const [year = 0, month = 0, date = 0] = day.split('-').map(Number)
    const end = { year, month, day: date, hour: 23, minute: 59, second: 59 }
    const instant = new Date(clock.toInstant(end, zone)).toISOString()
    return `${instant.slice(0, 19).replaceAll('-', '').replaceAll(':', '')}Z`
}

function endParts(values: CustomRecurrence, start: RuleStart): Pick<RuleParts, 'count' | 'until'> {
    switch (values.endType) {
        case 'after':
            return { count: values.count }
        case 'on':
            return { until: untilText(values.untilDate, start) }
        case 'never':
            return {}
    }
}

function dayParts(
    values: CustomRecurrence,
    start: RuleStart
): Pick<RuleParts, 'byDay' | 'byMonthDay'> {
    const { freq, byDay, monthlyMode } = values
    if (freq === 'WEEKLY') return { byDay }
    // The picker shows the days only for a week, so one day is the day of the start that the form holds, and no choice.
    // More days come from a loaded rule, such as each weekday
    if (freq === 'DAILY' && byDay.length > 1 && byDay.length < 7) return { byDay }
    if (freq !== 'MONTHLY') return {}
    const wall = startWall(start)
    if (monthlyMode === 'dayOfMonth') return { byMonthDay: [wall.day] }
    const { position, day } = weekdayPosition(wall)
    return { byDay: [`${position}${day}`] }
}

export function buildCustomRRule(values: CustomRecurrence, start: RuleStart): string {
    return buildRule({
        freq: values.freq,
        interval: values.interval,
        ...dayParts(values, start),
        ...endParts(values, start),
    })
}
