/** A local time, with no zone: the digits of a clock on the wall. */
export interface WallTime {
    year: number
    month: number
    day: number
    hour: number
    minute: number
    second: number
}

export interface ZoneClock {
    toWall(ms: number, zone: string): WallTime
    /** In the hour that comes two times: the first one. In the hour that is missing: the offset before it. As `dav`. */
    toInstant(wall: WallTime, zone: string): number
    /** False for a name that the clock cannot use. It reads such a zone as UTC */
    knows(zone: string): boolean
}

export const wallAsUtc = ({ year, month, day, hour, minute, second }: WallTime) =>
    Date.UTC(year, month - 1, day, hour, minute, second)

export function utcWall(ms: number): WallTime {
    const date = new Date(ms)
    return {
        year: date.getUTCFullYear(),
        month: date.getUTCMonth() + 1,
        day: date.getUTCDate(),
        hour: date.getUTCHours(),
        minute: date.getUTCMinutes(),
        second: date.getUTCSeconds(),
    }
}

/** For server code, which has no `Intl`: it reads each zone as UTC. */
export const utcClock: ZoneClock = {
    toWall: utcWall,
    toInstant: wallAsUtc,
    knows: () => true,
}

/**
 * The zone to use: the first name that the clock knows, else UTC. A phone can send any text as the zone of an event, so
 * give the zone of the event and then the zone of its calendar. This is the only place that decides it.
 */
export function zoneFor(clock: ZoneClock, ...names: (string | null | undefined)[]): string {
    return names.find((name): name is string => !!name && clock.knows(name)) ?? 'UTC'
}
