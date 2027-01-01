import { z } from '@tinycld/core/client/ui/form'
import { buildRule, parseRule, type Rule, type RuleParts, WEEKDAYS } from '../shared/rrule'
import {
    contextualPresets,
    describeRule,
    type RuleStart,
    startWall,
    untilWall,
    weekdayOf,
    weekdayPosition,
} from './recurrence-text'

export const DAY_CODES: string[] = [...WEEKDAYS]

const MAX_INTERVAL = 99
const MAX_COUNT = 999

const baseSchema = z.object({
    freq: z.enum(['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY']),
    interval: z
        .number()
        .int()
        .min(1, 'Repeat at least every 1')
        .max(MAX_INTERVAL, `Repeat at most every ${MAX_INTERVAL}`),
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
                .max(MAX_COUNT, `End after at most ${MAX_COUNT} occurrences`),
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
    if (rule.count) return { endType: 'after', count: Math.min(rule.count, MAX_COUNT) }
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
        // A larger number of a phone would make the form invalid before the user touches it
        interval: Math.min(rule.interval, MAX_INTERVAL),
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

function ruleOfValues(values: CustomRecurrence, start: RuleStart): string {
    return buildRule({
        freq: values.freq,
        interval: values.interval,
        ...dayParts(values, start),
        ...endParts(values, start),
    })
}

/**
 * The rule that the dialog saves. With no change of the user it is `initialValue` itself: the dialog cannot show each
 * part of a rule of a phone, and must not drop one.
 */
export function buildCustomRRule(
    values: CustomRecurrence,
    start: RuleStart,
    initialValue?: string
): string {
    const built = ruleOfValues(values, start)
    if (!initialValue) return built
    const loaded = ruleOfValues(customRecurrenceDefaults(start, initialValue), start)
    return built === loaded ? initialValue : built
}

// A rule with the parts that the start implies written out, and with no part that has no effect
function fullRule(rule: Rule, start: RuleStart): string {
    const wall = startWall(start)
    const isNoDay = rule.byDay.length === 0 && rule.byMonthDay.length === 0
    const startDay = [{ day: weekdayOf(wall), position: null }]
    const byDay = isNoDay && rule.freq === 'WEEKLY' ? startDay : rule.byDay
    const byMonthDay = isNoDay && rule.freq === 'MONTHLY' ? [wall.day] : rule.byMonthDay
    const isWeekStartUsed =
        rule.bySetPos.length > 0 || (rule.freq === 'WEEKLY' && rule.interval > 1)
    return JSON.stringify({
        ...rule,
        byDay: [...byDay].sort((a, b) => a.day - b.day),
        byMonthDay,
        weekStart: isWeekStartUsed ? rule.weekStart : 1,
    })
}

/** True when the dialog shows all of the rule: what it saves has the same days as the rule. */
export function isShownInFull(recurrence: string, start: RuleStart): boolean {
    if (!recurrence) return true
    const rule = parseRule(recurrence)
    const values = customRecurrenceSchema.safeParse(customRecurrenceDefaults(start, recurrence))
    if (rule === null || !values.success) return false
    const saved = parseRule(ruleOfValues(values.data, start))
    return saved !== null && fullRule(saved, start) === fullRule(rule, start)
}

/** The choices of the picker for an event that has `current`. A rule that the dialog cannot show has its own choice. */
export function presetsWithRule(
    start: RuleStart,
    current: string
): { label: string; value: string }[] {
    const presets = contextualPresets(start)
    if (presets.some(preset => preset.value === current)) return presets
    const words = describeRule(current, start)
    if (isShownInFull(current, start)) return [...presets, { label: words, value: current }]
    // 'Custom repeat' is the text of a rule that has no words
    const label = words && words !== 'Custom repeat' ? `Custom: ${words}` : 'Custom'
    return [...presets, { label, value: current }]
}
