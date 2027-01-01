// The reminders of a page that is open. The browser of the test shows no notification of the system, so a fake
// takes its place, and the clock of the page goes forward to the reminder. Each test has its own users, so no other
// event gives a notification.
import { randomUUID } from 'node:crypto'
import { expect, loginAs, navigateToPackage, test } from '@tinycld/core/e2e-helpers'
import { button, field, heading, saveForm } from './form-helpers'
import { dateLabel, popover, sidebar, viewButton } from './helpers'

type Page = Parameters<typeof loginAs>[0]
type Server = Parameters<Parameters<typeof test>[2]>[0]['server']
type Permission = 'default' | 'granted' | 'denied'

interface Shown {
    title: string
    body: string
    onclick: (() => void) | null
}

declare global {
    interface Window {
        shownNotifications: Shown[]
        permissionRequests: number
    }
}

const MINUTE = 60_000
const LEAD = 10
const ASK = 'Show reminders on this device'

/** A browser with this permission. A request of the page gets "granted". Call it before the page loads the app. */
async function fakeNotifications(page: Page, permission: Permission) {
    await page.addInitScript(start => {
        window.shownNotifications = []
        window.permissionRequests = 0
        class FakeNotification {
            static permission = start
            static async requestPermission() {
                window.permissionRequests += 1
                FakeNotification.permission = 'granted'
                return FakeNotification.permission
            }
            onclick: (() => void) | null = null
            onclose: (() => void) | null = null
            title: string
            body: string
            constructor(title: string, options?: { body?: string }) {
                this.title = title
                this.body = options?.body ?? ''
                window.shownNotifications.push(this)
            }
            close() {
                this.onclose?.()
            }
        }
        Object.assign(window, { Notification: FakeNotification })
    }, permission)
    await page.clock.install()
}

const shownTitles = (page: Page) =>
    page.evaluate(() => window.shownNotifications.map(({ title }) => title))

const requests = (page: Page) => page.evaluate(() => window.permissionRequests)

/** A fixture: an event whose reminder is due `minutes` from now. */
async function addDue(
    server: Server,
    calendar: string,
    title: string,
    minutes: number,
    more: { visibility?: 'private'; created_by?: string } = {}
) {
    const start = Date.now() + (minutes + LEAD) * MINUTE
    await server.records.create('calendar/events', {
        calendar,
        title,
        start,
        ends: start + 60 * MINUTE,
        reminder_minutes: LEAD,
        ical_uid: randomUUID(),
        ...more,
    })
}

async function addCalendar(server: Server, owner: string) {
    const row = await server.records.create('calendar/calendars', { owner, name: 'Reminders' })
    return String(row.id)
}

/** The calendar of a new user, with the upcoming events in a list. */
async function openSchedule(page: Page, user: { email: string; password: string }) {
    await loginAs(page, user.email, user.password)
    await navigateToPackage(page, 'calendar')
    await expect(dateLabel(page)).toBeVisible()
    await viewButton(page, 'Schedule').click()
}

const listed = (page: Page, title: string) =>
    page.getByTestId(/^calendar-event-/).filter({ hasText: title })

async function openListed(page: Page, title: string) {
    await listed(page, title).click()
    await expect(popover(page).getByText(title, { exact: true })).toBeVisible()
    return popover(page)
}

test('the permission is asked only after a press, and then the reminder comes', async ({
    page,
    server,
    newMember,
}) => {
    const user = await newMember()
    await addDue(server, await addCalendar(server, user.id), 'Stand-up', 5)
    await fakeNotifications(page, 'default')
    await openSchedule(page, user)
    await expect(listed(page, 'Stand-up')).toBeVisible()
    await sidebar(page).getByText('+ Create', { exact: true }).click()
    await expect(heading(page, 'New Event')).toBeVisible()
    await expect(button(page, ASK)).toBeVisible()
    expect(await requests(page)).toBe(0)

    await button(page, ASK).click()
    await expect(button(page, ASK)).toHaveCount(0)
    expect(await requests(page)).toBe(1)
    await button(page, 'Back').click()
    await expect(listed(page, 'Stand-up')).toBeVisible()

    await page.clock.fastForward('06:00')
    await expect.poll(() => shownTitles(page)).toEqual(['Stand-up'])
})

