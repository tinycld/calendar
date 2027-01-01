// Each write of the settings that the server refuses says what happened, with no text of the server
import {
    expect,
    navigateToPackage,
    newUserId,
    TEST_COLLABORATOR_EMAIL,
    TEST_COLLABORATOR_NAME,
    TEST_USER_EMAIL,
    test,
} from '@tinycld/core/e2e-helpers'
import { button, field } from './form-helpers'
import { openCalendar, sidebar } from './helpers'

type Page = Parameters<typeof openCalendar>[0]
type Server = Parameters<Parameters<typeof test>[2]>[0]['server']

const SERVER_TEXT = 'text of the server'

const denied = (action: string) =>
    `You cannot ${action}. Your rights may have changed. Nothing changed.`

const dialog = (page: Page, name: string) => page.getByRole('dialog', { name })

/**
 * Between `start` and `stop`, each write and each call that changes a calendar gets a refusal. `hold` keeps such a call
 * with no answer until `answer`. Call it before the page loads the app.
 */
async function refusableWrites(page: Page) {
    let mode: 'send' | 'refuse' | 'hold' = 'send'
    let answer = () => {}
    await page.routeWebSocket('**/ws', socket => {
        const server = socket.connectToServer()
        socket.onMessage(message => {
            const request: Record<string, unknown> = JSON.parse(String(message))
            const isWrite =
                request.t === 'write' ||
                (request.t === 'call' && request.name !== 'calendar.openCalendars')
            if (!isWrite || mode === 'send') {
                server.send(message)
                return
            }
            const code = 'rule_denied'
            const refusal = { t: 'error', id: request.id, code, message: SERVER_TEXT }
            const send = () => socket.send(JSON.stringify(refusal))
            if (mode === 'refuse') send()
            // Only the delete is answered later: the app has other writes of its own
            else if (request.name === 'calendar.deleteCalendar') answer = send
            else server.send(message)
        })
    })
    return {
        start: () => {
            mode = 'refuse'
        },
        hold: () => {
            mode = 'hold'
        },
        answer: () => answer(),
    }
}

async function openSettings(page: Page, calendar: string) {
    await sidebar(page)
        .getByRole('button', { name: `Options for ${calendar}`, exact: true })
        .click()
    await page.getByRole('menuitem', { name: 'Settings & sharing' }).click()
    await expect(page.getByRole('heading', { name: calendar, exact: true })).toBeVisible()
}

/** A fixture: a calendar of `owner` with `member` as a manager of it. */
async function sharedCalendar(server: Server, owner: string, name: string, member: string) {
    const id = newUserId()
    const idOf = async (email: string) => (await server.signInAs(email)).id
    await server.records.create('calendar/calendars', { id, owner: await idOf(owner), name })
    await server.records.create('calendar/members', {
        calendar: id,
        user: await idOf(member),
        role: 'manager',
    })
    return id
}

async function seesRefusal(page: Page, text: string) {
    await expect(page.getByText(text)).toBeVisible()
    await expect(page.getByText(SERVER_TEXT)).toHaveCount(0)
    await button(page, 'Dismiss notification').click()
}

test('a refused change of a member and of the color says what cannot be done', async ({
    page,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    await sharedCalendar(server, TEST_USER_EMAIL, 'Mine', TEST_COLLABORATOR_EMAIL)
    await sharedCalendar(server, TEST_COLLABORATOR_EMAIL, 'Theirs', TEST_USER_EMAIL)
    const writes = await refusableWrites(page)
    await openCalendar(page, { startAt: server.url })
    await openSettings(page, 'Mine')
    writes.start()

    const access = () => button(page, `Change access of ${TEST_COLLABORATOR_NAME}`).click()
    await access()
    await page.getByRole('menuitem', { name: /^Viewer/ }).click()
    await seesRefusal(page, denied('change the access of this person'))

    await access()
    await page.getByRole('menuitem', { name: 'Remove from calendar' }).click()
    await seesRefusal(page, denied('remove this person'))

    await access()
    await page.getByRole('menuitem', { name: 'Give this calendar to…' }).click()
    await dialog(page, 'Give this calendar away?')
        .getByRole('button', { name: 'Give', exact: true })
        .click()
    await seesRefusal(page, denied('give this calendar away'))

    await button(page, 'Add member').click()
    const add = dialog(page, 'Add member')
    await add.getByRole('radio', { name: /^Admin/ }).click()
    await add.getByRole('button', { name: 'Add', exact: true }).click()
    await seesRefusal(page, denied('add this person'))
    await add.getByRole('button', { name: 'Cancel', exact: true }).click()

    // The name is typed, so the role that is lost during the save leaves the text
    await field(page, 'Name').fill('Renamed')
    await button(page, 'Save').click()
    await expect(page.getByText(denied('save this calendar'))).toBeVisible()
    await expect(page.getByText(SERVER_TEXT)).toHaveCount(0)
    await field(page, 'Name').fill('Mine')

    await openSettings(page, 'Theirs')
    await page
        .getByRole('group', { name: 'Your color', exact: true })
        .getByRole('button', { name: 'Grape', exact: true })
        .click()
    await seesRefusal(page, denied('change the color'))

    await button(page, 'Leave this calendar').click()
    await dialog(page, 'Leave this calendar?')
        .getByRole('button', { name: 'Leave', exact: true })
        .click()
    await seesRefusal(page, denied('leave this calendar'))
})

test('a delete that goes on after Close is told, and its failure names the calendar', async ({
    page,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    await sharedCalendar(server, TEST_USER_EMAIL, 'Mine', TEST_COLLABORATOR_EMAIL)
    const writes = await refusableWrites(page)
    await openCalendar(page, { startAt: server.url })
    await openSettings(page, 'Mine')

    writes.hold()
    await button(page, 'Delete calendar').click()
    const asked = dialog(page, 'Delete calendar?')
    await asked.getByRole('button', { name: 'Delete', exact: true }).click()
    await asked.getByRole('button', { name: 'Close', exact: true }).click()

    const notice = page.getByText('This calendar is being deleted.', { exact: true })
    const note = sidebar(page).getByText('This calendar is being deleted', { exact: true })
    await expect(notice).toBeVisible()
    await expect(note).toBeVisible()
    // A page that the user left and opened again says it too
    await button(page, 'Back').click()
    await openSettings(page, 'Mine')
    await expect(notice).toBeVisible()
    await button(page, 'Delete calendar').click()
    await expect(asked.getByRole('button', { name: 'Delete', exact: true })).toBeDisabled()
    await asked.getByRole('button', { name: 'Close', exact: true }).click()
    await button(page, 'Back').click()
    await navigateToPackage(page, 'calendar')

    writes.answer()
    await seesRefusal(page, `Delete of the calendar "Mine": ${denied('delete it')}`)
    await expect(note).toHaveCount(0)
})
