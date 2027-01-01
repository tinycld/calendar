import { readableForegroundFor } from '@tinycld/core/shared/lib/avatar'
import { normalizeCalendarColor } from '../shared/colors'

/** The fill of an event and the colour of the text on it. */
export function calendarColors(color: string | null | undefined) {
    const bg = normalizeCalendarColor(color)
    return { bg, text: readableForegroundFor(bg) }
}
