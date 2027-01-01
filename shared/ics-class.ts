export type Visibility = 'default' | 'public' | 'private'

/** The parameters of a line, with a quoted value that can hold a colon, and then the value. */
const CLASS_LINE = /^CLASS(?:;(?:"[^"]*"|[^":])*)?:(.*)$/i

/**
 * The values of the `CLASS` lines of all `VEVENT`s of an iCalendar text, in upper case. A series has one `VEVENT` for
 * itself and one for each changed occurrence, and they are one row here.
 */
function classValues(text: string): string[] {
    // The parts that a folded line has are joined first
    const lines = text.replace(/(?:\r\n|\r|\n)[ \t]/g, '').split(/\r\n|\r|\n/)
    const values: string[] = []
    // 0 outside an event, 1 in it, more in a component of the event such as VALARM
    let depth = 0
    for (const raw of lines) {
        const line = raw.trim()
        const upper = line.toUpperCase()
        // Also after a component with no `END` line: no event can be hidden
        if (upper === 'BEGIN:VEVENT') depth = 1
        else if (upper === 'END:VEVENT') depth = 0
        else if (depth === 0) continue
        else if (upper.startsWith('BEGIN:')) depth += 1
        else if (upper.startsWith('END:')) depth -= 1
        else if (depth === 1) {
            const value = CLASS_LINE.exec(line)?.[1]
            if (value !== undefined) values.push(value.trim().toUpperCase())
        }
    }
    return values
}

/**
 * The most private class of an iCalendar text, or null with no `CLASS` line. An unknown class counts as private
 * (RFC 5545 3.8.1.3).
 */
export function classOf(text: string): 'public' | 'private' | null {
    const values = classValues(text)
    if (values.length === 0) return null
    return values.every(value => value === 'PUBLIC') ? 'public' : 'private'
}

/**
 * The visibility of an event after a phone stored the text `next` in place of `previous`. The web changes the visibility
 * and not the stored text, so an old `CLASS:PUBLIC` comes back with each change of the phone. It must not undo a private
 * event of the web: a public line counts only when the event is not private, or when the text said private before and
 * had no public line. A series can have both: then its public line is old, also when the phone removes the private one.
 */
export function visibilityOfText(
    next: string,
    previous: string | null,
    current: Visibility
): Visibility {
    const found = classOf(next)
    if (found === null) return current
    if (found === 'private' || current !== 'private') return found
    const before = classValues(previous ?? '')
    return before.length > 0 && !before.includes('PUBLIC') ? 'public' : current
}
