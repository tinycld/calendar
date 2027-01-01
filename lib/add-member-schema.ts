import { z } from '@tinycld/core/client/ui/form'
import { ROLES } from './roles'

export const addMemberSchema = z.object({
    query: z.string(),
    user: z.string().min(1, 'Choose a person'),
    role: z.enum(ROLES),
})

export type AddMemberValues = z.infer<typeof addMemberSchema>

export const addMemberDefaults: AddMemberValues = { query: '', user: '', role: 'viewer' }
