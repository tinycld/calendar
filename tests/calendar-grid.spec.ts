import {
    expect,
    loginAs,
    navigateToPackage,
    setPackageAccess,
    test,
} from '@tinycld/core/e2e-helpers'
import { SEED_ZONE } from '../shared/seed-data'
import {
    addEvent,
    blocks,
    calendarBox,
    dateLabel,
    longDay,
    midnightOf,
    openCalendar,
    openLink,
    popover,
    refuseSubscriptions,
    seedDay,
    sidebar,
    viewButton,
} from './helpers'

const DAY = 86_400_000

const alertOf = (page: Parameters<typeof blocks>[0], text: string) =>
    page.getByRole('alert').filter({ hasText: text })

const weekdayOf = (day: string) => longDay(day, { weekday: 'long', month: 'long', day: 'numeric' })

test.use({ timezoneId: SEED_ZONE })

test('an invitation shows under Invitations, and the toggle hides it', async ({
    page,
    seedClock,
}) => {
    await openCalendar(page)
    await openLink(page, { view: 'day', date: seedDay(seedClock, 2) })
    // The user is a guest of each one, and a member only of the calendar of the second
    await expect(blocks(page, 'Partner Lunch')).toHaveCount(1)
    await expect(blocks(page, 'Roadmap Talk')).toHaveCount(1)
    await blocks(page, 'Partner Lunch').click()
    await expect(popover(page).getByText('Invitations', { exact: true })).toBeVisible()
    await popover(page).getByRole('button', { name: 'Close', exact: true }).click()
    await expect(popover(page)).toHaveCount(0)

    await calendarBox(page, 'Invitations').click()
    await expect(calendarBox(page, 'Invitations')).not.toBeChecked()
    await expect(blocks(page, 'Partner Lunch')).toHaveCount(0)
    await expect(blocks(page, 'Roadmap Talk')).toHaveCount(1)
})

test('calendars that do not load give a message and the grid', async ({ page, seedClock }) => {
    await refuseSubscriptions(page, 'calendar/calendars', 'server_error')
    await openCalendar(page)
    await expect(alertOf(page, 'The calendars did not load.')).toBeVisible()
    await expect(page.getByTestId(`day-column-${seedDay(seedClock)}`)).toBeVisible()
})

test('invitations that do not load give a message', async ({ page }) => {
    await refuseSubscriptions(page, 'calendar/guests', 'server_error')
    await openCalendar(page)
    await expect(alertOf(page, 'The invitations did not load.')).toBeVisible()
    await expect(blocks(page, 'Feature Freeze').first()).toBeVisible()
})

// The seed cannot make 10,001 rows of one month at a low cost, so the refusal of the server is the one of the spec
test('more events than a subscription takes give a message', async ({ page }) => {
    await refuseSubscriptions(page, 'calendar/events', 'too_many_rows')
    await openCalendar(page)
    await expect(alertOf(page, 'Too many events to show. Hide a calendar.')).toBeVisible()
    await expect(alertOf(page, 'The events did not load.')).toHaveCount(0)
})

test('with each calendar hidden the grid is empty', async ({ page, seedClock }) => {
    await openCalendar(page)
    await viewButton(page, 'Day').click()
    for (const name of ['Test User', 'Work', 'Team', 'Holidays']) {
        await calendarBox(page, name).click()
    }
    await expect(blocks(page, /./)).toHaveCount(0)
    await expect(page.getByTestId(`day-column-${seedDay(seedClock)}`)).toBeVisible()
    await page.reload()
    await expect(page.getByTestId(`day-column-${seedDay(seedClock)}`)).toBeVisible()
    await expect(page.getByRole('alert')).toHaveCount(0)
})

// A guest gets no personal calendar, and `readonly` makes none
test('a user who can only read, with no calendar, gets the grid', async ({
    page,
    server,
    newMember,
    seedClock,
}) => {
    const { id, email, password } = await newMember('guest')
    await setPackageAccess(server, id, 'calendar', 'readonly')
    await loginAs(page, email, password)
    await navigateToPackage(page, 'calendar')
    await expect(page.getByTestId(`day-column-${seedDay(seedClock)}`)).toBeVisible()
    // The one box that stays is that of the invitations
    await expect(sidebar(page).getByRole('checkbox')).toHaveCount(1)
    await expect(page.getByRole('alert')).toHaveCount(0)
    // No quick create: not from a slot, and not from a day with no event
    await expect(page.getByRole('button', { name: /^New event on / })).toHaveCount(0)
    await viewButton(page, 'Schedule').click()
    await expect(page.getByTestId(`schedule-day-${seedDay(seedClock)}`)).toBeVisible()
    await page.keyboard.press('Shift+C')
    await page.getByText('Nothing planned', { exact: true }).first().click()
    await expect(page.getByRole('dialog', { name: 'New Event' })).toHaveCount(0)
    await expect(page.getByText('Create a calendar before adding events.')).toHaveCount(0)
})

test('a day of the month has its long date as the name', async ({ page, seedClock }) => {
    await openCalendar(page)
    await viewButton(page, 'Month').click()
    const day = seedDay(seedClock)
    // At the top left corner: the events of the day are on top of the rest of the button
    await page
        .getByRole('button', { name: weekdayOf(day), exact: true })
        .click({ position: { x: 4, y: 4 } })
    await expect(viewButton(page, 'Day')).toHaveAttribute('aria-pressed', 'true')
})

test.describe('west of UTC', () => {
    const zone = 'America/Los_Angeles'
    test.use({ timezoneId: zone })

    test('a timed event moves and an all-day event stays on its day', async ({
        page,
        seedClock,
    }) => {
        await openCalendar(page)
        const day = seedDay(seedClock)
        await openLink(page, { view: 'day', date: day })
        const time = new Date(`${day}T10:30:00Z`)
            .toLocaleTimeString('en-US', { timeZone: zone, hour: 'numeric', minute: '2-digit' })
            .replace(/\s/g, ' ')
        await expect(
            page.getByRole('button', { name: `Design Review, ${time}`, exact: true })
        ).toBeVisible()
        await expect(blocks(page, 'Matt OOO')).toHaveCount(1)
        await openLink(page, { view: 'day', date: seedDay(seedClock, -1) })
        await expect(blocks(page, 'Release Day')).toHaveCount(0)
        await expect(blocks(page, 'Matt OOO')).toHaveCount(0)
    })

    // `at` of an all-day event is midnight UTC of its first day: the evening before in this zone
    test('a link to an all-day event of three days opens its first day', async ({
        page,
        server,
        seedClock,
    }) => {
        const first = seedDay(seedClock, 40)
        const start = midnightOf(first)
        const event = await addEvent(server, 'Linked Fair', start, {
            all_day: true,
            ends: start + 3 * DAY,
        })
        await openCalendar(page)
        await openLink(page, { view: 'day', event, at: String(start) })
        await expect(dateLabel(page)).toHaveText(
            longDay(first, { month: 'long', day: 'numeric', year: 'numeric' })
        )
        await expect(
            popover(page).getByText(`${weekdayOf(first)} – ${weekdayOf(seedDay(seedClock, 42))}`, {
                exact: true,
            })
        ).toBeVisible()
        await popover(page).getByRole('button', { name: 'Close', exact: true }).click()
        await expect(dateLabel(page)).toHaveText(
            longDay(first, { month: 'long', day: 'numeric', year: 'numeric' })
        )
    })
})
