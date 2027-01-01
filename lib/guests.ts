import { z } from '@tinycld/core/client/ui/form'
import { guestEmail } from '../shared/email'

export const ANSWERS = [
    { answer: 'accepted', label: 'Yes' },
    { answer: 'declined', label: 'No' },
    { answer: 'tentative', label: 'Maybe' },
] as const

export const answerLabel = (answer: string) =>
    ANSWERS.find(choice => choice.answer === answer)?.label ?? 'Awaiting'

const isEmail = (text: string) => z.email().safeParse(text).success

/** The form of the field "Add guests". `taken` has the addresses of the list, in the form of a guest row. */
export const addGuestSchema = (taken: string[]) =>
    z.object({
        email: z
            .string()
            .overwrite(guestEmail)
            .refine(isEmail, 'Enter a valid email address')
            .refine(email => !taken.includes(email), 'Already on the guest list'),
    })

/**
 * The guests of the form that are not stored. A save with a lost answer can have stored one, and its row then shows
 * with the stored ones.
 */
export const notStored = <G extends { id: string }>(added: G[], stored: { id: string }[]) =>
    added.filter(guest => !stored.some(row => row.id === guest.id))

export interface Suggestion {
    key: string
    name: string
    email: string
    /** Only for a person of the directory: the server refuses an address that is not theirs */
    user: string | null
}

const MOST = 6

/** The people for the typed `text`: persons of the directory first, and one address one time. */
export function suggestionsOf(
    text: string,
    persons: { id: string; name: string; email: string | null; isGuest: boolean }[],
    contacts: readonly { id: string; name: string; email: string }[],
    taken: string[]
): Suggestion[] {
    const wanted = text.trim().toLowerCase()
    if (wanted === '') return []
    const all: Suggestion[] = [
        ...persons.flatMap(person =>
            person.isGuest || !person.email
                ? []
                : [
                      {
                          key: `user:${person.id}`,
                          name: person.name,
                          email: guestEmail(person.email),
                          user: person.id,
                      },
                  ]
        ),
        ...contacts.map(contact => ({
            key: `contact:${contact.id}`,
            name: contact.name,
            email: guestEmail(contact.email),
            user: null,
        })),
    ]
    const seen = new Set(taken)
    return all
        .filter(({ name, email }) => {
            if (seen.has(email)) return false
            if (!`${name}\n${email}`.toLowerCase().includes(wanted)) return false
            seen.add(email)
            return true
        })
        .slice(0, MOST)
}
