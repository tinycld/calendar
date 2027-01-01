// The roles of a member, as `schema.ts` names them. The owner is no member and has no row
export const ROLES = ['manager', 'editor', 'viewer'] as const

export type Role = (typeof ROLES)[number]

const LABELS: Record<Role, string> = { manager: 'Manager', editor: 'Editor', viewer: 'Viewer' }

// Each description is short enough for one line of the menu, which cuts a longer one
const DESCRIPTIONS: Record<Role, string> = {
    manager: 'Can change the calendar and members',
    editor: 'Can add, change and delete events',
    viewer: 'Can see all events but the private ones',
}

export const roleLabel = (role: Role) => LABELS[role]

/**
 * The roles to choose from. No user writes the events of a subscribed calendar, which its feed fills, and a guest of
 * the organization is never a Manager.
 */
export function roleOptions(isSubscribed: boolean, isGuest: boolean) {
    const editor = isSubscribed ? 'Can see all events, also private ones' : DESCRIPTIONS.editor
    const descriptions = { ...DESCRIPTIONS, editor }
    const offered = ROLES.filter(value => value !== 'manager' || !isGuest)
    return offered.map(value => ({ value, label: LABELS[value], description: descriptions[value] }))
}
