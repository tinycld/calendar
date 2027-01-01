import { usePackageEventSources } from '@tinycld/core/client/lib/event-sources/registry'
import type {
    EventSourceModule,
    RegisteredEventSource,
} from '@tinycld/core/client/lib/event-sources/types'
import { useEventSourceModule } from '@tinycld/core/client/lib/event-sources/use-event-source-module'
import { useEffect, useMemo } from 'react'
import { useCalendarView } from '../hooks/use-calendar-view'
import { itemOfSource } from '../lib/grid-items'
import type { DateRange } from '../lib/view-dates'
import { useCalendarUIStore } from '../stores/calendar-ui-store'
import { useEventSourcesStore } from '../stores/event-sources-store'

/**
 * Draws nothing. One component for each source, because `useEventSource` of a source is a hook, and its module comes
 * later. A hidden source is not mounted, so its query does not run.
 *
 * So each component copies its items into a store, with an effect: a component cannot give a value to another one in a
 * render. The other way is to put each collector around the next one and the views in the last one. Then each module
 * that loads changes the tree, and the views mount again and lose their scroll position.
 */
export function EventSourcesHost() {
    const sources = usePackageEventSources('calendar')
    const hidden = useCalendarUIStore(s => s.hiddenSourceKeys)
    const { range } = useCalendarView()
    const loaders = sources
        .filter(source => !hidden.includes(source.key))
        .map(source => <SourceLoader key={source.key} source={source} range={range} />)
    return <>{loaders}</>
}

interface SourceProps {
    source: RegisteredEventSource
    range: DateRange
}

function SourceLoader({ source, range }: SourceProps) {
    const module = useEventSourceModule('calendar', source.key)
    if (!module) return null
    return <SourceCollector source={source} range={range} module={module} />
}

function SourceCollector({ source, range, module }: SourceProps & { module: EventSourceModule }) {
    const { items } = module.useEventSource(range)
    const setSourceItems = useEventSourcesStore(s => s.setSourceItems)
    const clearSource = useEventSourcesStore(s => s.clearSource)
    const found = useMemo(() => items.map(item => itemOfSource(source, item)), [source, items])

    useEffect(() => {
        setSourceItems(source.key, found)
    }, [setSourceItems, source.key, found])

    useEffect(() => () => clearSource(source.key), [clearSource, source.key])

    return null
}
