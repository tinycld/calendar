// Each test that writes has its own server: the specs of a worker share the first one
import {
    expect,
    holdWrites,
    loginAs,
    navigateToPackage,
    setPackageAccess,
    signInAsCollaborator,
    TEST_USER_EMAIL,
    TEST_USER_PASSWORD,
    test,
    watchSaves,
} from '@tinycld/core/e2e-helpers'
import { SEED_ZONE } from '../shared/seed-data'
import {
    button,
    chooseRepeat,
    field,
    fillTimes,
    heading,
    makeEvent,
    newEvent,
    openEvent,
    resizeHandle,
    saveForm,
    showView,
} from './form-helpers'
import { blocks, dateLabel, openCalendar, popover, seedDay } from './helpers'

test.use({ timezoneId: SEED_ZONE })

const TIMES = /7:00\s*AM\s*–\s*8:00\s*AM/

test('the new event form can be filled, and the title has the focus', async ({ page }) => {
    await openCalendar(page)
    await newEvent(page)
    await expect(field(page, 'Title')).toBeFocused()
    await field(page, 'Title').fill('A title')
    await expect(field(page, 'Title')).toHaveValue('A title')
    await expect(button(page, 'Save')).toBeEnabled()
})

test('the form saves nothing with no title or an end before the start', async ({
    page,
    seedClock,
}) => {
    const saves = watchSaves(page)
    await openCalendar(page)
    await newEvent(page)
    await fillTimes(page, seedDay(seedClock), '09:00', '08:00')
    await button(page, 'Save').click()
    await expect(page.getByText('Title is required').first()).toBeVisible()
    await expect(page.getByText('End must be after start').first()).toBeVisible()
    await expect(heading(page, 'New Event')).toBeVisible()
    expect(saves.filter(save => save.includes('calendar/events'))).toEqual([])
})

