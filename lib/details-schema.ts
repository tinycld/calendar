import { z } from '@tinycld/core/client/ui/form'

export const detailsSchema = z.object({
    name: z.string().trim().min(1, 'Enter a name'),
    description: z.string(),
    color: z.string(),
})

export type DetailsValues = z.infer<typeof detailsSchema>
