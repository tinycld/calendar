interface Candidate {
    id: string
    name: string
    email: string | null
    isGuest: boolean
}

interface CandidateFilter {
    /** The owner and the members */
    taken: ReadonlySet<string>
    /** The level in the package of each person who has one. Only an admin reads those of others */
    guestAccess: ReadonlyMap<string, string>
    query: string
}

/** The persons that can be added to a calendar, by name. Not a guest whom the user knows to have the level `none`. */
export function memberCandidates<T extends Candidate>(
    persons: readonly T[],
    { taken, guestAccess, query }: CandidateFilter
): T[] {
    const text = query.trim().toLowerCase()
    const isOpen = (person: T) => !person.isGuest || guestAccess.get(person.id) !== 'none'
    const isFound = (person: T) =>
        person.name.toLowerCase().includes(text) ||
        (person.email ?? '').toLowerCase().includes(text)
    return persons
        .filter(person => !taken.has(person.id) && isOpen(person) && isFound(person))
        .sort((a, b) => a.name.localeCompare(b.name))
}
