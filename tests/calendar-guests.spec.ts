import type { Locator, Page } from '@playwright/test'
import {
    expect,
    navigateToPackage,
    signInAsCollaborator,
    TEST_COLLABORATOR_EMAIL,
    TEST_COLLABORATOR_NAME,
    test,
} from '@tinycld/core/e2e-helpers'

// Guest management, RSVP, and who may change an event, driven through the UI.
//
// Each test's organizer is core's `freshMember`: a new member with one
// personal calendar of their own, so the events made here never show on
// another spec's grid. The invitee is the seeded collaborator. The
// collaborator is never made an owner or editor of an organizer's calendar:
// an invited user answers through the RSVP route whatever their role.

const PHONE = { width: 390, height: 844 } as const

function localToday() {
    const now = new Date()
    return [
        now.getFullYear(),
        String(now.getMonth() + 1).padStart(2, '0'),
        String(now.getDate()).padStart(2, '0'),
    ].join('-')
}

function uniqueEmail(label: string) {
    return `${label}-${Date.now()}-${process.env.TEST_WORKER_INDEX ?? '0'}@example.com`
}

/** Opens the event editor for a new event: "+ Create" on desktop, the FAB on a phone. */
async function openNewEventEditor(page: Page, entry: 'desktop' | 'phone') {
    const opener =
        entry === 'desktop'
            ? page.getByText('+ Create', { exact: true })
            : page.getByLabel('Create event', { exact: true })
    await opener.click()
    await expect(page.getByText('New Event')).toBeVisible()
}

async function fillEventBasics(page: Page, title: string) {
    const today = localToday()
    await page.getByPlaceholder('Event title').fill(title)
    await page.getByPlaceholder('YYYY-MM-DD').first().fill(today)
    await page.getByPlaceholder('YYYY-MM-DD').last().fill(today)
    await page.getByPlaceholder('HH:MM').first().fill('07:00')
    await page.getByPlaceholder('HH:MM').last().fill('08:00')
}

function guestInput(page: Page) {
    return page.getByTestId('event-guest-input')
}

async function addGuestByEmail(page: Page, email: string) {
    await guestInput(page).fill(email)
    await guestInput(page).press('Enter')
    await expect(guestRow(page, email)).toBeVisible()
}

async function addCollaboratorFromSuggestions(page: Page) {
    await guestInput(page).fill('Collaborator')
    await page.getByRole('button', { name: `Invite ${TEST_COLLABORATOR_NAME}` }).click()
    await expect(guestRow(page, TEST_COLLABORATOR_EMAIL)).toBeVisible()
}

function guestRow(scope: Page | Locator, email: string) {
    return scope.getByTestId('event-guest-row').filter({ hasText: email })
}

async function saveEditor(page: Page, heading: 'New Event' | 'Edit Event') {
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByText(heading, { exact: true })).toBeHidden()
}

/** The Schedule view lists the day's events as rows, at any width. */
async function showSchedule(page: Page) {
    const scheduleButton = page.getByRole('button', { name: 'Schedule', exact: true })
    await scheduleButton.click()
    // The editor carries the current view into its return; opened before
    // Schedule view lands, it would come back to Week view.
    await expect(scheduleButton).toHaveAttribute('aria-pressed', 'true')
}

async function openEventDetail(page: Page, title: string) {
    const row = page.getByTestId(/^calendar-event-/).filter({ hasText: title })
    // One row: a save that left a second calendar screen (hidden) in the
    // stack would put the row in the page twice.
    await expect(row).toHaveCount(1)
    await row.click()
    const detail = page.getByTestId('event-detail-popover')
    await expect(detail.getByText(title, { exact: true })).toBeVisible()
    return detail
}

function calendarOptionsButton(page: Page) {
    return page
        .getByTestId('package-sidebar-mounted')
        .getByRole('button', { name: /^Options for / })
}

/** The name of the organizer's only calendar, read from its sidebar menu button. */
async function organizerCalendarName(page: Page) {
    const label = await calendarOptionsButton(page).getAttribute('aria-label')
    return (label ?? '').replace(/^Options for /, '')
}

