// The roles of a member, as `schema.ts` names them. The owner is no member and has no row
export const ROLES = ['manager', 'editor', 'viewer'] as const

export type Role = (typeof ROLES)[number]

export const ROLE_OPTIONS: { value: Role; label: string; description: string }[] = [
    // Each description is short enough for one line of the menu, which cuts a longer one
    { value: 'manager', label: 'Manager', description: 'Can change the calendar and members' },
    { value: 'editor', label: 'Editor', description: 'Can add, change and delete events' },
    { value: 'viewer', label: 'Viewer', description: 'Can see all events but the private ones' },
]

export const roleLabel = (role: Role) =>
    ROLE_OPTIONS.find(option => option.value === role)?.label ?? role
