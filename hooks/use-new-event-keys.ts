import { type Shortcut, useRegisterShortcuts } from '@tinycld/core/client/lib/shortcuts'
import type { ScopeOwner } from '@tinycld/core/client/lib/shortcuts/scopes'
import { useMemo } from 'react'
import { openNewEvent } from '../lib/event-href'
import type { ViewMode } from '../lib/view-dates'
import { useEventDraftStore } from '../stores/event-draft-store'

/** `c` makes an event, and `⇧C` in Schedule opens quick create for today at 9:00. */
export function useNewEventKeys(viewMode: ViewMode, canAdd: boolean, owner: ScopeOwner) {
    const openQuick = useEventDraftStore(s => s.openQuick)
    const shortcuts = useMemo<Shortcut[]>(() => {
        if (!canAdd) return []
        const key = (id: string, keys: string, description: string, run: () => void) => ({
            id: `calendar.event.${id}`,
            keys,
            scope: 'list' as const,
            group: 'Calendar',
            description,
            run,
        })
        const create = key('create', 'c', 'New event', () => openNewEvent())
        if (viewMode !== 'schedule') return [create]
        const quick = key('quick', 'Shift+C', 'Quick event today', () =>
            openQuick(new Date(new Date().setHours(9, 0, 0, 0)))
        )
        return [create, quick]
    }, [viewMode, canAdd, openQuick])
    useRegisterShortcuts(shortcuts, owner)
}
