// What the calendar page says when the server refuses. Each test has its own server
import {
    changeRole,
    expect,
    loginAs,
    navigateToPackage,
    newMemberOf,
    test,
} from '@tinycld/core/e2e-helpers'
import { button } from './form-helpers'
import {
    addEvent,
    calendarBox,
    midnightOf,
    openCalendar,
    openLink,
    popover,
    refuseSubscriptions,
    seedDay,
    sidebar,
} from './helpers'

type Page = Parameters<typeof openCalendar>[0]

/** The server refuses the first call of `name`. Call it before the page loads the app. */
async function refuseFirstCall(page: Page, name: string) {
    let isRefused = false
    await page.routeWebSocket('**/ws', socket => {
        const server = socket.connectToServer()
        socket.onMessage(message => {
            const request: Record<string, unknown> = JSON.parse(String(message))
            if (isRefused || request.t !== 'call' || request.name !== name) server.send(message)
            else {
                isRefused = true
                const code = 'server_error'
                socket.send(JSON.stringify({ t: 'error', id: request.id, code, message: 'text' }))
            }
        })
    })
}

test('a personal calendar that was not made says so, with another try', async ({
    page,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    // A guest gets no calendar at the create, and one who becomes a member gets it at the first open of the page
    const { id, email, password } = await newMemberOf(server, 'guest')
    await changeRole(server, id, 'member')
    await refuseFirstCall(page, 'calendar.openCalendars')
    await loginAs(page, email, password, { startAt: server.url })
    await navigateToPackage(page, 'calendar')

    await expect(page.getByRole('alert')).toContainText('Your calendar was not made')
    await button(page, 'Try again').click()
    await expect(calendarBox(page, 'New User')).toBeVisible()
    await expect(page.getByText('Your calendar was not made')).toHaveCount(0)
})

test('a linked event that never answers ends in the error of a load', async ({
    page,
    seedClock,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    // Far from today, so no view has the event: only the link asks for it
    const day = seedDay(seedClock, 90)
    const start = midnightOf(day)
    const more = { ends: midnightOf(seedDay(seedClock, 91)), all_day: true }
    const event = await addEvent(server, 'Silent', start, more)
    await page.clock.install()
    let isAsked = () => {}
    const asked = new Promise<void>(resolve => {
        isAsked = resolve
    })
    await page.routeWebSocket('**/ws', socket => {
        const connection = socket.connectToServer()
        socket.onMessage(message => {
            const request: Record<string, unknown> = JSON.parse(String(message))
            if (request.t === 'sub' && String(message).includes(event)) isAsked()
            else connection.send(message)
        })
    })
    await openCalendar(page, { startAt: server.url })
    // An instant at midnight UTC and no date: it can be an all-day event or a timed one, so the views wait for the
    // event to know the day
    await openLink(page, { event, at: String(start) })
    await asked
    await expect(page.getByTestId('calendar-date-label')).toHaveText('')
    await page.clock.fastForward(5_000)

    await expect(page.getByText('The event of this link did not load.')).toBeVisible()
    await expect(page.getByTestId('calendar-date-label')).not.toHaveText('')
})

test('a linked event that does not load says so', async ({
    page,
    seedClock,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    const day = seedDay(seedClock)
    const event = await addEvent(server, 'Linked', Date.parse(`${day}T07:00:00Z`))
    await refuseSubscriptions(page, 'calendar/events', 'server_error')
    await openCalendar(page, { startAt: server.url })
    await openLink(page, { date: day, event })

    await expect(page.getByText('The event of this link did not load.')).toBeVisible()
    await expect(page.getByText('This event is not there, or you cannot open it.')).toHaveCount(0)
})

test('guests that do not load are not shown as no guests', async ({
    page,
    seedClock,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    const day = seedDay(seedClock)
    const event = await addEvent(server, 'Guests', Date.parse(`${day}T07:00:00Z`))
    await refuseSubscriptions(page, 'calendar/guests', 'server_error')
    await openCalendar(page, { startAt: server.url })
    await openLink(page, { date: day, event })

    const failed = 'The guests did not load.'
    await expect(popover(page).getByRole('alert')).toHaveText(failed)
    await popover(page).getByRole('button', { name: 'Edit event', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Edit Event', exact: true })).toBeVisible()
    await expect(page.getByRole('alert')).toHaveText(failed)
    await expect(page.getByText('No guests')).toHaveCount(0)
    await expect(page.getByRole('textbox', { name: 'Add guests' })).toHaveCount(0)
})

test('the people of "Add member" say when the access of each did not load', async ({
    page,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    // The app reads its own access rows too: only the read of those of Calendar is refused
    await page.routeWebSocket('**/ws', socket => {
        const connection = socket.connectToServer()
        socket.onMessage(message => {
            const request: Record<string, unknown> = JSON.parse(String(message))
            const isRefused =
                request.t === 'sub' &&
                request.collection === 'core/org_pkg_access' &&
                String(message).includes('"calendar"')
            if (!isRefused) connection.send(message)
            else {
                const code = 'server_error'
                socket.send(JSON.stringify({ t: 'error', id: request.id, code, message: 'text' }))
            }
        })
    })
    await openCalendar(page, { startAt: server.url })
    await sidebar(page).getByRole('button', { name: 'Options for Work', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Settings & sharing' }).click()
    await button(page, 'Add member').click()
    const add = page.getByRole('dialog', { name: 'Add member' })

    await expect(add.getByRole('alert')).toHaveText('The people did not load.')
    await expect(add.getByRole('radiogroup', { name: 'Person' })).toBeVisible()
})
