type Role = 'manager' | 'editor' | 'viewer'

interface Viewer {
    userId: string
    /** What `usePkgGrant` gives: `shared` is a guest with no level */
    access: string
    /** The role of the membership. The owner has none */
    role?: Role | null
    /** A guest of the organization manages no calendar, also not an own one or with a row `manager` from before */
    isGuest?: boolean
}

/**
 * Which controls the settings of a calendar show to a user. The rules of `schema.ts` and the functions of the server
 * decide; this hides what they refuse.
 */
export function settingsRights(
    calendar: { owner: string; personal_for?: string | null; is_deleting: boolean },
    { userId, access, role, isGuest = false }: Viewer
) {
    const canAct = access === 'full' && !calendar.is_deleting
    const isOwner = calendar.owner === userId
    const isMember = !isOwner && Boolean(role)
    const ownsAnother = canAct && isOwner && !isGuest && !calendar.personal_for
    // A member can also act on the own membership as a guest with no level
    const hasMembership = (access === 'full' || access === 'shared') && isMember

    return {
        canEdit: canAct && !isGuest && (isOwner || role === 'manager'),
        canGive: ownsAnother,
        canDelete: ownsAnother,
        // Also while it is being deleted: a member need not wait for the end of that
        canLeave: hasMembership,
        // The colour of the owner is the one of the calendar
        hasOwnColor: hasMembership && !calendar.is_deleting,
    }
}

export type SettingsRights = ReturnType<typeof settingsRights>
