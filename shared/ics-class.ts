export type Visibility = 'default' | 'public' | 'private'

/** The parameters of a line, with a quoted value that can hold a colon, and then the value. */
const CLASS_LINE = /^CLASS(?:;(?:"[^"]*"|[^":])*)?:(.*)$/i

/**
 * The line `CLASS` of the first `VEVENT` of an iCalendar text, or null with no such line. An unknown class counts as
 * private (RFC 5545 3.8.1.3).
 */
export function classOf(text: string): 'public' | 'private' | null {
    // The parts that a folded line has are joined first
    const lines = text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/)
    // 0 outside the event, 1 in it, more in a component of the event such as VALARM
    let depth = 0
    for (const line of lines) {
        const upper = line.toUpperCase()
        if (depth === 0) {
            if (upper === 'BEGIN:VEVENT') depth = 1
        } else if (upper.startsWith('BEGIN:')) {
            depth += 1
        } else if (upper.startsWith('END:')) {
            depth -= 1
            if (depth === 0) return null
        } else if (depth === 1) {
            const value = CLASS_LINE.exec(line)?.[1]
            if (value !== undefined) {
                return value.trim().toUpperCase() === 'PUBLIC' ? 'public' : 'private'
            }
        }
    }
    return null
}

/**
 * The visibility of an event after a phone stored the text `next` in place of `previous`. The web changes the visibility
 * and not the stored text, so an old `CLASS:PUBLIC` comes back with each change of the phone. It must not undo a private
 * event of the web: a public line counts only when the event is not private, or when the text said private before.
 */
export function visibilityOfText(
    next: string,
    previous: string | null,
    current: Visibility
): Visibility {
    const found = classOf(next)
    if (found === null) return current
    if (found === 'private' || current !== 'private') return found
    return classOf(previous ?? '') === 'private' ? 'public' : current
}
