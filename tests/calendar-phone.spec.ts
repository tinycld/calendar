// Nothing here writes, so the tests share the server of the worker
import { expect, expectTouchSize, PHONE, test } from '@tinycld/core/e2e-helpers'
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
} from './helpers'

test.use({ viewport: PHONE, hasTouch: true, timezoneId: SEED_ZONE })

type Page = Parameters<typeof openCalendar>[0]

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

async function openSidebar(page: Page) {
    await button(page, 'Open sidebar').click()
    await expect(calendarBox(page, 'Work')).toBeInViewport()
}

test('the 3-day view and the drawer', async ({ page }) => {
    await openCalendar(page)
    await expect(page.getByTestId(/^day-column-/)).toHaveCount(3)
    for (const name of ['Open sidebar', 'Today', 'Previous', 'Next']) {
        await expectTouchSize(button(page, name))
    }
    await openSidebar(page)
    await expectTouchSize(calendarBox(page, 'Work'))
    await expectTouchSize(button(page, 'Options for Work'))
    await expectTouchSize(sidebar(page).getByRole('button', { name: 'Month', exact: true }))
    await sidebar(page).getByRole('button', { name: 'Month', exact: true }).click()
    await expect(page.getByTestId('month-view')).toBeVisible()
    await expect(calendarBox(page, 'Work')).not.toBeInViewport()
})

test('a sideways swipe on the time grid makes no event, and a press does', async ({ page }) => {
    await openCalendar(page)
    // A week with no event: each point of the grid is a free slot
    await openLink(page, { view: 'week', date: '2001-01-01' })
    const slot = button(page, 'New event on Monday, January 1')
    const box = await slot.boundingBox()
    if (!box) throw new Error('the slot has no box')
    const dialog = page.getByRole('dialog', { name: 'New Event', exact: true })

    // In one column, so that the release is on the same slot
    await page.mouse.move(box.x + 10, 400)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width - 10, 400, { steps: 8 })
    await page.mouse.up()
    await expect(dialog).toHaveCount(0)

    await page.mouse.move(box.x + 10, 500)
    await page.mouse.down()
    await page.mouse.up()
    await expect(dialog).toBeVisible()
})

test('after a press that stopped, a press of a screen reader opens the form', async ({ page }) => {
    await page.clock.install()
    await openCalendar(page)
    await openLink(page, { view: 'week', date: '2001-01-01' })
    const slot = button(page, 'New event on Monday, January 1')
    const box = await slot.boundingBox()
    if (!box) throw new Error('the slot has no box')

    // The release is above the grid, so the slot gets no press
    await page.mouse.move(box.x + 10, 400)
    await page.mouse.down()
    await page.mouse.move(box.x + 10, 10, { steps: 8 })
    await page.mouse.up()
    // The slot forgets a press by a timer of one turn. A screen reader comes much later than that, and a test does not
    await page.clock.runFor(10)
    // A screen reader sends a click with no press before it
    await slot.dispatchEvent('click')
    await expect(page.getByRole('dialog', { name: 'New Event', exact: true })).toBeVisible()
})

test('a press on an event opens the sheet', async ({ page }) => {
    await openCalendar(page)
    await blocks(page, 'Design Review').first().click()
    await expect(popover(page).getByText('Design Review', { exact: true })).toBeVisible()
    const close = popover(page).getByRole('button', { name: 'Close', exact: true })
    await expectTouchSize(close)
    await close.click()
    await expect(popover(page)).toHaveCount(0)
})

test('Schedule scrolls to today', async ({ page, seedClock }) => {
    await openCalendar(page)
    await openSidebar(page)
    await sidebar(page).getByRole('button', { name: 'Schedule', exact: true }).click()
    await expect(page.getByTestId(`schedule-day-${seedDay(seedClock)}`)).toBeInViewport()
    await button(page, 'Next').click()
    await expect(page.getByTestId(`schedule-day-${seedDay(seedClock)}`)).toHaveCount(0)
    await button(page, 'Today').click()
    await expect(page.getByTestId(`schedule-day-${seedDay(seedClock)}`)).toBeInViewport()
    await expect(dateLabel(page)).toBeVisible()
    await expectTouchSize(page.getByTestId(/^calendar-event-/).first())
})

test('an event is made with the + button and changed', async ({ page, startSecondServer }) => {
    const server = await startSecondServer()
    await openCalendar(page, { startAt: server.url })
    await expectTouchSize(button(page, 'Create event'))
    await button(page, 'Create event').click()
    await expect(page.getByRole('heading', { name: 'New Event', exact: true })).toBeVisible()
    await page.getByRole('textbox', { name: 'Title', exact: true }).fill('From the phone')
    await expectTouchSize(button(page, 'Save'))
    await button(page, 'Save').click()

    await blocks(page, 'From the phone').first().click()
    await popover(page).getByRole('button', { name: 'Edit event', exact: true }).click()
    await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Changed on the phone')
    await button(page, 'Save').click()
    await expect(blocks(page, 'Changed on the phone').first()).toBeVisible()
})
