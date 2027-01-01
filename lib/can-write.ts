/** Who can make, change and delete events of a calendar. The rules of the server decide; this hides what they refuse. */
export function canWrite(
    calendar:
        | { is_subscribed: boolean; is_deleting: boolean; group: string; role?: string | null }
        | undefined,
    access: string
) {
    if (!calendar || access !== 'full') return false
    if (calendar.is_subscribed || calendar.is_deleting) return false
    return calendar.group === 'mine' || calendar.role === 'manager' || calendar.role === 'editor'
}
