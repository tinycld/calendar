// `grant` is what `usePkgGrant` gives. `shared` is a guest with no level, who has only what another person shared. The
// server decides; this hides what it refuses

/** Who can make, change and delete events of a calendar, and invite persons to them. */
export function canWrite(
    calendar:
        | { is_subscribed: boolean; is_deleting: boolean; group: string; role?: string | null }
        | undefined,
    grant: string
) {
    if (!calendar || (grant !== 'full' && grant !== 'shared')) return false
    if (calendar.is_subscribed || calendar.is_deleting) return false
    // A calendar that such a guest owns is from the time as a member, and no share
    if (grant === 'full' && calendar.group === 'mine') return true
    return calendar.role === 'manager' || calendar.role === 'editor'
}

/** A member has an own color. The one of an owner is the color of the calendar, which such a guest cannot change. */
export function canChangeColor(calendar: { membershipId?: string }, grant: string) {
    if (grant === 'shared') return Boolean(calendar.membershipId)
    return grant === 'full'
}
