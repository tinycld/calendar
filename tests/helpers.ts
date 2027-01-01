import { randomUUID } from 'node:crypto'
import { dayAt } from '@ferrobase/client/seed'
import {
    expect,
    login,
    navigateToPackage,
    TEST_USER_EMAIL,
    type test,
} from '@tinycld/core/e2e-helpers'

const HOUR = 3_600_000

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

export const midnightOf = (day: string) => Date.parse(`${day}T00:00:00Z`)

export const longDay = (day: string, options: Intl.DateTimeFormatOptions) =>
    new Date(midnightOf(day)).toLocaleDateString('en-US', { ...options, timeZone: 'UTC' })

type Server = Parameters<Parameters<typeof test>[2]>[0]['server']

/**
 * A fixture: a calendar of the seeded user with one event at `start`, of one hour when `more` has no `ends`. For a
 * spec that does not test the form.
 */
export async function addEvent(
    server: Server,
    title: string,
    start: number,
    more: { ends?: number; all_day?: boolean } = {}
) {
    const owner = (await server.signInAs(TEST_USER_EMAIL)).id
    const calendar = await server.records.create('calendar/calendars', { owner, name: title })
    const event = await server.records.create('calendar/events', {
        calendar: calendar.id,
        title,
        start,
        ends: start + HOUR,
        ical_uid: randomUUID(),
        ...more,
    })
    return String(event.id)
}

/** The server refuses each subscription to `collection`. Call it before the page loads the app. */
export async function refuseSubscriptions(page: Page, collection: string, code: string) {
    await page.routeWebSocket('**/ws', socket => {
        const server = socket.connectToServer()
        socket.onMessage(message => {
            const request: Record<string, unknown> = JSON.parse(String(message))
            if (request.t !== 'sub' || request.collection !== collection) server.send(message)
            else {
                const refusal = { t: 'error', id: request.id, code, message: 'text of the server' }
                socket.send(JSON.stringify(refusal))
            }
        })
    })
}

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
