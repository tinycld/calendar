// Guests and answers, and who can change an event. Each test writes, so each one has its own server
import {
    expect,
    holdWrites,
    loginAs,
    navigateToPackage,
    PHONE,
    signInAsCollaborator,
    TEST_COLLABORATOR_EMAIL,
    TEST_COLLABORATOR_NAME,
    TEST_USER_EMAIL,
    TEST_USER_NAME,
    TEST_USER_PASSWORD,
    test,
    watchSaves,
} from '@tinycld/core/e2e-helpers'
import { SEED_ZONE } from '../shared/seed-data'
import {
    addGuest,
    answer,
    button,
    field,
    fillTimes,
    guestRow,
    heading,
    newEvent,
    openEvent,
    saveForm,
    showView,
} from './form-helpers'
import { blocks, openCalendar, openLink, popover, seedDay } from './helpers'

test.use({ timezoneId: SEED_ZONE })

type Page = Parameters<typeof openCalendar>[0]

const STRANGER = 'stranger@example.com'

const row = (page: Page, title: string) =>
    page.getByTestId(/^calendar-event-/).filter({ hasText: title })

async function openRow(page: Page, title: string) {
    await row(page, title).click()
    await expect(popover(page).getByText(title, { exact: true })).toBeVisible()
}

const addCollaborator = async (page: Page) => {
    await field(page, 'Add guests').fill('Collaborator')
    await button(page, `Invite ${TEST_COLLABORATOR_NAME}`).click()
    await expect(guestRow(page, TEST_COLLABORATOR_EMAIL)).toBeVisible()
}

/** Today's event of the owner of the seed with the seeded member as a guest, in their own calendar. */
async function inviteCollaborator(page: Page, title: string, day: string) {
    await newEvent(page)
    await field(page, 'Title').fill(title)
    await fillTimes(page, day, '07:00', '08:00')
    await addCollaborator(page)
    await saveForm(page)
}

const status = (page: Page, email: string, label: string) =>
    popover(page).getByLabel(`${email}: ${label}`)

async function expectNoEditActions(page: Page) {
    await expect(popover(page).getByRole('button', { name: 'Edit event' })).toHaveCount(0)
    await expect(popover(page).getByRole('button', { name: 'Delete event' })).toHaveCount(0)
}

