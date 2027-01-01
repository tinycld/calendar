import { randomUUID } from 'node:crypto'
import {
    expect,
    loginAs,
    navigateToPackage,
    TEST_USER_EMAIL,
    TEST_USER_PASSWORD,
    test,
} from '@tinycld/core/e2e-helpers'
import { SEED_ZONE } from '../shared/seed-data'
import {
    blocks,
    calendarBox,
    dateLabel,
    openCalendar,
    openLink,
    popover,
    seedDay,
    sidebar,
    viewButton,
} from './helpers'

const HOUR = 3_600_000

type Server = Parameters<Parameters<typeof test>[2]>[0]['server']

const midnightOf = (day: string) => Date.parse(`${day}T00:00:00Z`)

const longDay = (day: string, options: Intl.DateTimeFormatOptions) =>
    new Date(midnightOf(day)).toLocaleDateString('en-US', { ...options, timeZone: 'UTC' })

/**
 * A fixture: a calendar of the seeded user with one event at `start`. The app has no form for an event before Task 11
 * of the plan.
 */
async function addEvent(server: Server, title: string, start: number) {
    const owner = (await server.signInAs(TEST_USER_EMAIL)).id
    const calendar = await server.records.create('calendar/calendars', { owner, name: title })
    const event = await server.records.create('calendar/events', {
        calendar: calendar.id,
        title,
        start,
        ends: start + HOUR,
        ical_uid: randomUUID(),
    })
    return String(event.id)
}

test.use({ timezoneId: SEED_ZONE })

test('the app opens Calendar and shows its heading', async ({ page, seedClock }) => {
    await openCalendar(page)
    const month = longDay(seedDay(seedClock), { month: 'long', year: 'numeric' })
    await expect(page.getByRole('heading', { name: month, exact: true })).toBeVisible()
    await expect(viewButton(page, 'Week')).toHaveAttribute('aria-pressed', 'true')
})

test('switch to the Day, Month and Schedule views', async ({ page }) => {
    await openCalendar(page)
    for (const name of ['Day', 'Month', 'Schedule', 'Week'] as const) {
        await viewButton(page, name).click()
        await expect(viewButton(page, name)).toHaveAttribute('aria-pressed', 'true')
        // A long all-day event: a cell of the month has three rows, and the others are behind "more"
        await expect(page.getByText('Feature Freeze').first()).toBeVisible()
    }
})

// An event's title is on a solid fill of the colour of its calendar. The text colour was once equal to that fill for
// each dark colour, so no title was visible
test('event titles contrast with their block colour', async ({ page }) => {
    await openCalendar(page)
    const block = blocks(page, 'Design Review').first()
    await expect(block).toBeVisible()
    const colors = await block.evaluate(el => {
        const title = el.querySelector('div[dir="auto"]')
        const fill = title?.parentElement
        if (!title || !fill) throw new Error('event block has no title')
        return { text: getComputedStyle(title).color, fill: getComputedStyle(fill).backgroundColor }
    })
    expect(colors.text).not.toBe(colors.fill)
})

test('a private event of a shared calendar shows as Busy', async ({ page }) => {
    await openCalendar(page)
    await viewButton(page, 'Day').click()
    await expect(blocks(page, 'Busy')).toHaveCount(1)
    await expect(page.getByText('Salary Review')).toHaveCount(0)
})

test('an all-day event of three days shows on three days', async ({ page }) => {
    await openCalendar(page)
    await viewButton(page, 'Day').click()
    await expect(blocks(page, 'Design Review')).toHaveCount(1)
    const next = page.getByRole('button', { name: 'Next', exact: true })
    for (let day = 1; day <= 8; day++) {
        await next.click()
        const isOnDay = day >= 5 && day <= 7
        await expect(blocks(page, 'Team Offsite')).toHaveCount(isOnDay ? 1 : 0)
    }
})

test('a hidden calendar stays hidden after a new load', async ({ page }) => {
    await openCalendar(page)
    await expect(blocks(page, 'Feature Freeze').first()).toBeVisible()
    await calendarBox(page, 'Work').click()
    await expect(calendarBox(page, 'Work')).not.toBeChecked()
    await expect(blocks(page, 'Feature Freeze')).toHaveCount(0)
    await page.reload()
    await expect(calendarBox(page, 'Work')).not.toBeChecked()
    await expect(blocks(page, 'Matt OOO').first()).toBeVisible()
    await expect(blocks(page, 'Feature Freeze')).toHaveCount(0)
    await calendarBox(page, 'Work').click()
    await expect(blocks(page, 'Feature Freeze').first()).toBeVisible()
})

