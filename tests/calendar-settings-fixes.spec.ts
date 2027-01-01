// The settings of a calendar: who gets access, the words for each state, and the colors. Each test that writes has
// its own server
import {
    expect,
    holdWrites,
    loginAs,
    navigateToPackage,
    newMemberOf,
    newUserId,
    signInAsCollaborator,
    TEST_COLLABORATOR_EMAIL,
    TEST_COLLABORATOR_NAME,
    TEST_USER_EMAIL,
    TEST_USER_NAME,
    test,
} from '@tinycld/core/e2e-helpers'
import { button, field } from './form-helpers'
import { openCalendar, sidebar } from './helpers'

type Page = Parameters<typeof openCalendar>[0]
type Server = Parameters<Parameters<typeof test>[2]>[0]['server']
type Role = 'manager' | 'editor' | 'viewer'

const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true })

const memberRows = (page: Page) => page.getByTestId('calendar-member-row')

const dialog = (page: Page, name: string) => page.getByRole('dialog', { name })

const color = (page: Page, group: 'Color' | 'Your color', name: string) =>
    page.getByRole('group', { name: group, exact: true }).getByRole('button', { name, exact: true })

const TIMEOUT_TEXT = 'The server could not finish this in time. Try again. Nothing changed.'

async function openSettings(page: Page, calendar: string) {
    await sidebar(page)
        .getByRole('button', { name: `Options for ${calendar}`, exact: true })
        .click()
    await page.getByRole('menuitem', { name: 'Settings & sharing' }).click()
    await expect(heading(page, calendar)).toBeVisible()
}

const idOf = async (server: Server, email: string) => (await server.signInAs(email)).id

/** A fixture: a calendar of `owner` with its members. */
async function calendarWith(
    server: Server,
    owner: string,
    name: string,
    members: [string, Role][],
    more: { is_subscribed?: boolean; color?: string } = {}
) {
    const id = newUserId()
    await server.records.create('calendar/calendars', {
        id,
        owner: await idOf(server, owner),
        name,
        ...more,
    })
    for (const [user, role] of members) {
        await server.records.create('calendar/members', { calendar: id, user, role })
    }
    return id
}

test('a person who is not on screen any more gets no access', async ({
    page,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    await openCalendar(page, { startAt: server.url })
    await openSettings(page, 'Work')
    await button(page, 'Add member').click()
    const add = dialog(page, 'Add member')
    await add.getByRole('radio', { name: new RegExp(`^${TEST_COLLABORATOR_NAME}`) }).click()
    await add.getByRole('textbox', { name: 'Search people' }).fill('admin@')
    await add.getByRole('button', { name: 'Add', exact: true }).click()
    await expect(add.getByText('Choose a person')).toBeVisible()
    await add.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(memberRows(page)).toHaveCount(1)
})

test('a guest cannot get a calendar, and a refusal to give it says why', async ({
    page,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    const guest = await newMemberOf(server, 'guest')
    const other = await idOf(server, TEST_COLLABORATOR_EMAIL)
    await calendarWith(server, TEST_USER_EMAIL, 'Handed', [
        [guest.id, 'viewer'],
        [other, 'editor'],
    ])
    await server.records.create('core/org_pkg_access', {
        user: other,
        pkg: 'calendar',
        access: 'readonly',
    })
    await openCalendar(page, { startAt: server.url })
    await openSettings(page, 'Handed')

    await button(page, 'Change access of New User').click()
    await expect(page.getByRole('menuitem', { name: 'Remove from calendar' })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'Give this calendar to…' })).toHaveCount(0)
    await page.keyboard.press('Escape')

    await button(page, `Change access of ${TEST_COLLABORATOR_NAME}`).click()
    await page.getByRole('menuitem', { name: 'Give this calendar to…' }).click()
    await dialog(page, 'Give this calendar away?')
        .getByRole('button', { name: 'Give', exact: true })
        .click()
    await expect(
        page.getByText('This person does not have full access to Calendar.', { exact: false })
    ).toBeVisible()
    await expect(memberRows(page).first()).toContainText(TEST_USER_NAME)
})

