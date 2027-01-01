import { z } from '@tinycld/core/client/ui/form'
import { ROLES } from './roles'

/** `guests` has the ids of the persons who are guests of the organization: none can be a Manager. */
export function addMemberSchema(guests: ReadonlySet<string>) {
    return z
        .object({
            query: z.string(),
            user: z.string().min(1, 'Choose a person'),
            role: z.enum(ROLES),
        })
        .refine(({ user, role }) => role !== 'manager' || !guests.has(user), {
            path: ['role'],
            message: 'A guest cannot be a Manager.',
        })
}

export type AddMemberValues = z.infer<ReturnType<typeof addMemberSchema>>

export const addMemberDefaults: AddMemberValues = { query: '', user: '', role: 'viewer' }