/** Shares the organizer's only calendar with the collaborator as a viewer, from its sidebar menu. */
async function shareCalendarAsViewer(page: Page) {
    await calendarOptionsButton(page).click()
    await page.getByText('Settings & sharing', { exact: true }).click()
    await expect(page.getByText('Shared with')).toBeVisible()
    await page.getByRole('button', { name: 'Add people' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByPlaceholder('Search by name or email').fill(TEST_COLLABORATOR_EMAIL)
    await dialog.getByText('Viewer', { exact: true }).click()
    await dialog.getByRole('button', { name: 'Add', exact: true }).click()
    await expect(page.getByPlaceholder('Search by name or email')).toBeHidden()
    await expect(
        page.getByTestId(/^calendar-member-row-/).filter({ hasText: TEST_COLLABORATOR_NAME })
    ).toBeVisible()
    await page.getByRole('button', { name: 'Back to calendar' }).click()
}

/** The organizer makes today's event with the collaborator invited. */
async function inviteCollaborator(page: Page, title: string, entry: 'desktop' | 'phone') {
    if (entry === 'phone') await page.setViewportSize(PHONE)
    await openNewEventEditor(page, entry)
    await fillEventBasics(page, title)
    await addCollaboratorFromSuggestions(page)
    await saveEditor(page, 'New Event')
}

async function openCalendarAsCollaborator(page: Page, entry: 'desktop' | 'phone') {
    const session = await signInAsCollaborator(page)
    await navigateToPackage(session.page, 'calendar')
    await showSchedule(session.page)
    if (entry === 'phone') await session.page.setViewportSize(PHONE)
    return session
}

async function answer(detail: Locator, label: 'Yes' | 'No' | 'Maybe') {
    const rsvp = detail.getByTestId('event-rsvp')
    await rsvp.getByRole('radio', { name: label }).click()
    await expect(rsvp.getByRole('radio', { name: label })).toBeChecked()
}

async function expectNoEditActions(detail: Locator) {
    await expect(detail.getByLabel('Edit event', { exact: true })).toHaveCount(0)
    await expect(detail.getByLabel('Delete event', { exact: true })).toHaveCount(0)
}

test.describe('Calendar — Guests', () => {
    test('the organizer adds guests by address and from people, and removes one', async ({
        freshMember,
    }) => {
        const { page } = freshMember
        const title = `Guests ${Date.now()}`
        const stranger = uniqueEmail('guest')

        await navigateToPackage(page, 'calendar')
        await showSchedule(page)
        await openNewEventEditor(page, 'desktop')
        await fillEventBasics(page, title)

        await guestInput(page).fill('not-an-email')
        await guestInput(page).press('Enter')
        await expect(page.getByText('Enter a valid email address')).toBeVisible()

        await addGuestByEmail(page, stranger)
        await addCollaboratorFromSuggestions(page)

        // The same address twice is refused, in any case.
        await guestInput(page).fill(stranger.toUpperCase())
        await guestInput(page).press('Enter')
        await expect(page.getByText('Already on the guest list')).toBeVisible()
        await guestInput(page).fill('')

        await saveEditor(page, 'New Event')

        const detail = await openEventDetail(page, title)
        await expect(detail.getByLabel(`${stranger}: Awaiting`)).toBeVisible()
        await expect(detail.getByLabel(`${TEST_COLLABORATOR_EMAIL}: Awaiting`)).toBeVisible()

        await detail.getByLabel('Edit event', { exact: true }).click()
        await expect(page.getByText('Edit Event', { exact: true })).toBeVisible()
        await expect(guestRow(page, stranger)).toBeVisible()
        await page.getByRole('button', { name: `Remove ${stranger}` }).click()
        await expect(guestRow(page, stranger)).toHaveCount(0)
        await saveEditor(page, 'Edit Event')

        const after = await openEventDetail(page, title)
        await expect(after.getByText('Guests (1)')).toBeVisible()
        await expect(guestRow(after, stranger)).toHaveCount(0)
        await expect(guestRow(after, TEST_COLLABORATOR_EMAIL)).toBeVisible()
    })

    test('an invited non-member sees the event under Invitations and answers it', async ({
        freshMember,
    }) => {
        const { page } = freshMember
        const title = `RSVP ${Date.now()}`
        await navigateToPackage(page, 'calendar')
        await showSchedule(page)
        await inviteCollaborator(page, title, 'desktop')

        // The organizer is not on the guest list, so they get no answer buttons.
        const organizerDetail = await openEventDetail(page, title)
        await expect(organizerDetail.getByTestId('event-rsvp')).toHaveCount(0)

        const invitee = await openCalendarAsCollaborator(page, 'desktop')
        try {
            await expect(invitee.page.getByTestId('calendar-invitations-toggle')).toBeVisible()
            const detail = await openEventDetail(invitee.page, title)
            await expect(detail.getByText('Invitations', { exact: true })).toBeVisible()
            await expectNoEditActions(detail)

            await answer(detail, 'Yes')
            // The organizer's open popover follows the answer live.
            await expect(
                organizerDetail.getByLabel(`${TEST_COLLABORATOR_EMAIL}: Yes`)
            ).toBeVisible()

            await answer(detail, 'Maybe')
            await expect(
                detail.getByTestId('event-rsvp').getByRole('radio', { name: 'Yes' })
            ).not.toBeChecked()
            await expect(
                organizerDetail.getByLabel(`${TEST_COLLABORATOR_EMAIL}: Maybe`)
            ).toBeVisible()

            // Hiding Invitations takes the event off the invitee's grid.
            await invitee.page.keyboard.press('Escape')
            await invitee.page.getByTestId('calendar-invitations-toggle').click()
            await expect(
                invitee.page.getByTestId(/^calendar-event-/).filter({ hasText: title })
            ).toHaveCount(0)
            await invitee.page.getByTestId('calendar-invitations-toggle').click()
        } finally {
            await invitee.close()
        }
    })

    test('a viewer who is invited answers, but cannot edit, delete, or pick the calendar', async ({
        freshMember,
    }) => {
        const { page } = freshMember
        const title = `RSVP Viewer ${Date.now()}`
        await navigateToPackage(page, 'calendar')
        const calendarName = await organizerCalendarName(page)
        await shareCalendarAsViewer(page)
        await showSchedule(page)
        await inviteCollaborator(page, title, 'desktop')

        const organizerDetail = await openEventDetail(page, title)
        await expect(organizerDetail.getByLabel('Edit event', { exact: true })).toBeVisible()

        const invitee = await openCalendarAsCollaborator(page, 'desktop')
        try {
            const detail = await openEventDetail(invitee.page, title)
            // Shown with the shared calendar, not under Invitations.
            await expect(detail.getByText(calendarName, { exact: true })).toBeVisible()
            await expectNoEditActions(detail)

            await answer(detail, 'Yes')
            await expect(
                organizerDetail.getByLabel(`${TEST_COLLABORATOR_EMAIL}: Yes`)
            ).toBeVisible()

            // A new event can only go on a calendar the user may write to.
            await invitee.page.keyboard.press('Escape')
            await openNewEventEditor(invitee.page, 'desktop')
            const picker = invitee.page.getByRole('radiogroup', { name: 'Calendar' })
            // The collaborator's own calendar is still offered.
            await expect(picker.getByRole('radio').first()).toBeVisible()
            await expect(
                picker.getByRole('radio', { name: calendarName, exact: true })
            ).toHaveCount(0)
        } finally {
            await invitee.close()
        }
    })

    // Below the mobile breakpoint the editor opens from the floating button and
    // the event detail is a sheet rather than an anchored popover.
    test('on a phone, the organizer invites with the FAB and the guest answers No in the sheet', async ({
        freshMember,
    }) => {
        const { page } = freshMember
        const title = `RSVP Phone ${Date.now()}`
        await navigateToPackage(page, 'calendar')
        await showSchedule(page)
        await inviteCollaborator(page, title, 'phone')

        const invitee = await openCalendarAsCollaborator(page, 'phone')
        try {
            const detail = await openEventDetail(invitee.page, title)
            await expectNoEditActions(detail)
            await answer(detail, 'No')
            await expect(detail.getByLabel(`${TEST_COLLABORATOR_EMAIL}: No`)).toBeVisible()
        } finally {
            await invitee.close()
        }

        const organizerDetail = await openEventDetail(page, title)
        await expect(organizerDetail.getByLabel(`${TEST_COLLABORATOR_EMAIL}: No`)).toBeVisible()
    })

    // A notification links to /a/calendar?date=…&event=<id>. The link is opened
    // by URL on purpose: following it from outside the app is the feature.
    test('a notification link opens the event on its date for an invited non-member', async ({
        freshMember,
    }) => {
        const { page } = freshMember
        const title = `RSVP Link ${Date.now()}`
        await navigateToPackage(page, 'calendar')
        await showSchedule(page)
        await inviteCollaborator(page, title, 'desktop')

        const row = page.getByTestId(/^calendar-event-/).filter({ hasText: title })
        const eventId = (await row.getAttribute('data-testid'))?.replace('calendar-event-', '')
        const link = `/a/calendar?date=${localToday()}&event=${eventId}`

        const invitee = await signInAsCollaborator(page, { startAt: link })
        try {
            const detail = invitee.page.getByTestId('event-detail-popover')
            await expect(detail.getByText(title, { exact: true })).toBeVisible()
            await expect(detail.getByText('Invitations', { exact: true })).toBeVisible()
            await answer(detail, 'Yes')

            // Closing the popover drops the event from the URL, so a reload or
            // a shared link does not open it again.
            await invitee.page.keyboard.press('Escape')
            await expect(detail).toBeHidden()
            await expect(invitee.page).not.toHaveURL(/[?&]event=/)
        } finally {
            await invitee.close()
        }
    })
})
