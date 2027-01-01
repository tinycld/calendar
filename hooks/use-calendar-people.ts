import { usePackage } from '@ferrobase/client/react'
import { eq } from '@tanstack/db'
import { materialize, useLiveQuery } from '@tanstack/react-db'
import { usePersons } from '@tinycld/core/client/lib/use-persons'
import { useRecord } from '@tinycld/core/client/lib/use-record'
import { useUsers } from '@tinycld/core/client/lib/use-users'
import type { Role } from '../lib/roles'
import schema from '../schema'

export interface CalendarPerson {
    id: string
    name: string
    email: string
    isGuest: boolean
    /** Null for the owner, who has no row of `members` */
    membershipId: string | null
    role: Role | null
}

/**
 * The owner first, then the members by name. A member cannot read the email of another user in `users`, and a guest
 * cannot read their name there, so `core.persons` gives what the row lacks.
 */
export function useCalendarPeople({ id, owner }: { id: string; owner: string }) {
    const members = usePackage('calendar').collection(schema.members)
    const users = useUsers()
    const { persons } = usePersons()
    const { record: ownerRow } = useRecord(users, owner)
    const { data, isReady, isLoadingError, isCrashed } = useLiveQuery({
        queryKey: ['calendar-people', id],
        query: q =>
            q
                .from({ member: members })
                .where(({ member }) => eq(member.calendar, id))
                .select(({ member }) => ({
                    ...member,
                    account: materialize(
                        q
                            .from({ user: users })
                            .where(({ user }) => eq(user.id, member.user))
                            .findOne()
                    ),
                })),
    })

    const known = new Map(persons.map(person => [person.id, person]))
    const personOf = (user: string, name: string | undefined) => {
        const person = known.get(user)
        return {
            id: user,
            name: name || person?.name || person?.email || 'Unknown person',
            email: person?.email ?? '',
            isGuest: person?.isGuest ?? false,
        }
    }
    const others = (data ?? [])
        .map(({ id: membershipId, user, role, account }) => ({
            ...personOf(user, account?.name),
            membershipId,
            role,
        }))
        .sort((a, b) => a.name.localeCompare(b.name))
    const first = { ...personOf(owner, ownerRow?.name), membershipId: null, role: null }
    const list: CalendarPerson[] = [first, ...others]

    return { list, isReady, isFailed: isLoadingError || isCrashed }
}
