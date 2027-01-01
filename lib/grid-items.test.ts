import { describe, expect, test } from 'vitest'
import { endsInDay, itemOfSource, itemsOfEvent, partOfDay, withoutReadCopies } from './grid-items'
import { intlClock } from './intl-clock'

const range = { start: new Date(2027, 0, 3), end: new Date(2027, 0, 9, 23, 59, 59, 999) }
const context = { range, color: 'blue', clock: intlClock }
const HOUR = 3_600_000

const event = (values: Partial<Parameters<typeof itemsOfEvent>[0]> = {}) => ({
    id: 'e1',
    title: 'Plan',
    location: '',
    start: new Date(2027, 0, 4, 9).getTime(),
    ends: new Date(2027, 0, 4, 10).getTime(),
    all_day: false,
    recurrence: '',
    timezone: '',
    ...values,
})

const days = (items: { start: Date; end: Date }[]) =>
    items.map(item => [item.start.getDate(), item.end.getDate()])

describe('the items of an event', () => {
    test('a single event in the range is one item with the id of the event', () => {
        const [item] = itemsOfEvent(event(), context)
        expect(item).toMatchObject({ key: 'e1', eventId: 'e1', color: 'blue', allDay: false })
    })

    test('an event out of the range is no item, also one day before it', () => {
        const start = new Date(2027, 0, 2, 9).getTime()
        expect(itemsOfEvent(event({ start, ends: start + HOUR }), context)).toEqual([])
    })

    test('a series gives one item for each instance, each with its own key', () => {
        const items = itemsOfEvent(event({ recurrence: 'FREQ=DAILY' }), context)
        expect(days(items).map(([day]) => day)).toEqual([4, 5, 6, 7, 8, 9])
        expect(new Set(items.map(item => item.key)).size).toBe(6)
        expect(new Set(items.map(item => item.eventId))).toEqual(new Set(['e1']))
    })

    // 00:00 UTC of the first day to 00:00 UTC of the day after the last one
    test('an all-day event keeps its days in each zone of the device', () => {
        const before = process.env.TZ
        for (const zone of ['Pacific/Auckland', 'America/Los_Angeles']) {
            process.env.TZ = zone
            const local = { start: new Date(2027, 0, 3), end: new Date(2027, 0, 9, 23, 59) }
            const allDay = event({
                all_day: true,
                start: Date.UTC(2027, 0, 4),
                ends: Date.UTC(2027, 0, 7),
            })
            const items = itemsOfEvent(allDay, { ...context, range: local })
            expect(days(items), zone).toEqual([[4, 6]])
        }
        process.env.TZ = before
    })
})

describe('the part of an item in a day', () => {
    // Midnight is the one time at which an event with no length is also "at the end" of the day before
    test('an event with no length is in its day, also at midnight, and in no other one', () => {
        for (const hour of [0, 9]) {
            const at = new Date(2027, 0, 4, hour)
            const [item] = itemsOfEvent(event({ start: at.getTime(), ends: at.getTime() }), context)
            if (!item) throw new Error('no item')
            expect(partOfDay(item, new Date(2027, 0, 4))).toEqual({ start: at, end: at })
            expect(partOfDay(item, new Date(2027, 0, 3))).toBeNull()
            expect(partOfDay(item, new Date(2027, 0, 5))).toBeNull()
        }
    })

    test('the end of an event is in one day, which at midnight is the day before', () => {
        const ending = (ends: Date) => ({ start: new Date(2027, 0, 4, 23), end: ends })
        const midnight = ending(new Date(2027, 0, 5))
        expect(endsInDay(midnight, new Date(2027, 0, 4))).toBe(true)
        expect(endsInDay(midnight, new Date(2027, 0, 5))).toBe(false)
        const later = ending(new Date(2027, 0, 5, 1))
        expect(endsInDay(later, new Date(2027, 0, 4))).toBe(false)
        expect(endsInDay(later, new Date(2027, 0, 5))).toBe(true)
        const at = new Date(2027, 0, 5)
        expect(endsInDay({ start: at, end: at }, at)).toBe(true)
    })
})

describe('the items of another source', () => {
    const source = { key: 'tasks:due', color: 'red' }
    const item = {
        id: '1',
        title: 'Due',
        start: '2027-01-04T09:00:00.000Z',
        end: '2027-01-04T10:00:00.000Z',
        allDay: false,
        href: '/x',
    }

    test('the key has the key of the source, and a press goes to the href', () => {
        expect(itemOfSource(source, item)).toMatchObject({
            key: 'src:tasks:due:1',
            href: '/x',
            color: 'red',
        })
        expect(itemOfSource(source, item).eventId).toBeUndefined()
    })
})

describe('the busy copies', () => {
    test('a copy goes away when its event is there too', () => {
        const rows = [
            { id: 'e1', busy_for: null },
            { id: 'c1', busy_for: 'e1' },
            { id: 'c2', busy_for: 'e9' },
        ]
        expect(withoutReadCopies(rows).map(row => row.id)).toEqual(['e1', 'c2'])
    })
})
