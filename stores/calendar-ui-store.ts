import { asyncStorage, create, persist } from '@tinycld/core/client/lib/store'
import { resetOnUserChange } from '@tinycld/core/client/lib/store-reset'
import type { PopoverAnchor } from '@tinycld/core/client/ui/popover'

export type PopoverState =
    | { type: 'closed' }
    | {
          type: 'event'
          eventId: string
          /** The times of the instance that the user pressed */
          start: Date
          end: Date
          anchor?: PopoverAnchor
      }

interface CalendarUIState {
    popover: PopoverState
    openEvent: (target: Omit<Extract<PopoverState, { type: 'event' }>, 'type'>) => void
    closePopover: () => void
    /** The hidden ones and not the visible ones: a new calendar shows at once */
    hiddenCalendarIds: string[]
    toggleCalendar: (id: string) => void
    hideCalendars: (ids: string[]) => void
    hideInvitations: boolean
    toggleInvitations: () => void
    hiddenSourceKeys: string[]
    toggleSource: (key: string) => void
    /** The event of the schedule that `j` and `k` chose */
    scheduleFocus: number
    setScheduleFocus: (index: number) => void
}

const toggled = (list: string[], value: string) =>
    list.includes(value) ? list.filter(v => v !== value) : [...list, value]

export const useCalendarUIStore = create<CalendarUIState>()(
    persist(
        set => ({
            popover: { type: 'closed' },
            openEvent: target => set({ popover: { type: 'event', ...target } }),
            closePopover: () => set({ popover: { type: 'closed' } }),
            hiddenCalendarIds: [],
            toggleCalendar: id =>
                set(state => ({ hiddenCalendarIds: toggled(state.hiddenCalendarIds, id) })),
            hideCalendars: ids => set({ hiddenCalendarIds: ids }),
            hideInvitations: false,
            toggleInvitations: () => set(state => ({ hideInvitations: !state.hideInvitations })),
            hiddenSourceKeys: [],
            toggleSource: key =>
                set(state => ({ hiddenSourceKeys: toggled(state.hiddenSourceKeys, key) })),
            scheduleFocus: 0,
            setScheduleFocus: scheduleFocus => set({ scheduleFocus }),
        }),
        {
            name: 'tinycld_calendar_ui',
            storage: asyncStorage,
            partialize: state => ({
                hiddenCalendarIds: state.hiddenCalendarIds,
                hideInvitations: state.hideInvitations,
                hiddenSourceKeys: state.hiddenSourceKeys,
            }),
        }
    )
)

resetOnUserChange(useCalendarUIStore)
