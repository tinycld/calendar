import { expect, test } from '@tinycld/core/e2e-helpers'
import { SEED_ZONE } from '../shared/seed-data'
import { openEvent, showView } from './form-helpers'
import { dateLabel, openCalendar, popover, seedDay, sidebar } from './helpers'

test.use({ timezoneId: SEED_ZONE })

test('a press on a sidebar control closes the event popover', async ({ page, seedClock }) => {
    await openCalendar(page)
    await showView(page, 'Day')
    await openEvent(page, 'Design Review')
    // Days 15 to 22 are one time in the mini calendar. The day is not today, so the view moves to it
    const day = Number(seedDay(seedClock).slice(8)) === 18 ? 20 : 18
    await sidebar(page).getByText(String(day), { exact: true }).click()
    await expect(popover(page)).toHaveCount(0)
    await expect(dateLabel(page)).toHaveText(new RegExp(` ${day}, \\d{4}$`))
})

test('Escape closes the event popover', async ({ page }) => {
    await openCalendar(page)
    await showView(page, 'Day')
    await openEvent(page, 'Design Review')
    await page.keyboard.press('Escape')
    await expect(popover(page)).toHaveCount(0)
})
