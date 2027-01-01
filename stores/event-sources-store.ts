// The items of the sources of other packages. A collector for each source runs its query and puts the items here
// (components/EventSourcesHost.tsx), and the views read them
import { create } from '@tinycld/core/client/lib/store'
import { resetOnUserChange } from '@tinycld/core/client/lib/store-reset'
import type { GridItem } from '../lib/grid-items'

interface EventSourcesState {
    itemsBySource: Record<string, GridItem[]>
    setSourceItems: (key: string, items: GridItem[]) => void
    clearSource: (key: string) => void
}

export const useEventSourcesStore = create<EventSourcesState>()(set => ({
    itemsBySource: {},
    setSourceItems: (key, items) =>
        set(state => ({ itemsBySource: { ...state.itemsBySource, [key]: items } })),
    clearSource: key =>
        set(state => {
            const { [key]: _gone, ...itemsBySource } = state.itemsBySource
            return { itemsBySource }
        }),
}))

resetOnUserChange(useEventSourcesStore)
