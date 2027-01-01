import { dayAt } from '@ferrobase/client/seed'
import { expect, login, navigateToPackage } from '@tinycld/core/e2e-helpers'

type Page = Parameters<typeof login>[0]
type Clock = Parameters<typeof dayAt>[1]

export const dateLabel = (page: Page) => page.getByTestId('calendar-date-label')

export const sidebar = (page: Page) => page.getByTestId('package-sidebar-mounted')

export const blocks = (page: Page, title: string | RegExp) =>
    page.getByTestId(/^event-block-/).filter({ hasText: title })

export const popover = (page: Page) => page.getByTestId('event-detail-popover')

export const calendarBox = (page: Page, name: string) =>
    sidebar(page).getByRole('checkbox', { name, exact: true })

export const viewButton = (page: Page, name: 'Day' | 'Week' | 'Month' | 'Schedule') =>
    page.getByRole('button', { name, exact: true })

export const seedDay = (clock: Clock, days = 0) => dayAt({ days }, clock)

export async function openCalendar(page: Page, options?: Parameters<typeof login>[1]) {
    await login(page, options)
    await navigateToPackage(page, 'calendar')
    await expect(dateLabel(page)).toBeVisible()
}

/** A link as a notification gives it: the start page of the package with a query. */
export async function openLink(page: Page, query: Record<string, string>) {
    const url = new URL(page.url())
    url.search = new URLSearchParams(query).toString()
    // full load: a link from a notification or a mail opens the app anew
    await page.goto(url.toString())
}
