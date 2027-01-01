import { CALENDAR_COLOR_SWATCHES, normalizeCalendarColor } from '../shared/colors'

// What a screen reader says for each color of `CALENDAR_COLOR_SWATCHES`, in its order
const NAMES = [
    'Tomato',
    'Flamingo',
    'Tangerine',
    'Banana',
    'Sage',
    'Basil',
    'Peacock',
    'Blueberry',
    'Lavender',
    'Grape',
    'Graphite',
    'Blue',
    'Green',
    'Red',
    'Teal',
    'Purple',
    'Orange',
]

/** The choices of a colour picker of a calendar. */
export const SWATCHES = CALENDAR_COLOR_SWATCHES.map((hex, i) => ({
    hex,
    label: NAMES[i] ?? `Color ${i + 1}`,
}))

/** The choices for a calendar of `color`, with the chosen one. A color that a phone set can be a choice of its own. */
export function swatchesFor(color: string) {
    const current = normalizeCalendarColor(color)
    const offered = SWATCHES.find(swatch => swatch.hex.toLowerCase() === current.toLowerCase())
    if (offered) return { palette: SWATCHES, selected: offered.hex }
    const own = { hex: current, label: 'Current color' }
    return { palette: [...SWATCHES, own], selected: current }
}
