import { create } from '@tinycld/core/client/lib/store'
import { resetOnUserChange } from '@tinycld/core/client/lib/store-reset'

/** What a new event starts with: the slot that the user pressed, and the title of quick create. */
export interface EventDraft {
    start: number
    title: string
}

interface EventDraftState {
    /** The start of the event of the open quick create. Null while it is closed. */
    quickStart: number | null
    openQuick: (start: Date) => void
    closeQuick: () => void
    /** For the full form, which reads it when it opens */
    draft: EventDraft | null
    keep: (draft: EventDraft | null) => void
}

export const useEventDraftStore = create<EventDraftState>()(set => ({
    quickStart: null,
    openQuick: start => set({ quickStart: start.getTime() }),
    closeQuick: () => set({ quickStart: null }),
    draft: null,
    keep: draft => set({ draft }),
}))

resetOnUserChange(useEventDraftStore)
