import { openPage } from '@tinycld/core/client/lib/open-page'
import { packageHref } from '@tinycld/core/client/lib/org-routes'
import { toDateString } from '@tinycld/core/shared/lib/dates'
import type { Href } from 'one'
import type { ViewMode } from './view-dates'

export const openCalendarSettings = (id: string) =>
    openPage(`${packageHref('calendar')}/settings/${id}` as Href)

/** Shows a view at a day. The address keeps both, and a link of an event goes from it. */
export function openView(view: ViewMode, date: Date, action: 'navigate' | 'replace' = 'navigate') {
    const params = { view, date: toDateString(date) }
    openPage({ pathname: packageHref('calendar'), params } as unknown as Href, { action })
}
