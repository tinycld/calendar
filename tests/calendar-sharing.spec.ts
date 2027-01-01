// The settings of a calendar and its members. A test that writes has its own server
import {
    expect,
    navigateToPackage,
    newUserId,
    PHONE,
    signInAsCollaborator,
    TEST_COLLABORATOR_NAME,
    TEST_USER_EMAIL,
    TEST_USER_NAME,
    test,
} from '@tinycld/core/e2e-helpers'
import { button, field } from './form-helpers'
import { addEvent, calendarBox, openCalendar, seedDay, sidebar } from './helpers'

type Page = Parameters<typeof openCalendar>[0]

const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true })

const memberRows = (page: Page) => page.getByTestId('calendar-member-row')

const memberRow = (page: Page, name: string) => memberRows(page).filter({ hasText: name })

const dialog = (page: Page, name: string | RegExp) => page.getByRole('dialog', { name })

const menuItem = (page: Page, name: string) => page.getByRole('menuitem', { name })

const option = (page: Page, name: string) =>
    sidebar(page).getByRole('button', { name: `Options for ${name}`, exact: true })

async function openSettings(page: Page, calendar: string) {
    await option(page, calendar).click()
    await menuItem(page, 'Settings & sharing').click()
    await expect(heading(page, calendar)).toBeVisible()
}

async function changeAccess(page: Page, person: string, item: string) {
    await button(page, `Change access of ${person}`).click()
    await menuItem(page, item).click()
}

async function addMember(page: Page, person: string, role: 'Manager' | 'Editor' | 'Viewer') {
    await button(page, 'Add member').click()
    const add = dialog(page, 'Add member')
    await add.getByRole('textbox', { name: 'Search people' }).fill(person)
    await add.getByRole('radio', { name: new RegExp(`^${person}`) }).click()
    await add.getByRole('radio', { name: role }).click()
    await add.getByRole('button', { name: 'Add', exact: true }).click()
    await expect(add).toHaveCount(0)
    await expect(memberRow(page, person)).toContainText(role)
}

/** The seeded member in a second browser, on the calendar page. */
async function collaborator(page: Page, url: string) {
    const other = await signInAsCollaborator(page, { startAt: url })
    await navigateToPackage(other.page, 'calendar')
    return other
}

test('the owner is first in the list', async ({ page }) => {
    await openCalendar(page)
    // The seeded member owns Team, and the user of the page is an editor
    await openSettings(page, 'Team')
    await expect(memberRows(page).first()).toContainText(TEST_COLLABORATOR_NAME)
    await expect(memberRows(page).first()).toContainText('Owner')
    await expect(memberRows(page).nth(1)).toContainText(TEST_USER_NAME)
    await expect(memberRows(page).nth(1)).toContainText('Editor')
    await expect(button(page, `Change access of ${TEST_COLLABORATOR_NAME}`)).toHaveCount(0)
})

test('a viewer sees no controls', async ({ page }) => {
    await openCalendar(page)
    await openSettings(page, 'Holidays')
    await expect(page.getByText('Company holidays')).toBeVisible()
    await expect(memberRow(page, TEST_USER_NAME)).toContainText('Viewer')
    await expect(page.getByRole('group', { name: 'Your color' })).toBeVisible()
    await expect(button(page, 'Leave this calendar')).toBeVisible()
    await expect(field(page, 'Name')).toHaveCount(0)
    await expect(button(page, 'Save')).toHaveCount(0)
    await expect(button(page, 'Add member')).toHaveCount(0)
    await expect(button(page, 'Delete calendar')).toHaveCount(0)
    await expect(page.getByRole('button', { name: /^Change access of / })).toHaveCount(0)
})

test('the owner adds a member, who sees the calendar', async ({ page, startSecondServer }) => {
    const server = await startSecondServer()
    await openCalendar(page, { startAt: server.url })
    const other = await collaborator(page, server.url)
    try {
        await expect(calendarBox(other.page, 'Work')).toHaveCount(0)
        await openSettings(page, 'Work')
        await button(page, 'Add member').click()
        const add = dialog(page, 'Add member')
        await expect(add.getByRole('textbox', { name: 'Search people' })).toBeFocused()
        await expect(add.getByText('Can see all events', { exact: false })).toBeVisible()
        // The owner and a member are not offered
        await expect(
            add.getByRole('radio', { name: new RegExp(`^${TEST_USER_NAME}`) })
        ).toHaveCount(0)
        await add.getByRole('button', { name: 'Add', exact: true }).click()
        await expect(add.getByText('Choose a person')).toBeVisible()
        await page.keyboard.press('Escape')

        await addMember(page, TEST_COLLABORATOR_NAME, 'Viewer')
        await expect(calendarBox(other.page, 'Work')).toBeVisible()
    } finally {
        await other.close()
    }
})

