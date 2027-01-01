// The seed with 5,000 events. Nothing here writes
import { expect, test } from '@tinycld/core/e2e-helpers'
import { SEED_ZONE } from '../shared/seed-data'
import { openCalendar, openLink } from './helpers'

test.use({ timezoneId: SEED_ZONE, seedEnv: 'test-many-events' })

test('one month of 5,000 events shows', async ({ page }) => {
    await openCalendar(page)
    await openLink(page, { view: 'month' })
    const load = Date.now()
    await expect(page.getByRole('button', { name: /^Load event / }).first()).toBeVisible()
    test.info().annotations.push({
        type: 'month view, 5,000 events',
        description: `${Date.now() - load} ms after the load`,
    })
    await expect(page.getByText('Too many events to show.')).toHaveCount(0)
})
