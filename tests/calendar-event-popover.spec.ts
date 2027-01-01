import { expect, test } from '@tinycld/core/e2e-helpers'
import { SEED_ZONE } from '../shared/seed-data'
import { field, heading, openEvent, showView } from './form-helpers'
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

test('the keys e and Delete act on the event of the popover, and on nothing behind it', async ({
    page,
}) => {
    await openCalendar(page)
    await showView(page, 'Day')
    await openEvent(page, 'Design Review')
    // `c` of the grid makes no event while the details are open
    await page.keyboard.press('c')
    await page.keyboard.press('Delete')
    const confirm = page.getByRole('dialog', { name: /^Delete (event|the whole series)\?$/ })
    await expect(confirm).toBeVisible()
    await expect(heading(page, 'New Event')).toHaveCount(0)
    await confirm.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(confirm).toHaveCount(0)

    await page.keyboard.press('e')
    await expect(heading(page, 'Edit Event')).toBeVisible()
    await expect(field(page, 'Title')).toHaveValue('Design Review')
    // A key of the popover is text in a field
    await field(page, 'Title').press('End')
    await field(page, 'Title').press('e')
    await expect(field(page, 'Title')).toHaveValue('Design Reviewe')
})

test('Escape closes the event popover', async ({ page }) => {
    await openCalendar(page)
    await showView(page, 'Day')
    await openEvent(page, 'Design Review')
    await page.keyboard.press('Escape')
    await expect(popover(page)).toHaveCount(0)
})
