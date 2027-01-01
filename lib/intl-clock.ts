import { utcWall, type WallTime, wallAsUtc, type ZoneClock } from '../shared/zone-clock'

const DAY = 86_400_000

// To make a formatter costs much more than to use one. Null: a name that `Intl` refuses
const formatters = new Map<string, Intl.DateTimeFormat | null>()

function formatterOf(zone: string) {
    const known = formatters.get(zone)
    if (known !== undefined) return known
    const made = makeFormatter(zone)
    formatters.set(zone, made)
    return made
}

function makeFormatter(zone: string) {
    try {
        return new Intl.DateTimeFormat('en-US', {
            timeZone: zone,
            hourCycle: 'h23',
            year: 'numeric',
            month: 'numeric',
            day: 'numeric',
            hour: 'numeric',
            minute: 'numeric',
            second: 'numeric',
        })
    } catch {
        // Whatever an engine throws for a name, the zone is unknown: a screen must not stop for it
        return null
    }
}

// Hermes has no `formatToParts`. The text of `en-US` has the numbers in this order: month, day, year, hour, minute,
// second. Some engines give 24 for midnight
function toWall(ms: number, zone: string): WallTime {
    const formatter = formatterOf(zone)
    if (formatter === null) return utcWall(ms)
    const text = formatter.format(ms)
    const [month = 0, day = 0, year = 0, hour = 0, minute = 0, second = 0] = (
        text.match(/\d+/g) ?? []
    ).map(Number)
    return { year, month, day, hour: hour % 24, minute, second }
}

function toInstant(wall: WallTime, zone: string) {
    const local = wallAsUtc(wall)
    const offsetAt = (ms: number) => wallAsUtc(toWall(ms, zone)) - Math.floor(ms / 1000) * 1000
    // A zone does not change its offset two times in two days
    const before = local - offsetAt(local - DAY)
    const after = local - offsetAt(local + DAY)
    const found = [before, after].filter(ms => wallAsUtc(toWall(ms, zone)) === local)
    return found.length > 0 ? Math.min(...found) : before
}

/** The clock of the app, on the web and in Hermes. */
export const intlClock: ZoneClock = {
    toWall,
    toInstant,
    knows: zone => formatterOf(zone) !== null,
}
