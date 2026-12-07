import { create } from '@tinycld/core/lib/store'
import type { PopoverAnchor } from '@tinycld/core/ui/popover'

export type PopoverState =
    | { type: 'closed' }
    | { type: 'quick-create'; date: Date; hour: number }
    | { type: 'event-detail'; eventId: string; anchor?: PopoverAnchor }

interface CalendarUIState {
    popover: PopoverState
    visibleIds: string[]
    /**
     * Keyboard-driven focus index into the schedule view. Persisted so
     * navigating away from and back to the calendar preserves j/k position.
     */
    scheduleFocusedIndex: number
    /**
     * Hides the Invitations pseudo-calendar (lib/invitations.ts). Kept apart
     * from visibleIds, which feeds the calendar_events server filter, and
     * inverted so invitations show with no init step.
     */
    hideInvitations: boolean
    toggleInvitations: () => void
    openQuickCreate: (date: Date, hour: number) => void
    openEventDetail: (eventId: string, anchor?: PopoverAnchor) => void
    closePopover: () => void
    toggleCalendar: (id: string) => void
    showOnlyCalendar: (id: string) => void
    initVisibleIds: (ids: string[]) => void
    setScheduleFocusedIndex: (i: number | ((prev: number) => number)) => void
}

export const useCalendarUIStore = create<CalendarUIState>(set => ({
    popover: { type: 'closed' },
    visibleIds: [],
    scheduleFocusedIndex: 0,
    hideInvitations: false,

    toggleInvitations: () => set(state => ({ hideInvitations: !state.hideInvitations })),

    openQuickCreate: (date, hour) => set({ popover: { type: 'quick-create', date, hour } }),

    openEventDetail: (eventId, anchor) =>
        set({ popover: { type: 'event-detail', eventId, anchor } }),

    closePopover: () => set({ popover: { type: 'closed' } }),

    toggleCalendar: id =>
        set(state => {
            const has = state.visibleIds.includes(id)
            return {
                visibleIds: has
                    ? state.visibleIds.filter(v => v !== id)
                    : [...state.visibleIds, id],
            }
        }),

    showOnlyCalendar: id => set({ visibleIds: [id] }),

    initVisibleIds: ids =>
        set(state => {
            if (state.visibleIds.length > 0) return state
            return { visibleIds: ids }
        }),

    setScheduleFocusedIndex: next =>
        set(state => ({
            scheduleFocusedIndex:
                typeof next === 'function' ? next(state.scheduleFocusedIndex) : next,
        })),
}))
