import { CALENDAR_COLOR_SWATCHES } from '../shared/colors'

/** The choices of a colour picker of a calendar. */
export const SWATCHES = CALENDAR_COLOR_SWATCHES.map(hex => ({ hex, label: hex }))
