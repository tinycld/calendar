// `created_by` of an event. It is apart from the hooks so that a test can run it: no path of a test server writes an
// event with `db.as(user)`
import type { HookAuthority } from 'ferrobase:server'

interface Authored {
    created_by?: string | null
}

export function keepAuthor({
    record,
    old,
    authority,
    user,
}: {
    record: Authored
    /** Null for a new event. */
    old: Readonly<Authored> | null
    authority: HookAuthority
    user: { readonly id: string } | null
}): void {
    if (authority !== 'user') return
    if (old !== null) record.created_by = old.created_by
    else record.created_by = user?.id ?? null
}
