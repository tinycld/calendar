// A guest of the organization with no level in Calendar uses what a member shared, with the role of that share. Each
// test has its own server. The shared calendar and its event are fixtures, written with full authority, because to
// share and to make them is not what these tests check. The last test shares by the UI
import { randomUUID } from 'node:crypto'
import {
    expect,
    loginAs,
    navigateToPackage,
    newMemberOf,
    newUserId,
    PHONE,
    signInAsCollaborator,
    TEST_COLLABORATOR_EMAIL,
    test,
    watchSaves,
} from '@tinycld/core/e2e-helpers'
import {
    addGuest,
    answer,
    button,
    drag,
    field,
    fillTimes,
    heading,
    makeEvent,
    openEvent,
    saveForm,
    showView,
} from './form-helpers'
import { blocks, calendarBox, dateLabel, openLink, popover, seedDay, sidebar } from './helpers'

type Page = Parameters<typeof loginAs>[0]
type Server = Parameters<Parameters<typeof test>[2]>[0]['server']
type Guest = Awaited<ReturnType<typeof newMemberOf>>

const HOUR = 3_600_000

/** A calendar of the seeded member that is shared with the guest, with one event at 07:00 of `day`. */
async function share(
    server: Server,
    guest: Guest,
    { role, day }: { role: 'editor' | 'viewer'; day: string }
) {
    const owner = (await server.signInAs(TEST_COLLABORATOR_EMAIL)).id
    const calendar = newUserId()
    await server.records.create('calendar/calendars', { id: calendar, owner, name: 'Shared' })
    await server.records.create('calendar/members', { calendar, user: guest.id, role })
    const start = Date.parse(`${day}T07:00:00Z`)
    const event = await server.records.create('calendar/events', {
        calendar,
        title: 'Review',
        start,
        ends: start + HOUR,
        ical_uid: randomUUID(),
    })
    return { calendar, event: String(event.id) }
}

/** Signs in and opens Calendar from the rail. */
async function signIn(page: Page, guest: Guest, url: string) {
    await loginAs(page, guest.email, guest.password, { startAt: url })
    await navigateToPackage(page, 'calendar')
    await expect(dateLabel(page)).toBeVisible()
}

const option = (page: Page, name: string) =>
    sidebar(page).getByRole('button', { name: `Options for ${name}`, exact: true })

async function openSettingsOfShared(page: Page) {
    await option(page, 'Shared').click()
    await page.getByRole('menuitem', { name: 'Settings & sharing' }).click()
    await expect(page.getByRole('heading', { name: 'Shared', exact: true })).toBeVisible()
}

const newCalendar = (page: Page) => page.getByRole('button', { name: /new calendar/i })