test('an event is made with the keys, changed and deleted', async ({
    page,
    seedClock,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    const saves = watchSaves(page)
    await openCalendar(page, { startAt: server.url })
    await showView(page, 'Day')
    await newEvent(page)
    await field(page, 'Title').fill('Budget talk')
    await fillTimes(page, seedDay(seedClock), '07:00', '08:00')
    await field(page, 'Location').fill('Room 4')
    await field(page, 'Description').press('ControlOrMeta+Enter')
    await expect(heading(page, 'New Event')).toHaveCount(0)

    await openEvent(page, 'Budget talk')
    await expect(popover(page).getByText(TIMES)).toBeVisible()
    await expect(popover(page).getByText('Room 4', { exact: true })).toBeVisible()
    await popover(page).getByRole('button', { name: 'Edit event', exact: true }).click()
    await expect(heading(page, 'Edit Event')).toBeVisible()
    await expect(field(page, 'Title')).toHaveValue('Budget talk')
    await expect(field(page, 'Start time')).toHaveValue('07:00')
    const before = saves.length
    await field(page, 'Title').fill('Budget review')
    await saveForm(page, 'Edit Event')
    await expect(blocks(page, 'Budget review')).toHaveCount(1)
    // Only the changed field goes to the server
    const edit = saves.slice(before).join()
    expect(edit).toContain('Budget review')
    expect(edit).not.toMatch(/"(start|ends|location|calendar)"/)

    await openEvent(page, 'Budget review')
    await popover(page).getByRole('button', { name: 'Delete event', exact: true }).click()
    const confirm = page.getByRole('dialog', { name: 'Delete event?' })
    await confirm.getByRole('button', { name: 'Delete', exact: true }).click()
    await expect(blocks(page, 'Budget review')).toHaveCount(0)
})

test('a repeated event shows on each day, and its delete names the series', async ({
    page,
    seedClock,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    await openCalendar(page, { startAt: server.url })
    await showView(page, 'Day')
    await newEvent(page)
    await field(page, 'Title').fill('Stretch')
    await fillTimes(page, seedDay(seedClock), '07:00', '08:00')
    await chooseRepeat(page, 'Daily')
    await saveForm(page)

    await expect(blocks(page, 'Stretch')).toHaveCount(1)
    await button(page, 'Next').click()
    await expect(blocks(page, 'Stretch')).toHaveCount(1)

    await openEvent(page, 'Stretch')
    await popover(page).getByRole('button', { name: 'Delete event', exact: true }).click()
    const confirm = page.getByRole('dialog', { name: 'Delete the whole series?' })
    await expect(confirm.getByText('This event repeats.', { exact: false })).toBeVisible()
    await confirm.getByRole('button', { name: 'Delete', exact: true }).click()
    await expect(blocks(page, 'Stretch')).toHaveCount(0)
})

test('a rule of the repeat dialog stays over an edit', async ({
    page,
    seedClock,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    const saves = watchSaves(page)
    await openCalendar(page, { startAt: server.url })
    await showView(page, 'Day')
    await newEvent(page)
    await field(page, 'Title').fill('Water plants')
    await fillTimes(page, seedDay(seedClock), '07:00', '08:00')
    await chooseRepeat(page, 'Custom...')
    const dialog = page.getByRole('dialog', { name: 'Custom recurrence' })
    await field(page, 'Repeat every').fill('3')
    await dialog.getByRole('radio', { name: 'Day', exact: true }).click()
    await dialog.getByRole('button', { name: 'Done', exact: true }).click()
    await expect(button(page, 'Repeat: Every 3 days')).toBeVisible()
    await saveForm(page)

    await openEvent(page, 'Water plants')
    await popover(page).getByRole('button', { name: 'Edit event', exact: true }).click()
    await expect(button(page, 'Repeat: Every 3 days')).toBeVisible()
    const before = saves.length
    await field(page, 'Title').fill('Water all plants')
    await saveForm(page, 'Edit Event')
    expect(saves.slice(before).join()).not.toContain('recurrence')
})

test('an all-day event shows its last day, and the times stay over the switch', async ({
    page,
    seedClock,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    await openCalendar(page, { startAt: server.url })
    await showView(page, 'Day')
    await newEvent(page)
    await field(page, 'Title').fill('Fair')
    await fillTimes(page, seedDay(seedClock), '07:00', '08:00')
    const allDay = page.getByRole('switch', { name: 'All day' })
    await allDay.click()
    await expect(field(page, 'Start time')).toHaveCount(0)
    await allDay.click()
    await expect(field(page, 'Start time')).toHaveValue('07:00')
    await allDay.click()
    await field(page, 'End date').fill(seedDay(seedClock, 1))
    await saveForm(page)

    await expect(blocks(page, 'Fair')).toHaveCount(1)
    await button(page, 'Next').click()
    await openEvent(page, 'Fair')
    await popover(page).getByRole('button', { name: 'Edit event', exact: true }).click()
    await expect(field(page, 'Start date')).toHaveValue(seedDay(seedClock))
    await expect(field(page, 'End date')).toHaveValue(seedDay(seedClock, 1))
})

test('a private event shows only Busy to a viewer', async ({
    page,
    seedClock,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    // The seeded member owns Holidays, and the owner of the seed is a viewer of it
    const owner = await signInAsCollaborator(page, { startAt: server.url })
    try {
        await navigateToPackage(owner.page, 'calendar')
        await showView(owner.page, 'Day')
        await newEvent(owner.page)
        await field(owner.page, 'Title').fill('Doctor')
        await fillTimes(owner.page, seedDay(seedClock), '07:00', '08:00')
        await owner.page.getByRole('radio', { name: 'Holidays', exact: true }).click()
        await owner.page.getByRole('radio', { name: 'Private', exact: true }).click()
        await expect(
            owner.page.getByText('A viewer of the calendar sees only Busy and the time.')
        ).toBeVisible()
        await saveForm(owner.page)
        await expect(blocks(owner.page, 'Doctor')).toHaveCount(1)
    } finally {
        await owner.close()
    }

    await loginAs(page, TEST_USER_EMAIL, TEST_USER_PASSWORD, { startAt: server.url })
    await navigateToPackage(page, 'calendar')
    await showView(page, 'Day')
    await expect(blocks(page, 'Busy').filter({ hasText: /7/ }).first()).toBeVisible()
    await expect(page.getByText('Doctor')).toHaveCount(0)
})

test('a second save after a lost answer makes no second event', async ({
    page,
    seedClock,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    const held = await holdWrites(page)
    await openCalendar(page, { startAt: server.url })
    await showView(page, 'Day')
    await newEvent(page)
    await field(page, 'Title').fill('Only once')
    await fillTimes(page, seedDay(seedClock), '07:00', '08:00')
    held.start()
    await button(page, 'Save').click()
    await held.loseAnswer()
    held.stop()
    await expect(heading(page, 'New Event')).toBeVisible()
    await saveForm(page)
    await expect(blocks(page, 'Only once')).toHaveCount(1)
})

test('a save that the server cannot finish in time says so, and keeps the form', async ({
    page,
    seedClock,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    const held = await holdWrites(page)
    await openCalendar(page, { startAt: server.url })
    await showView(page, 'Day')
    await newEvent(page)
    await field(page, 'Title').fill('Too large')
    await fillTimes(page, seedDay(seedClock), '07:00', '08:00')
    held.start()
    await button(page, 'Save').click()
    await held.refuse('hook_timeout')
    held.stop()
    await expect(
        page.getByText('The server could not finish this in time. Try again. Nothing changed.')
    ).toBeVisible()
    await expect(field(page, 'Title')).toHaveValue('Too large')
    await saveForm(page)
})

test('an event that is deleted while its form is open says so', async ({
    page,
    seedClock,
    startSecondServer,
    browser,
}) => {
    const server = await startSecondServer()
    await openCalendar(page, { startAt: server.url })
    await showView(page, 'Day')
    await makeEvent(page, { title: 'Soon gone', day: seedDay(seedClock) })
    await openEvent(page, 'Soon gone')
    await popover(page).getByRole('button', { name: 'Edit event', exact: true }).click()
    await expect(field(page, 'Title')).toHaveValue('Soon gone')

    const context = await browser.newContext({ timezoneId: SEED_ZONE })
    try {
        const other = await context.newPage()
        await openCalendar(other, { startAt: server.url })
        await showView(other, 'Day')
        await openEvent(other, 'Soon gone')
        await popover(other).getByRole('button', { name: 'Delete event', exact: true }).click()
        await other
            .getByRole('dialog', { name: 'Delete event?' })
            .getByRole('button', { name: 'Delete', exact: true })
            .click()
        await expect(blocks(other, 'Soon gone')).toHaveCount(0)
    } finally {
        await context.close()
    }

    await expect(page.getByText('This event is not there any more')).toBeVisible()
    // The action of `EmptyState` of core has no role
    await page.getByText('Back to calendar', { exact: true }).click()
    await expect(dateLabel(page)).toBeVisible()
})

test('a form keeps the typed text when the right to write ends, and says why', async ({
    page,
    seedClock,
    server,
    newMember,
}) => {
    // A new member of this test only, so the server of the worker will do
    const { id, email, password } = await newMember('member')
    await loginAs(page, email, password)
    await navigateToPackage(page, 'calendar')
    await showView(page, 'Day')
    await makeEvent(page, { title: 'Mine', day: seedDay(seedClock) })
    await openEvent(page, 'Mine')
    await popover(page).getByRole('button', { name: 'Edit event', exact: true }).click()
    await field(page, 'Title').fill('Typed and kept')

    await setPackageAccess(server, id, 'calendar', 'readonly')

    await expect(page.getByText('You can view this event but not change it')).toBeVisible()
    await expect(field(page, 'Title')).toHaveValue('Typed and kept')
    await expect(button(page, 'Save')).toBeDisabled()
})

test('a typed guest who is not added keeps the edit form when the right to write ends', async ({
    page,
    seedClock,
    server,
    newMember,
}) => {
    const { id, email, password } = await newMember('member')
    await loginAs(page, email, password)
    await navigateToPackage(page, 'calendar')
    await showView(page, 'Day')
    await makeEvent(page, { title: 'Mine', day: seedDay(seedClock) })
    await openEvent(page, 'Mine')
    await popover(page).getByRole('button', { name: 'Edit event', exact: true }).click()
    await field(page, 'Add guests').fill('half@exam')

    await setPackageAccess(server, id, 'calendar', 'readonly')

    await expect(page.getByText('You can view this event but not change it')).toBeVisible()
    await expect(field(page, 'Add guests')).toHaveValue('half@exam')
})

test('a new event keeps the typed text when the right to write ends', async ({
    page,
    server,
    newMember,
}) => {
    const { id, email, password } = await newMember('member')
    await loginAs(page, email, password)
    await navigateToPackage(page, 'calendar')
    await newEvent(page)
    await field(page, 'Title').fill('Typed and kept')

    await setPackageAccess(server, id, 'calendar', 'readonly')

    await expect(page.getByText('You cannot add an event to a calendar.')).toBeVisible()
    await expect(field(page, 'Title')).toHaveValue('Typed and kept')
    await expect(button(page, 'Save')).toBeDisabled()
})

test('an event that ends at midnight has its lower edge in the day before', async ({
    page,
    seedClock,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    await openCalendar(page, { startAt: server.url })
    await showView(page, 'Day')
    await newEvent(page)
    await field(page, 'Title').fill('Until midnight')
    await fillTimes(page, seedDay(seedClock), '23:00', '00:00')
    await field(page, 'End date').fill(seedDay(seedClock, 1))
    await saveForm(page)

    await expect(resizeHandle(page, 'Until midnight')).toHaveCount(1)
})

test('leaving a changed form asks first', async ({ page }) => {
    await openCalendar(page)
    await newEvent(page)
    await field(page, 'Title').fill('Not saved')
    await button(page, 'Back').click()
    const confirm = page.getByRole('dialog', { name: 'Leave without saving?' })
    await confirm.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(field(page, 'Title')).toHaveValue('Not saved')
    await button(page, 'Back').click()
    await confirm.getByRole('button', { name: 'Leave', exact: true }).click()
    await expect(dateLabel(page)).toBeVisible()
})

test('a press on a slot opens quick create, and More options keeps the title', async ({
    page,
    seedClock,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    await openCalendar(page, { startAt: server.url })
    await showView(page, 'Day')
    const column = page.getByTestId(`day-column-${seedDay(seedClock)}`)
    const quick = page.getByRole('dialog', { name: 'New Event' })

    // 06:00 to 06:30: the grid has 60 px for each hour
    await column.click({ position: { x: 40, y: 6 * 60 + 10 } })
    await expect(field(page, 'Title')).toBeFocused()
    await expect(quick.getByText(/6:00\s*AM\s*–\s*7:00\s*AM/)).toBeVisible()
    await field(page, 'Title').fill('Quick one')
    await field(page, 'Title').press('Enter')
    await expect(quick).toHaveCount(0)
    await expect(blocks(page, 'Quick one')).toHaveCount(1)

    await column.click({ position: { x: 40, y: 4 * 60 + 40 } })
    await field(page, 'Title').fill('Carried over')
    await field(page, 'Title').press('ControlOrMeta+Shift+Enter')
    await expect(heading(page, 'New Event')).toBeVisible()
    await expect(field(page, 'Title')).toHaveValue('Carried over')
    await expect(field(page, 'Start time')).toHaveValue('04:30')
})

test('a form with a title and no calendar takes a calendar that comes later', async ({
    page,
    seedClock,
    server,
    newMember,
}) => {
    // A new member of this test only, so the server of the worker will do
    const { id: user, email, password } = await newMember('member')
    await loginAs(page, email, password)
    await navigateToPackage(page, 'calendar')
    await showView(page, 'Day')
    const column = page.getByTestId(`day-column-${seedDay(seedClock)}`)
    await column.click({ position: { x: 40, y: 6 * 60 + 10 } })
    await field(page, 'Title').fill('Waits for a calendar')
    await field(page, 'Title').press('ControlOrMeta+Shift+Enter')
    await expect(heading(page, 'New Event')).toBeVisible()

    // The form opens again, with the title of quick create, while the user can write in no calendar
    await button(page, 'Back').click()
    const confirm = page.getByRole('dialog', { name: 'Leave without saving?' })
    await confirm.getByRole('button', { name: 'Leave', exact: true }).click()
    await expect(dateLabel(page)).toBeVisible()
    const access = await server.records.create('core/org_pkg_access', {
        user,
        pkg: 'calendar',
        access: 'readonly',
    })
    await expect(page.getByText('+ Create', { exact: true })).toHaveCount(0)
    await page.goForward()
    await expect(field(page, 'Title')).toHaveValue('Waits for a calendar')
    const problem = page.getByText('You cannot add an event to a calendar.')
    await expect(problem).toBeVisible()

    await server.records.delete('core/org_pkg_access', String(access.id))
    await expect(problem).toHaveCount(0)
    await saveForm(page)
    await expect(blocks(page, 'Waits for a calendar')).toHaveCount(1)
})

test('an open page says that the access ended, and shows the calendar again with it', async ({
    page,
    seedClock,
    server,
    newMember,
}) => {
    const { id, email, password } = await newMember('member')
    await loginAs(page, email, password)
    await navigateToPackage(page, 'calendar')
    await showView(page, 'Day')
    await makeEvent(page, { title: 'Still mine', day: seedDay(seedClock) })
    await expect(blocks(page, 'Still mine')).toHaveCount(1)

    const access = await server.records.create('core/org_pkg_access', {
        user: id,
        pkg: 'calendar',
        access: 'none',
    })
    await expect(page.getByTestId('pkg-access-denied')).toContainText(
        'You do not have access to Calendar.'
    )
    await expect(dateLabel(page)).toHaveCount(0)

    await server.records.delete('core/org_pkg_access', String(access.id))
    await expect(blocks(page, 'Still mine')).toHaveCount(1)
    await expect(page.getByTestId('pkg-access-denied')).toHaveCount(0)
    await expect(page.getByText('Your calendar was not made.')).toHaveCount(0)
})

test('c opens the new event form, and ⇧C in Schedule opens quick create', async ({ page }) => {
    await openCalendar(page)
    await page.keyboard.press('c')
    await expect(heading(page, 'New Event')).toBeVisible()
    await button(page, 'Back').click()
    await expect(dateLabel(page)).toBeVisible()

    await showView(page, 'Schedule')
    await page.keyboard.press('Shift+C')
    const quick = page.getByRole('dialog', { name: 'New Event' })
    await expect(quick.getByText(/9:00\s*AM\s*–\s*10:00\s*AM/)).toBeVisible()
})