test('a change of the role takes effect at once in an open page of the member', async ({
    page,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    await openCalendar(page, { startAt: server.url })
    await openSettings(page, 'Work')
    await addMember(page, TEST_COLLABORATOR_NAME, 'Viewer')
    const other = await collaborator(page, server.url)
    try {
        await openSettings(other.page, 'Work')
        await expect(field(other.page, 'Name')).toHaveCount(0)
        await changeAccess(page, TEST_COLLABORATOR_NAME, 'Manager')
        await expect(field(other.page, 'Name')).toHaveValue('Work')
        await expect(button(other.page, 'Add member')).toBeVisible()
        await expect(button(other.page, 'Delete calendar')).toHaveCount(0)
        await expect(button(other.page, `Change access of ${TEST_COLLABORATOR_NAME}`)).toHaveCount(
            0
        )

        await changeAccess(page, TEST_COLLABORATOR_NAME, 'Remove from calendar')
        await expect(
            other.page.getByText('This calendar is not there any more, or you cannot open it.')
        ).toBeVisible()
        await expect(calendarBox(other.page, 'Work')).toHaveCount(0)
    } finally {
        await other.close()
    }
})

test('the owner gives the calendar away', async ({ page, startSecondServer }) => {
    const server = await startSecondServer()
    await openCalendar(page, { startAt: server.url })
    await openSettings(page, 'Work')
    await addMember(page, TEST_COLLABORATOR_NAME, 'Editor')
    await changeAccess(page, TEST_COLLABORATOR_NAME, 'Give this calendar to…')
    const give = dialog(page, 'Give this calendar away?')
    await expect(give).toContainText(TEST_COLLABORATOR_NAME)
    await expect(give).toContainText('You become a manager')
    await give.getByRole('button', { name: 'Give', exact: true }).click()

    await expect(memberRows(page).first()).toContainText(TEST_COLLABORATOR_NAME)
    await expect(memberRows(page).first()).toContainText('Owner')
    await expect(memberRow(page, TEST_USER_NAME)).toContainText('Manager')
    await expect(button(page, 'Delete calendar')).toHaveCount(0)
    await expect(button(page, 'Leave this calendar')).toBeVisible()
})

test('a member leaves', async ({ page, startSecondServer }) => {
    const server = await startSecondServer()
    await openCalendar(page, { startAt: server.url })
    await openSettings(page, 'Team')
    await button(page, 'Leave this calendar').click()
    await dialog(page, 'Leave this calendar?')
        .getByRole('button', { name: 'Leave', exact: true })
        .click()
    await expect(page.getByTestId('calendar-date-label')).toBeVisible()
    await expect(calendarBox(page, 'Work')).toBeVisible()
    await expect(calendarBox(page, 'Team')).toHaveCount(0)
})

test('the owner renames the calendar', async ({ page, startSecondServer }) => {
    const server = await startSecondServer()
    await openCalendar(page, { startAt: server.url })
    await openSettings(page, 'Work')
    await expect(field(page, 'Name')).toBeFocused()
    await expect(button(page, 'Save')).toBeDisabled()
    await field(page, 'Name').fill('')
    await page.keyboard.press('ControlOrMeta+Enter')
    await expect(page.getByText('Enter a name')).toBeVisible()
    await field(page, 'Name').fill('Office')
    await field(page, 'Description').fill('Where we work')
    await page.keyboard.press('ControlOrMeta+Enter')
    await expect(calendarBox(page, 'Office')).toBeVisible()
    await expect(heading(page, 'Office')).toBeVisible()
    await expect(button(page, 'Save')).toBeDisabled()
})

test('a changed form asks before a leave', async ({ page, startSecondServer }) => {
    const server = await startSecondServer()
    await openCalendar(page, { startAt: server.url })
    await openSettings(page, 'Work')
    await field(page, 'Name').fill('Not saved')
    await button(page, 'Back').click()
    const leave = dialog(page, 'Leave without saving?')
    await leave.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(field(page, 'Name')).toHaveValue('Not saved')
    await button(page, 'Back').click()
    await leave.getByRole('button', { name: 'Leave', exact: true }).click()
    await expect(calendarBox(page, 'Work')).toBeVisible()
    await expect(page.getByTestId('calendar-date-label')).toBeVisible()
})

test('the owner deletes a small calendar', async ({ page, seedClock, startSecondServer }) => {
    const server = await startSecondServer()
    const start = Date.parse(`${seedDay(seedClock)}T07:00:00Z`)
    await addEvent(server, 'Short lived', start)
    await openCalendar(page, { startAt: server.url })
    await openSettings(page, 'Short lived')
    await field(page, 'Name').fill('Short lived, changed')
    await button(page, 'Delete calendar').click()
    const remove = dialog(page, 'Delete calendar?')
    await expect(remove).toContainText('"Short lived" and its 1 event')
    await remove.getByRole('button', { name: 'Delete', exact: true }).click()
    // No question about the changed form: its calendar is gone
    await expect(page.getByTestId('calendar-date-label')).toBeVisible()
    await expect(calendarBox(page, 'Short lived')).toHaveCount(0)
    await expect(calendarBox(page, 'Work')).toBeVisible()
})

test('a calendar that is being deleted says so and has no controls', async ({
    page,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    const owner = (await server.signInAs(TEST_USER_EMAIL)).id
    // A fixture: the state of a large calendar while the job of the server deletes its events
    const id = newUserId()
    await server.records.create('calendar/calendars', { id, owner, name: 'Large' })
    await openCalendar(page, { startAt: server.url })
    await openSettings(page, 'Large')
    await field(page, 'Name').waitFor()
    await server.records.update('calendar/calendars', id, { is_deleting: true })

    await expect(page.getByRole('alert')).toContainText('This calendar is being deleted')
    await expect(field(page, 'Name')).toHaveCount(0)
    await expect(button(page, 'Save')).toHaveCount(0)
    await expect(button(page, 'Add member')).toHaveCount(0)
    await expect(button(page, 'Delete calendar')).toHaveCount(0)
    await expect(sidebar(page).getByText('This calendar is being deleted')).toBeVisible()
})

test('on a phone the owner shares a calendar', async ({ page, startSecondServer }) => {
    const server = await startSecondServer()
    await openCalendar(page, { startAt: server.url })
    await page.setViewportSize(PHONE)
    await button(page, 'Open sidebar').click()
    await openSettings(page, 'Work')
    await addMember(page, TEST_COLLABORATOR_NAME, 'Editor')
    await changeAccess(page, TEST_COLLABORATOR_NAME, 'Viewer')
    await expect(memberRow(page, TEST_COLLABORATOR_NAME)).toContainText('Viewer')
})