test('a browser that blocks notifications gets words and no button', async ({
    page,
    newMember,
}) => {
    const user = await newMember()
    await fakeNotifications(page, 'denied')
    await openSchedule(page, user)
    await sidebar(page).getByText('+ Create', { exact: true }).click()
    await expect(page.getByText('This browser blocks notifications')).toBeVisible()
    await expect(button(page, ASK)).toHaveCount(0)
})

test('one notification comes at the time, and a press opens the event', async ({
    page,
    server,
    newMember,
}) => {
    const user = await newMember()
    await addDue(server, await addCalendar(server, user.id), 'Review', 5)
    await fakeNotifications(page, 'granted')
    await openSchedule(page, user)
    await expect(listed(page, 'Review')).toBeVisible()
    await expect(button(page, ASK)).toHaveCount(0)
    expect(await shownTitles(page)).toEqual([])

    await page.clock.fastForward('06:00')
    await expect.poll(() => shownTitles(page)).toEqual(['Review'])
    expect(await page.evaluate(() => window.shownNotifications[0].body)).toBe(
        `Starts in ${LEAD} minutes`
    )
    await page.clock.fastForward('20:00')
    expect(await shownTitles(page)).toEqual(['Review'])

    await page.evaluate(() => window.shownNotifications[0].onclick?.())
    await expect(popover(page).getByText('Review', { exact: true })).toBeVisible()
})

test('a moved and a deleted event give no notification', async ({ page, server, newMember }) => {
    const user = await newMember()
    const calendar = await addCalendar(server, user.id)
    await addDue(server, calendar, 'Moves', 5)
    await addDue(server, calendar, 'Goes', 6)
    // Proves that the time of the other two passed
    await addDue(server, calendar, 'Stays', 12)
    await fakeNotifications(page, 'granted')
    await openSchedule(page, user)
    await expect(listed(page, 'Stays')).toBeVisible()

    const moved = await openListed(page, 'Moves')
    await moved.getByRole('button', { name: 'Edit event', exact: true }).click()
    await expect(heading(page, 'Edit Event')).toBeVisible()
    const later = new Date(Date.now() + 3 * 86_400_000).toLocaleDateString('en-CA')
    await field(page, 'Start date').fill(later)
    await field(page, 'End date').fill(later)
    await saveForm(page, 'Edit Event')

    const gone = await openListed(page, 'Goes')
    await gone.getByRole('button', { name: 'Delete event', exact: true }).click()
    await page
        .getByRole('dialog', { name: 'Delete event?' })
        .getByRole('button', { name: 'Delete', exact: true })
        .click()
    await expect(listed(page, 'Goes')).toHaveCount(0)

    await page.clock.fastForward('15:00')
    await expect.poll(() => shownTitles(page)).toEqual(['Stays'])
})

test('a viewer gets no notification of a private event', async ({ page, server, newMember }) => {
    const owner = await newMember()
    const viewer = await newMember()
    const calendar = await addCalendar(server, owner.id)
    await server.records.create('calendar/members', {
        calendar,
        user: viewer.id,
        role: 'viewer',
    })
    await addDue(server, calendar, 'Salary', 5, { visibility: 'private', created_by: owner.id })
    await addDue(server, calendar, 'Open to all', 8)
    await fakeNotifications(page, 'granted')
    await openSchedule(page, viewer)
    await expect(listed(page, 'Busy')).toBeVisible()
    await expect(listed(page, 'Open to all')).toBeVisible()

    await page.clock.fastForward('10:00')
    await expect.poll(() => shownTitles(page)).toEqual(['Open to all'])
})