test('Display this only hides the other calendars', async ({ page }) => {
    await openCalendar(page)
    await sidebar(page).getByRole('button', { name: 'Options for Team', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Display this only', exact: true }).click()
    await expect(calendarBox(page, 'Work')).not.toBeChecked()
    await expect(calendarBox(page, 'Team')).toBeChecked()
    await expect(blocks(page, 'Feature Freeze')).toHaveCount(0)
    await expect(blocks(page, 'Matt OOO').first()).toBeVisible()
})

test('an event on Saturday of this week shows in Week', async ({ page, server, seedClock }) => {
    const today = midnightOf(seedDay(seedClock))
    const saturday = today + (6 - new Date(today).getUTCDay()) * 24 * HOUR
    await addEvent(server, 'Saturday Run', saturday + 22 * HOUR)
    await openCalendar(page)
    await expect(blocks(page, 'Saturday Run')).toHaveCount(1)
})

// A list of a subscription takes 100 values, so the query splits the ids
test('an event shows with 150 calendars', async ({ page, startSecondServer, seedClock }) => {
    const server = await startSecondServer()
    const start = midnightOf(seedDay(seedClock)) + 20 * HOUR
    for (let index = 0; index < 150; index++) {
        await addEvent(server, `Extra ${String(index).padStart(3, '0')}`, start)
    }
    await loginAs(page, TEST_USER_EMAIL, TEST_USER_PASSWORD, { startAt: server.url })
    await navigateToPackage(page, 'calendar')
    await viewButton(page, 'Day').click()
    await expect(blocks(page, /^Extra /)).toHaveCount(150)
})

test('the keys j and Enter open the next event of the schedule', async ({ page }) => {
    await openCalendar(page)
    // By the address: after a press on the segment it has the focus, and `Enter` presses it again
    await openLink(page, { view: 'schedule' })
    const second = page.getByTestId(/^calendar-event-/).nth(1)
    await expect(second).toBeVisible()
    const name = await second.getAttribute('aria-label')
    await page.keyboard.press('j')
    await page.keyboard.press('Enter')
    await expect(
        popover(page).getByText(String(name?.split(', ')[0]), { exact: true })
    ).toBeVisible()
})

test('a link opens the day and the popover of the event', async ({ page, server, seedClock }) => {
    const start = midnightOf(seedDay(seedClock, 40)) + 13 * HOUR
    const event = await addEvent(server, 'Linked Talk', start)
    await openCalendar(page)
    await openLink(page, { view: 'day', event, at: String(start) })
    await expect(popover(page).getByText('Linked Talk', { exact: true }).first()).toBeVisible()
    await expect(popover(page).getByText('1:00 PM – 2:00 PM')).toBeVisible()
    await expect(dateLabel(page)).toHaveText(
        longDay(seedDay(seedClock, 40), { month: 'long', day: 'numeric', year: 'numeric' })
    )
    await popover(page).getByRole('button', { name: 'Close', exact: true }).click()
    await expect(popover(page)).toHaveCount(0)
    // the address is the subject: a load of it must not open the popover again
    await expect(page).not.toHaveURL(/event=/)
})

test('a link to an event that is not there opens the day with a message', async ({ page }) => {
    await openCalendar(page)
    await openLink(page, { view: 'day', event: randomUUID() })
    await expect(page.getByText('This event is not there, or you cannot open it.')).toBeVisible()
    await expect(popover(page)).toHaveCount(0)
})

test.describe('in another zone', () => {
    test.use({ timezoneId: 'Asia/Tokyo' })

    test('a timed event moves and an all-day event stays on its day', async ({
        page,
        seedClock,
    }) => {
        await openCalendar(page)
        await openLink(page, { view: 'day', date: seedDay(seedClock) })
        // 10:30 UTC
        await expect(
            page.getByRole('button', { name: 'Design Review, 7:30 PM', exact: true })
        ).toBeVisible()
        await expect(blocks(page, 'Matt OOO')).toHaveCount(1)
        await openLink(page, { view: 'day', date: seedDay(seedClock, 1) })
        await expect(blocks(page, 'Feature Freeze')).toHaveCount(1)
        await expect(blocks(page, 'Matt OOO')).toHaveCount(0)
    })
})