test('the organizer adds guests by address and from people, and removes one', async ({
    page,
    seedClock,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    await openCalendar(page, { startAt: server.url })
    await showView(page, 'Schedule')
    await newEvent(page)
    await field(page, 'Title').fill('Planning')
    await fillTimes(page, seedDay(seedClock), '07:00', '08:00')

    await field(page, 'Add guests').fill('not-an-email')
    await field(page, 'Add guests').press('Enter')
    await expect(page.getByText('Enter a valid email address')).toBeVisible()
    // The error is below the field, and the button stays beside the field
    const middle = async (target: ReturnType<typeof field>) => {
        const box = await target.boundingBox()
        return box ? Math.round(box.y + box.height / 2) : 0
    }
    expect(await middle(button(page, 'Add'))).toBe(await middle(field(page, 'Add guests')))
    await addGuest(page, STRANGER)
    // A name that is not finished is not an error
    await field(page, 'Add guests').fill('Collab')
    await expect(button(page, `Invite ${TEST_COLLABORATOR_NAME}`)).toBeVisible()
    await expect(page.getByText('Enter a valid email address')).toHaveCount(0)
    await addCollaborator(page)
    // The same address two times is refused, in each case
    await field(page, 'Add guests').fill(STRANGER.toUpperCase())
    await field(page, 'Add guests').press('Enter')
    await expect(page.getByText('Already on the guest list')).toBeVisible()
    await field(page, 'Add guests').fill('')
    await saveForm(page)

    await openRow(page, 'Planning')
    await expect(status(page, STRANGER, 'Awaiting')).toBeVisible()
    await expect(status(page, TEST_COLLABORATOR_EMAIL, 'Awaiting')).toBeVisible()
    // For a screen reader: the name, the address and the answer
    const named = `${TEST_COLLABORATOR_NAME}, ${TEST_COLLABORATOR_EMAIL}: Awaiting`
    await expect(popover(page).getByRole('group', { name: named, exact: true })).toBeVisible()
    // The organizer is not on the list, so they get no answer buttons
    await expect(popover(page).getByTestId('event-rsvp')).toHaveCount(0)

    await popover(page).getByRole('button', { name: 'Edit event', exact: true }).click()
    await expect(heading(page, 'Edit Event')).toBeVisible()
    await expect(guestRow(page, STRANGER)).toBeVisible()
    await button(page, `Remove ${STRANGER}`).click()
    await expect(guestRow(page, STRANGER)).toHaveCount(0)
    await saveForm(page, 'Edit Event')

    await openRow(page, 'Planning')
    await expect(popover(page).getByText('Guests (1)')).toBeVisible()
    await expect(guestRow(page, STRANGER)).toHaveCount(0)
    await expect(guestRow(page, TEST_COLLABORATOR_EMAIL)).toBeVisible()
})

async function editEvent(page: Page, title: string) {
    await openRow(page, title)
    await popover(page).getByRole('button', { name: 'Edit event', exact: true }).click()
    await expect(heading(page, 'Edit Event')).toBeVisible()
}

test('a guest is removed and added again in one save', async ({
    page,
    seedClock,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    await openCalendar(page, { startAt: server.url })
    await showView(page, 'Schedule')
    await newEvent(page)
    await field(page, 'Title').fill('Again')
    await fillTimes(page, seedDay(seedClock), '07:00', '08:00')
    await addCollaborator(page)
    await addGuest(page, STRANGER)
    await saveForm(page)

    await editEvent(page, 'Again')
    await button(page, `Remove ${STRANGER}`).click()
    await addGuest(page, STRANGER)
    // From a person of the directory to a typed address. The button names the person
    await button(page, `Remove ${TEST_COLLABORATOR_NAME}`).click()
    await addGuest(page, TEST_COLLABORATOR_EMAIL)
    await saveForm(page, 'Edit Event')

    await openRow(page, 'Again')
    await expect(popover(page).getByText('Guests (2)')).toBeVisible()
})

test('a second save after a lost answer adds no guest two times', async ({
    page,
    seedClock,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    const held = await holdWrites(page)
    await openCalendar(page, { startAt: server.url })
    await showView(page, 'Schedule')
    await newEvent(page)
    await field(page, 'Title').fill('Once more')
    await fillTimes(page, seedDay(seedClock), '07:00', '08:00')
    await saveForm(page)

    await editEvent(page, 'Once more')
    await addGuest(page, STRANGER)
    held.start()
    await button(page, 'Save').click()
    await held.loseAnswer()
    held.stop()
    await expect(heading(page, 'Edit Event')).toBeVisible()
    // The row that the server stored comes back, and it is the one of the form
    await expect(guestRow(page, STRANGER).getByText('Awaiting')).toBeVisible()
    await expect(guestRow(page, STRANGER)).toHaveCount(1)
    await saveForm(page, 'Edit Event')

    await openRow(page, 'Once more')
    await expect(popover(page).getByText('Guests (1)')).toBeVisible()
})

test('Save takes a guest who is typed and not added, or says why not', async ({
    page,
    seedClock,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    const saves = watchSaves(page)
    await openCalendar(page, { startAt: server.url })
    await showView(page, 'Schedule')
    await newEvent(page)
    await field(page, 'Title').fill('Typed only')
    await fillTimes(page, seedDay(seedClock), '07:00', '08:00')
    await field(page, 'Add guests').fill('not-an-email')
    await button(page, 'Save').click()
    await expect(page.getByText('Enter a valid email address')).toBeVisible()
    await expect(heading(page, 'New Event')).toBeVisible()
    expect(saves.filter(save => save.includes('calendar/events'))).toEqual([])

    await field(page, 'Add guests').fill(STRANGER)
    await saveForm(page)
    await editEvent(page, 'Typed only')
    await expect(guestRow(page, STRANGER)).toBeVisible()
    // Also with no other change of the form
    await field(page, 'Add guests').fill('second@example.com')
    await saveForm(page, 'Edit Event')

    await openRow(page, 'Typed only')
    await expect(popover(page).getByText('Guests (2)')).toBeVisible()
})

test('the keys of the details answer an invitation', async ({
    page,
    seedClock,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    await openCalendar(page, { startAt: server.url })
    await showView(page, 'Schedule')
    await inviteCollaborator(page, 'By keys', seedDay(seedClock))

    const invitee = await signInAsCollaborator(page, { startAt: server.url })
    try {
        await navigateToPackage(invitee.page, 'calendar')
        await showView(invitee.page, 'Schedule')
        await openRow(invitee.page, 'By keys')
        const choice = (name: string) =>
            popover(invitee.page).getByTestId('event-rsvp').getByRole('radio', { name })
        for (const [key, name] of [
            ['y', 'Yes'],
            ['n', 'No'],
            ['m', 'Maybe'],
        ] as const) {
            await invitee.page.keyboard.press(key)
            await expect(choice(name)).toBeChecked()
        }
    } finally {
        await invitee.close()
    }
})

test('an invited non-member sees the event under Invitations and answers it', async ({
    page,
    seedClock,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    await openCalendar(page, { startAt: server.url })
    await showView(page, 'Schedule')
    await inviteCollaborator(page, 'Answer me', seedDay(seedClock))
    await openRow(page, 'Answer me')

    const invitee = await signInAsCollaborator(page, { startAt: server.url })
    try {
        await navigateToPackage(invitee.page, 'calendar')
        await showView(invitee.page, 'Schedule')
        await expect(invitee.page.getByTestId('calendar-invitations-toggle')).toBeVisible()
        await openRow(invitee.page, 'Answer me')
        await expect(popover(invitee.page).getByText('Invitations', { exact: true })).toBeVisible()
        await expectNoEditActions(invitee.page)

        await answer(invitee.page, 'Yes')
        // The open popover of the organizer follows the answer
        await expect(status(page, TEST_COLLABORATOR_EMAIL, 'Yes')).toBeVisible()
        await answer(invitee.page, 'Maybe')
        await expect(status(page, TEST_COLLABORATOR_EMAIL, 'Maybe')).toBeVisible()

        await invitee.page.keyboard.press('Escape')
        await invitee.page.getByTestId('calendar-invitations-toggle').click()
        await expect(row(invitee.page, 'Answer me')).toHaveCount(0)
    } finally {
        await invitee.close()
    }
})

test('a viewer who is invited answers, but cannot edit, delete or pick the calendar', async ({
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
        await field(owner.page, 'Title').fill('Holiday party')
        await fillTimes(owner.page, seedDay(seedClock), '07:00', '08:00')
        await owner.page.getByRole('radio', { name: 'Holidays', exact: true }).click()
        // From the persons: that names the account. A typed address is linked only when it is verified
        await field(owner.page, 'Add guests').fill(TEST_USER_EMAIL)
        await button(owner.page, `Invite ${TEST_USER_NAME}`).click()
        await saveForm(owner.page)
        await openEvent(owner.page, 'Holiday party')

        await loginAs(page, TEST_USER_EMAIL, TEST_USER_PASSWORD, { startAt: server.url })
        await navigateToPackage(page, 'calendar')
        await showView(page, 'Day')
        await openEvent(page, 'Holiday party')
        // With the calendar that is shared, not under Invitations
        await expect(popover(page).getByText('Holidays', { exact: true })).toBeVisible()
        await expectNoEditActions(page)
        await answer(page, 'Yes')
        await expect(status(owner.page, TEST_USER_EMAIL, 'Yes')).toBeVisible()
        await page.keyboard.press('Escape')
        await expect(blocks(page, 'Holiday party').getByTestId(/^event-resize-/)).toHaveCount(0)

        await newEvent(page)
        const picker = page.getByRole('radiogroup', { name: 'Calendar' })
        await expect(picker.getByRole('radio', { name: 'Work', exact: true })).toBeVisible()
        await expect(picker.getByRole('radio', { name: 'Holidays', exact: true })).toHaveCount(0)
    } finally {
        await owner.close()
    }
})

test('on a phone the organizer invites with the FAB, and the guest answers No', async ({
    page,
    seedClock,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    await openCalendar(page, { startAt: server.url })
    await showView(page, 'Schedule')
    await page.setViewportSize(PHONE)
    await button(page, 'Create event').click()
    await expect(heading(page, 'New Event')).toBeVisible()
    await field(page, 'Title').fill('By phone')
    await fillTimes(page, seedDay(seedClock), '07:00', '08:00')
    await addCollaborator(page)
    await saveForm(page)

    const invitee = await signInAsCollaborator(page, { startAt: server.url })
    try {
        await navigateToPackage(invitee.page, 'calendar')
        await showView(invitee.page, 'Schedule')
        await invitee.page.setViewportSize(PHONE)
        await openRow(invitee.page, 'By phone')
        await expectNoEditActions(invitee.page)
        await answer(invitee.page, 'No')
        await expect(status(invitee.page, TEST_COLLABORATOR_EMAIL, 'No')).toBeVisible()
    } finally {
        await invitee.close()
    }

    await openRow(page, 'By phone')
    await expect(status(page, TEST_COLLABORATOR_EMAIL, 'No')).toBeVisible()
})

test('a link of a notification opens the event for an invited non-member', async ({
    page,
    seedClock,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    await openCalendar(page, { startAt: server.url })
    await showView(page, 'Schedule')
    await inviteCollaborator(page, 'From a link', seedDay(seedClock))
    const testId = await row(page, 'From a link').getAttribute('data-testid')
    const event = testId?.replace('calendar-event-', '') ?? ''

    const invitee = await signInAsCollaborator(page, { startAt: server.url })
    try {
        await navigateToPackage(invitee.page, 'calendar')
        await openLink(invitee.page, { date: seedDay(seedClock), event })
        await expect(popover(invitee.page).getByText('From a link', { exact: true })).toBeVisible()
        await expect(popover(invitee.page).getByText('Invitations', { exact: true })).toBeVisible()
        await answer(invitee.page, 'Yes')
        // The close takes the event out of the address, so a load does not open it again
        await invitee.page.keyboard.press('Escape')
        await expect(popover(invitee.page)).toHaveCount(0)
        // the address is the subject: the event of the link must leave it
        await expect(invitee.page).not.toHaveURL(/[?&]event=/)
    } finally {
        await invitee.close()
    }
})
