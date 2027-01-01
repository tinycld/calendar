import { afterAll, describe, expect, it, vi } from 'vitest'
import { moveEvent, pxToDayDelta, pxToSnappedMinutes, resizeEnd } from './drag-math'

// Not in a hook: the dates of the describe blocks are made before the first hook
vi.stubEnv('TZ', 'America/New_York')
afterAll(() => vi.unstubAllEnvs())

const at = (hour: number, minute = 0, day = 14) => new Date(2027, 5, day, hour, minute)
const at2 = (day: number, hour: number, minute: number) => new Date(2027, 10, day, hour, minute)

describe('pxToSnappedMinutes', () => {
    it('snaps to a quarter of an hour, at 60 px for an hour', () => {
        expect(pxToSnappedMinutes(30, 60)).toBe(30)
        expect(pxToSnappedMinutes(7, 60)).toBe(0)
        expect(pxToSnappedMinutes(8, 60)).toBe(15)
        expect(pxToSnappedMinutes(-30, 60)).toBe(-30)
        expect(pxToSnappedMinutes(50, 0)).toBe(0)
    })
})

describe('pxToDayDelta', () => {
    it('counts whole columns, and none for an unknown width', () => {
        expect(pxToDayDelta(150, 100)).toBe(2)
        expect(pxToDayDelta(40, 100)).toBe(0)
        expect(pxToDayDelta(-160, 100)).toBe(-2)
        expect(pxToDayDelta(150, 0)).toBe(0)
    })
})

// 7 November 2027 in New York: 01:00 to 02:00 comes two times, first with UTC-4 and then with UTC-5
const first = (hour: number, minute = 0) => new Date(Date.UTC(2027, 10, 7, hour + 4, minute))
const second = (hour: number, minute = 0) => new Date(Date.UTC(2027, 10, 7, hour + 5, minute))
// 14 March 2027: 02:00 to 03:00 is not there
const spring = (utcHour: number, minute = 0) => new Date(Date.UTC(2027, 2, 14, utcHour, minute))

describe('the hour that comes two times', () => {
    const event = { start: second(1, 10), end: second(1, 40), hourHeight: 60 }

    it('changes nothing when a drag snaps to 0', () => {
        expect(moveEvent({ ...event, deltaPxY: 5 })).toEqual({
            start: event.start,
            end: event.end,
        })
        expect(resizeEnd({ ...event, deltaPx: -5 })).toEqual(event.end)
    })

    it('keeps an end that a short event has, when a drag of the edge snaps to 0', () => {
        const short = { start: at(9), end: at(9, 5), hourHeight: 60 }
        expect(resizeEnd({ ...short, deltaPx: 3 })).toEqual(short.end)
    })

    it('moves the start and the end in that hour', () => {
        expect(moveEvent({ ...event, deltaPxY: 15 })).toEqual({
            start: second(1, 25),
            end: second(1, 55),
        })
        expect(resizeEnd({ ...event, deltaPx: 15 })).toEqual(second(1, 55))
        const early = { start: first(1, 10), end: first(1, 40), hourHeight: 60 }
        expect(moveEvent({ ...early, deltaPxY: 15 }).start).toEqual(first(1, 25))
    })

    it('keeps the local time of a drag over the change', () => {
        const before = { start: first(0, 30), end: first(0, 45), hourHeight: 60 }
        expect(moveEvent({ ...before, deltaPxY: 120 }).start).toEqual(second(2, 30))
        const after = { start: second(3), end: second(4), hourHeight: 60 }
        expect(moveEvent({ ...after, deltaPxY: -150 }).start).toEqual(first(0, 30))
    })

    it('moves a day from it to the same local time', () => {
        expect(moveEvent({ ...event, deltaPxY: 0, deltaDays: 1 }).start).toEqual(at2(8, 1, 10))
    })

    it('moves out of the hour before the one that is not there', () => {
        // 01:30 EST and one hour down: 02:30 is not there, so 03:30 EDT
        const before = { start: spring(6, 30), end: spring(6, 45), hourHeight: 60 }
        expect(moveEvent({ ...before, deltaPxY: 60 }).start).toEqual(spring(7, 30))
    })
})

describe('resizeEnd', () => {
    const event = { start: at(9), end: at(10), hourHeight: 60 }

    it('moves only the end', () => {
        expect(resizeEnd({ ...event, deltaPx: 30 })).toEqual(at(10, 30))
    })

    it('keeps at least a quarter of an hour', () => {
        expect(resizeEnd({ ...event, deltaPx: -120 })).toEqual(at(9, 15))
    })

    it('stops at the end of the day', () => {
        const late = { start: at(22), end: at(23), hourHeight: 60 }
        expect(resizeEnd({ ...late, deltaPx: 180 })).toEqual(at(0, 0, 15))
    })

    it('stops at the end of the last day of an event over midnight', () => {
        const night = { start: at(23), end: at(1, 0, 15), hourHeight: 60 }
        expect(resizeEnd({ ...night, deltaPx: 60 })).toEqual(at(2, 0, 15))
    })
})

describe('moveEvent', () => {
    const event = { start: at(9), end: at(10, 30), hourHeight: 60 }

    it('moves the time and keeps the length', () => {
        expect(moveEvent({ ...event, deltaPxY: 60 })).toEqual({ start: at(10), end: at(11, 30) })
    })

    it('moves to another day at the same time', () => {
        expect(moveEvent({ ...event, deltaPxY: 0, deltaDays: 2 })).toEqual({
            start: at(9, 0, 16),
            end: at(10, 30, 16),
        })
    })

    it('stays in the day', () => {
        expect(moveEvent({ ...event, deltaPxY: -900 }).start).toEqual(at(0))
        expect(moveEvent({ ...event, deltaPxY: 2000 }).start).toEqual(at(22, 30))
    })

    it('does not move an event over midnight that was not dragged', () => {
        const night = { start: at(23), end: at(1, 0, 15), hourHeight: 60 }
        expect(moveEvent({ ...night, deltaPxY: 0 }).start).toEqual(at(23))
    })

    it('keeps the local time over a change of the clocks', () => {
        const before = {
            start: new Date(2027, 2, 13, 9),
            end: new Date(2027, 2, 13, 10),
            hourHeight: 60,
        }
        expect(moveEvent({ ...before, deltaPxY: 0, deltaDays: 1 }).start).toEqual(
            new Date(2027, 2, 14, 9)
        )
    })
})
