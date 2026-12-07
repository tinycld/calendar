import type { EventGuest } from '../types'

export type GuestRsvp = EventGuest['rsvp']

/** What the editor's form holds for one guest: who is invited, not how they answered. */
export interface GuestDraft {
    email: string
    name: string
}

export type RsvpAnswer = 'yes' | 'no' | 'maybe'

/**
 * The answers a guest can give: the words the app shows, the word the RSVP
 * route takes (the CLI's words), and the value it stores.
 */
export const RSVP_CHOICES: {
    label: string
    answer: RsvpAnswer
    value: Exclude<GuestRsvp, 'pending'>
}[] = [
    { label: 'Yes', answer: 'yes', value: 'accepted' },
    { label: 'No', answer: 'no', value: 'declined' },
    { label: 'Maybe', answer: 'maybe', value: 'tentative' },
]

const RSVP_LABELS: Record<GuestRsvp, string> = {
    accepted: 'Yes',
    declined: 'No',
    tentative: 'Maybe',
    pending: 'Awaiting',
}

export function rsvpLabel(rsvp: GuestRsvp | undefined) {
    return RSVP_LABELS[rsvp ?? 'pending'] ?? RSVP_LABELS.pending
}

// Guest lists store addresses as they were typed (the CLI and CalDAV clients
// do too), and the CLI's rsvp matches them case-insensitively. Every lookup
// here does the same, so one person is never two guests.
export function sameEmail(a: string, b: string) {
    return a.trim().toLowerCase() === b.trim().toLowerCase()
}

export function findGuest(guests: EventGuest[] | undefined, email: string) {
    if (!email) return undefined
    return guests?.find(g => sameEmail(g.email, email))
}

export function toGuestDrafts(guests: EventGuest[] | undefined): GuestDraft[] {
    return (guests ?? []).map(g => ({ email: g.email, name: g.name ?? '' }))
}

/**
 * The guest list to store from the editor's list of invited people.
 *
 * A guest already on the stored list keeps their stored entry, so saving the
 * event never resets an answer that arrived while the editor was open (nor an
 * organizer role a CalDAV client set). A new guest starts pending as an
 * attendee — the same shape `tinycld calendar add --guest` writes.
 */
export function mergeGuests(drafts: GuestDraft[], stored: EventGuest[] | undefined): EventGuest[] {
    return drafts.map(draft => {
        const existing = findGuest(stored, draft.email)
        if (existing) return existing
        return { name: draft.name, email: draft.email.trim(), rsvp: 'pending', role: 'attendee' }
    })
}
