import { describe, expect, test } from 'vitest'
import { utcClock, zoneFor } from './zone-clock'

describe('utcClock', () => {
    test('reads each zone as UTC', () => {
        const ms = Date.UTC(2027, 2, 28, 1, 30, 5)
        const wall = { year: 2027, month: 3, day: 28, hour: 1, minute: 30, second: 5 }
        expect(utcClock.toWall(ms, 'Europe/Berlin')).toEqual(wall)
        expect(utcClock.toInstant(wall, 'Europe/Berlin')).toBe(ms)
    })
})

describe('zoneFor', () => {
    const clock = { ...utcClock, knows: (zone: string) => zone.startsWith('Europe/') }

    test('the first zone that the clock knows, then UTC', () => {
        expect(zoneFor(clock, 'Europe/Berlin', 'Europe/Paris')).toBe('Europe/Berlin')
        expect(zoneFor(clock, 'W. Europe Standard Time', 'Europe/Paris')).toBe('Europe/Paris')
        expect(zoneFor(clock, '', 'Europe/Paris')).toBe('Europe/Paris')
        expect(zoneFor(clock, null, undefined)).toBe('UTC')
        expect(zoneFor(clock, 'Nowhere', 'Nowhere/Else')).toBe('UTC')
    })
})