test('a member can leave a calendar that is being deleted', async ({ page, startSecondServer }) => {
    const server = await startSecondServer()
    const user = await idOf(server, TEST_USER_EMAIL)
    const id = await calendarWith(server, TEST_COLLABORATOR_EMAIL, 'Going', [[user, 'editor']])
    await server.records.update('calendar/calendars', id, { is_deleting: true })
    await openCalendar(page, { startAt: server.url })
    await openSettings(page, 'Going')
    await button(page, 'Leave this calendar').click()
    await dialog(page, 'Leave this calendar?')
        .getByRole('button', { name: 'Leave', exact: true })
        .click()
    await expect(page.getByTestId('calendar-date-label')).toBeVisible()
    await expect(sidebar(page).getByText('Going', { exact: true })).toHaveCount(0)
})

test('to leave a calendar with a changed form asks about the changes first', async ({
    page,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    const user = await idOf(server, TEST_USER_EMAIL)
    await calendarWith(server, TEST_COLLABORATOR_EMAIL, 'Managed', [[user, 'manager']])
    await openCalendar(page, { startAt: server.url })
    await openSettings(page, 'Managed')
    await field(page, 'Name').fill('Not saved')
    await button(page, 'Leave this calendar').click()
    const changes = dialog(page, 'Leave without saving?')
    await changes.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(field(page, 'Name')).toHaveValue('Not saved')
    await expect(dialog(page, 'Leave this calendar?')).toHaveCount(0)
    await button(page, 'Leave this calendar').click()
    await changes.getByRole('button', { name: 'Leave', exact: true }).click()
    await dialog(page, 'Leave this calendar?')
        .getByRole('button', { name: 'Leave', exact: true })
        .click()
    await expect(page.getByTestId('calendar-date-label')).toBeVisible()
    await expect(sidebar(page).getByText('Managed', { exact: true })).toHaveCount(0)
})

test('the delete question can be cancelled while it counts the events', async ({ page }) => {
    // The count never comes
    await page.routeWebSocket('**/ws', socket => {
        const server = socket.connectToServer()
        socket.onMessage(message => {
            const request: Record<string, unknown> = JSON.parse(String(message))
            if (request.t !== 'agg') server.send(message)
        })
    })
    await openCalendar(page)
    await openSettings(page, 'Work')
    await button(page, 'Delete calendar').click()
    const remove = dialog(page, 'Delete calendar?')
    await expect(remove.getByRole('button', { name: 'Delete', exact: true })).toBeDisabled()
    await remove.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(remove).toHaveCount(0)
})

test('the roles of a subscribed calendar say that no one adds events', async ({
    page,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    await calendarWith(server, TEST_USER_EMAIL, 'Feed', [], { is_subscribed: true })
    await openCalendar(page, { startAt: server.url })
    await openSettings(page, 'Feed')
    await button(page, 'Add member').click()
    const add = dialog(page, 'Add member')
    await expect(add.getByText('Can see all events, also private ones')).toBeVisible()
    await expect(add.getByText('Can add, change and delete events')).toHaveCount(0)
})

test('an admin gets no line about guests', async ({ page, startSecondServer }) => {
    const server = await startSecondServer()
    await newMemberOf(server, 'guest')
    await openCalendar(page, { startAt: server.url })
    await openSettings(page, 'Work')
    await button(page, 'Add member').click()
    const add = dialog(page, 'Add member')
    await expect(add.getByRole('radio', { name: /^Admin/ })).toBeVisible()
    await expect(add.getByText('Guests are not in this list', { exact: false })).toHaveCount(0)
})

test('a member who is no admin learns why guests are not offered', async ({
    page,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    await newMemberOf(server, 'guest')
    const other = await signInAsCollaborator(page, { startAt: server.url })
    try {
        await navigateToPackage(other.page, 'calendar')
        await openSettings(other.page, 'Team')
        await button(other.page, 'Add member').click()
        const add = dialog(other.page, 'Add member')
        await expect(add.getByText('Guests are not in this list', { exact: false })).toBeVisible()
        await expect(add.getByRole('radio', { name: /^New User/ })).toHaveCount(0)
    } finally {
        await other.close()
    }
})

test('a member changes the own color, which stays', async ({ page, startSecondServer }) => {
    const server = await startSecondServer()
    await openCalendar(page, { startAt: server.url })
    await openSettings(page, 'Holidays')
    await expect(color(page, 'Your color', 'Red')).toHaveAttribute('aria-pressed', 'true')
    await color(page, 'Your color', 'Tomato').click()
    await expect(color(page, 'Your color', 'Tomato')).toHaveAttribute('aria-pressed', 'true')
    await button(page, 'Back').click()
    await openSettings(page, 'Holidays')
    await expect(color(page, 'Your color', 'Tomato')).toHaveAttribute('aria-pressed', 'true')
})

test('the owner changes the color of the calendar, also from one that is not offered', async ({
    page,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    await calendarWith(server, TEST_USER_EMAIL, 'Painted', [], { color: '#123456' })
    await openCalendar(page, { startAt: server.url })
    await openSettings(page, 'Painted')
    await expect(color(page, 'Color', 'Current color')).toHaveAttribute('aria-pressed', 'true')
    await color(page, 'Color', 'Basil').click()
    await button(page, 'Save').click()
    // Save is off also while the save runs, so it does not say that the save ended
    await expect(page.getByText('Saved', { exact: true })).toBeVisible()
    await button(page, 'Back').click()
    await openSettings(page, 'Painted')
    await expect(color(page, 'Color', 'Basil')).toHaveAttribute('aria-pressed', 'true')
    await expect(color(page, 'Color', 'Current color')).toHaveCount(0)
})

test('a write of the settings that fails says so in words for the user', async ({
    page,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    const held = await holdWrites(page)
    const other = await idOf(server, TEST_COLLABORATOR_EMAIL)
    await calendarWith(server, TEST_USER_EMAIL, 'Slow', [[other, 'viewer']])
    await openCalendar(page, { startAt: server.url })
    await openSettings(page, 'Slow')

    held.start()
    await field(page, 'Name').fill('Slower')
    await button(page, 'Save').click()
    await held.refuse('hook_timeout')
    held.stop()
    await expect(page.getByText(TIMEOUT_TEXT)).toBeVisible()
    await expect(field(page, 'Name')).toHaveValue('Slower')
    await button(page, 'Save').click()
    await expect(heading(page, 'Slower')).toBeVisible()

    held.start()
    await button(page, `Change access of ${TEST_COLLABORATOR_NAME}`).click()
    await page.getByRole('menuitem', { name: 'Editor' }).click()
    await held.refuse('hook_timeout')
    held.stop()
    await expect(page.getByText(TIMEOUT_TEXT)).toBeVisible()
    await expect(memberRows(page).nth(1)).toContainText('Viewer')
})

test('"Saved" goes when another person changes the calendar', async ({
    page,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    const id = await calendarWith(server, TEST_USER_EMAIL, 'Shown', [])
    await openCalendar(page, { startAt: server.url })
    await openSettings(page, 'Shown')
    const saved = page.getByRole('status').filter({ hasText: 'Saved' })
    await field(page, 'Description').fill('Mine')
    await button(page, 'Save').click()
    await expect(saved).toBeVisible()

    await server.records.update('calendar/calendars', id, { description: 'Theirs' })
    await expect(field(page, 'Description')).toHaveValue('Theirs')
    await expect(saved).toHaveCount(0)
})

// A guest who becomes a member has no calendar until the first open of the page makes it
test('the new event page takes the personal calendar when it comes', async ({
    page,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    const { id, email, password } = await newMemberOf(server, 'guest')
    await server.records.update('users', id, { role: 'member' })
    let release = () => {}
    await page.routeWebSocket('**/ws', socket => {
        const connection = socket.connectToServer()
        socket.onMessage(message => {
            const request: Record<string, unknown> = JSON.parse(String(message))
            if (request.t === 'call' && request.name === 'calendar.openCalendars') {
                release = () => connection.send(message)
            } else connection.send(message)
        })
    })
    await loginAs(page, email, password, { startAt: server.url })
    await navigateToPackage(page, 'calendar')
    await expect(page.getByTestId('calendar-date-label')).toBeVisible()
    // With no calendar there is no button for a new event, so only the address leads to the page
    const url = new URL(page.url())
    url.pathname += '/new'
    // full load: a bookmark of the page of a new event
    await page.goto(url.toString())
    await expect(page.getByText('You cannot add an event to a calendar.')).toBeVisible()
    release()
    await field(page, 'Title').fill('First')
    await button(page, 'Save').click()
    await expect(heading(page, 'New Event')).toHaveCount(0)
})
