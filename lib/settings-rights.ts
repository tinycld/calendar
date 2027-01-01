type Role = 'manager' | 'editor' | 'viewer'

interface Viewer {
    userId: string
    /** The level of the user in the package */
    access: string
    /** The role of the membership. The owner has none */
    role?: Role | null
}

/**
 * Which controls the settings of a calendar show to a user. The rules of `schema.ts` and the functions of the server
 * decide; this hides what they refuse.
 */
export function settingsRights(
    calendar: { owner: string; personal_for?: string | null; is_deleting: boolean },
    { userId, access, role }: Viewer
) {
    const canAct = access === 'full' && !calendar.is_deleting
    const isOwner = calendar.owner === userId
    const isMember = !isOwner && Boolean(role)
    const ownsAnother = canAct && isOwner && !calendar.personal_for

    return {
        canEdit: canAct && (isOwner || role === 'manager'),
        canGive: ownsAnother,
        canDelete: ownsAnother,
        // Also while it is being deleted: a member need not wait for the end of that
        canLeave: access === 'full' && isMember,
        // The colour of the owner is the one of the calendar
        hasOwnColor: canAct && isMember,
    }
}

export type SettingsRights = ReturnType<typeof settingsRights>
