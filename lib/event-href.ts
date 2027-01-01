import { openPage } from '@tinycld/core/client/lib/open-page'
import { packageHref } from '@tinycld/core/client/lib/org-routes'
import type { Href } from 'one'
import { type EventDraft, useEventDraftStore } from '../stores/event-draft-store'

export function openNewEvent(draft: EventDraft | null = null) {
    useEventDraftStore.getState().keep(draft)
    openPage(`${packageHref('calendar')}/new` as Href)
}

export const openEditEvent = (id: string) => openPage(`${packageHref('calendar')}/${id}` as Href)
