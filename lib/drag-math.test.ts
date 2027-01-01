import { afterAll, describe, expect, it, vi } from 'vitest'
import { moveEvent, pxToDayDelta, pxToSnappedMinutes, resizeEnd } from './drag-math'

// Not in a hook: the dates of the describe blocks are made before the first hook
vi.stubEnv('TZ', 'America/New_York')
afterAll(() => vi.unstubAllEnvs())

const at = (hour: number, minute = 0, day = 14) => new Date(2027, 5, day, hour, minute)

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
