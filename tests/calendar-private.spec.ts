// Nothing here writes, so the tests share the server of the worker
import { expect, test } from '@tinycld/core/e2e-helpers'
import { SEED_ZONE } from '../shared/seed-data'
import { blocks, openCalendar, popover, viewButton } from './helpers'

test.use({ timezoneId: SEED_ZONE })

test('a viewer opens a busy copy and sees no detail of the event', async ({ page }) => {
    await openCalendar(page)
    await viewButton(page, 'Day').click()
    await blocks(page, 'Busy').click()
    await expect(popover(page).getByText('Busy', { exact: true })).toBeVisible()
    await expect(popover(page).getByText('5:00 PM – 6:00 PM')).toBeVisible()
    await expect(popover(page).getByText('Holidays', { exact: true })).toBeVisible()
    await expect(popover(page).getByRole('button')).toHaveCount(1)
    await expect(page.getByText('Salary Review')).toHaveCount(0)
    await expect(page.getByText('Numbers of each person')).toHaveCount(0)
})