test('a guest who is an editor makes, moves and deletes an event, and invites', async ({
    page,
    seedClock,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    const guest = await newMemberOf(server, 'guest')
    const day = seedDay(seedClock)
    await share(server, guest, { role: 'editor', day })
    await signIn(page, guest, server.url)
    await expect(calendarBox(page, 'Shared')).toBeVisible()
    await expect(newCalendar(page)).toHaveCount(0)
    await showView(page, 'Day')

    await makeEvent(page, { title: 'By the guest', day, from: '09:00', to: '10:00' })
    await openEvent(page, 'By the guest')
    await popover(page).getByRole('button', { name: 'Edit event', exact: true }).click()
    await fillTimes(page, day, '11:00', '12:00')
    await addGuest(page, 'ann@example.test')
    await saveForm(page, 'Edit Event')

    await openEvent(page, 'By the guest')
    await expect(popover(page).getByTestId('event-guest-row')).toContainText('ann@example.test')
    await popover(page).getByRole('button', { name: 'Edit event', exact: true }).click()
    await expect(field(page, 'Start time')).toHaveValue('11:00')
    await button(page, 'Remove ann@example.test').click()
    await saveForm(page, 'Edit Event')

    await openEvent(page, 'By the guest')
    await expect(popover(page).getByTestId('event-guest-row')).toHaveCount(0)
    await popover(page).getByRole('button', { name: 'Delete event', exact: true }).click()
    await page
        .getByRole('dialog', { name: 'Delete event?' })
        .getByRole('button', { name: 'Delete', exact: true })
        .click()
    await expect(blocks(page, 'By the guest')).toHaveCount(0)
})

test('a guest who is a viewer reads, picks a color, and leaves', async ({
    page,
    seedClock,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    const guest = await newMemberOf(server, 'guest')
    await share(server, guest, { role: 'viewer', day: seedDay(seedClock) })
    await signIn(page, guest, server.url)
    await showView(page, 'Day')
    await openEvent(page, 'Review')
    await expect(button(page, 'Edit event')).toHaveCount(0)
    await expect(button(page, 'Delete event')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(popover(page)).toHaveCount(0)
    await expect(sidebar(page).getByText('+ Create', { exact: true })).toHaveCount(0)
    await page.keyboard.press('c')
    await expect(heading(page, 'New Event')).toHaveCount(0)

    await openSettingsOfShared(page)
    await expect(page.getByTestId('calendar-member-row')).toHaveCount(2)
    await expect(field(page, 'Name')).toHaveCount(0)
    await expect(button(page, 'Add member')).toHaveCount(0)
    const tomato = page
        .getByRole('group', { name: 'Your color' })
        .getByRole('button', { name: 'Tomato', exact: true })
    await tomato.click()
    await expect(tomato).toHaveAttribute('aria-pressed', 'true')
    await button(page, 'Leave this calendar').click()
    await page
        .getByRole('dialog', { name: 'Leave this calendar?' })
        .getByRole('button', { name: 'Leave', exact: true })
        .click()
    await expect(dateLabel(page)).toBeVisible()
    await expect(calendarBox(page, 'Shared')).toHaveCount(0)
})

test('a guest changes the own color from the sidebar, and it stays', async ({
    page,
    seedClock,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    const guest = await newMemberOf(server, 'guest')
    await share(server, guest, { role: 'viewer', day: seedDay(seedClock) })
    const saves = watchSaves(page)
    await signIn(page, guest, server.url)
    const tomato = page.getByRole('button', { name: 'Tomato', exact: true })
    await option(page, 'Shared').click()
    await tomato.click()
    await expect.poll(() => saves.length).toBe(1)

    // full load: the color comes from the server again
    await page.reload()
    await expect(calendarBox(page, 'Shared')).toBeVisible()
    await option(page, 'Shared').click()
    await expect(tomato).toHaveAttribute('aria-pressed', 'true')
})

for (const { role, hours, result } of [
    { role: 'viewer', hours: 0, result: 'changes nothing' },
    { role: 'editor', hours: 1, result: 'moves the event' },
] as const) {
    test(`a drag by a guest who is a ${role} ${result}`, async ({
        page,
        seedClock,
        startSecondServer,
    }) => {
        const server = await startSecondServer()
        const guest = await newMemberOf(server, 'guest')
        const day = seedDay(seedClock)
        const { event } = await share(server, guest, { role, day })
        const saves = watchSaves(page)
        await signIn(page, guest, server.url)
        await showView(page, 'Day')
        await drag(page, blocks(page, 'Review'), { dy: 60 })
        await expect.poll(() => saves.length).toBe(hours)
        await openEvent(page, 'Review')

        const stored = await server.records.get('calendar/events', event)
        expect(stored?.start).toBe(Date.parse(`${day}T07:00:00Z`) + hours * HOUR)
    })
}

test('a guest opens the link of an invitation and answers it', async ({
    page,
    seedClock,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    const guest = await newMemberOf(server, 'guest')
    const day = seedDay(seedClock)
    const { calendar, event } = await share(server, guest, { role: 'viewer', day })
    await server.records.create('calendar/guests', {
        event,
        calendar,
        email: guest.email,
        user: guest.id,
    })
    await signIn(page, guest, server.url)
    await openLink(page, { date: day, event })

    await expect(popover(page).getByText('Review', { exact: true })).toBeVisible()
    await answer(page, 'Yes')
    await expect(popover(page).getByLabel(`${guest.email}: Yes`)).toBeVisible()
})

test('on a phone a guest who is an editor makes an event', async ({
    page,
    seedClock,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    const guest = await newMemberOf(server, 'guest')
    const day = seedDay(seedClock)
    await share(server, guest, { role: 'editor', day })
    await signIn(page, guest, server.url)
    await showView(page, 'Schedule')
    await page.setViewportSize(PHONE)

    await button(page, 'Create event').click()
    await expect(heading(page, 'New Event')).toBeVisible()
    await field(page, 'Title').fill('By phone')
    await fillTimes(page, day, '09:00', '10:00')
    await saveForm(page)
    await expect(page.getByTestId(/^calendar-event-/).filter({ hasText: 'By phone' })).toBeVisible()
})

test('on a phone a guest with nothing shared sees an empty calendar', async ({
    page,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    const guest = await newMemberOf(server, 'guest')
    await signIn(page, guest, server.url)
    await expect(sidebar(page).getByText('+ Create', { exact: true })).toHaveCount(0)
    await expect(sidebar(page).getByRole('button', { name: /^Options for / })).toHaveCount(0)
    await showView(page, 'Schedule')
    await page.setViewportSize(PHONE)

    await expect(page.getByTestId('nav-more')).toBeVisible()
    await expect(page.getByText('Nothing planned').first()).toBeVisible()
    await expect(button(page, 'Create event')).toHaveCount(0)
    await expect(newCalendar(page)).toHaveCount(0)
})

test('a member shares a calendar with a guest, who can be no Manager', async ({
    page,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    const guest = await newMemberOf(server, 'guest')
    // The seeded member owns Team, and is no admin
    const owner = await signInAsCollaborator(page, { startAt: server.url })
    try {
        await navigateToPackage(owner.page, 'calendar')
        await option(owner.page, 'Team').click()
        await owner.page.getByRole('menuitem', { name: 'Settings & sharing' }).click()
        await button(owner.page, 'Add member').click()
        const add = owner.page.getByRole('dialog', { name: 'Add member' })
        const manager = add.getByRole('radio', { name: 'Manager' })
        // "Manager" from before the choice of the guest does not stay
        await manager.click()
        await add.getByRole('radio', { name: /^New User/ }).click()
        await expect(manager).toHaveCount(0)
        await expect(add.getByRole('radio', { name: 'Viewer' })).toBeChecked()
        await add.getByRole('radio', { name: 'Editor' }).click()
        await add.getByRole('button', { name: 'Add', exact: true }).click()
        await expect(add).toHaveCount(0)

        const row = owner.page.getByTestId('calendar-member-row').filter({ hasText: 'New User' })
        await expect(row).toContainText('Editor · Guest')
        await button(owner.page, 'Change access of New User').click()
        await expect(owner.page.getByRole('menuitem', { name: 'Editor' })).toBeVisible()
        await expect(owner.page.getByRole('menuitem', { name: 'Manager' })).toHaveCount(0)
    } finally {
        await owner.close()
    }

    await signIn(page, guest, server.url)
    await expect(calendarBox(page, 'Team')).toBeVisible()
    await expect(sidebar(page).getByText('+ Create', { exact: true })).toBeVisible()
})
