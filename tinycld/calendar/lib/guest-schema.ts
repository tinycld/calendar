import { z } from '@tinycld/core/ui/form'
import { sameEmail } from './guests'

/**
 * The editor's "Add guests" field. Built per render from the guests already
 * on the list, so a repeat address is refused as it is typed.
 */
export function makeAddGuestSchema(existingEmails: string[]) {
    return z.object({
        email: z
            .string()
            .trim()
            .email('Enter a valid email address')
            .refine(
                email => !existingEmails.some(existing => sameEmail(existing, email)),
                'Already on the guest list'
            ),
    })
}

export const addGuestDefaults = { email: '' }
