// A calendar stores a hex colour and not a name of a palette: a CalDAV client sets any colour. These are values of rows,
// not colours of the theme

export const DEFAULT_CALENDAR_COLOR = '#3b82f6'

/** The colour of an event that the user is invited to, on a calendar that is not of the user. */
export const INVITATION_COLOR = '#616161'

/** The colours that the picker offers. Another colour of a row stays as it is. */
export const CALENDAR_COLOR_SWATCHES: readonly string[] = [
    '#D50000',
    '#E67C73',
    '#F4511E',
    '#E4C441',
    '#33B679',
    '#0B8043',
    '#039BE5',
    '#3F51B5',
    '#7986CB',
    '#8E24AA',
    INVITATION_COLOR,
    DEFAULT_CALENDAR_COLOR,
    '#22c55e',
    '#ef4444',
    '#14b8a6',
    '#a855f7',
    '#f97316',
]

const HEX = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i

/** The hex colour to draw for the colour of a row. The alpha of `#RRGGBBAA` is lost. */
export function normalizeCalendarColor(color: string | null | undefined): string {
    const trimmed = color?.trim() ?? ''
    return HEX.test(trimmed) ? trimmed.slice(0, 7) : DEFAULT_CALENDAR_COLOR
}
