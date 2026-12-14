import { expect, test } from '@playwright/test'
import { login, navigateToPackage } from '@tinycld/core/e2e-helpers'

test.describe('Calendar — Views', () => {
    test.beforeEach(async ({ page }) => {
        await login(page)
        await navigateToPackage(page, 'calendar')
    })

    test('switch to Day view', async ({ page }) => {
        await page.getByRole('button', { name: 'Day', exact: true }).click()
        await expect(page.getByRole('button', { name: 'Day', exact: true })).toBeVisible()
    })

    test('switch to Week view', async ({ page }) => {
        await page.getByRole('button', { name: 'Week' }).click()
        await expect(page.getByRole('button', { name: 'Week' })).toBeVisible()
    })

    test('switch to Month view', async ({ page }) => {
        await page.getByRole('button', { name: 'Month' }).click()
        await expect(page.getByRole('button', { name: 'Month' })).toBeVisible()
    })

    // An event's title is painted on a solid fill of its calendar colour. The
    // text colour once equalled that fill for every dark colour (the default
    // blue included), so each title was invisible.
    test('event titles contrast with their block colour', async ({ page }) => {
        await page.getByRole('button', { name: 'Week' }).click()
        const block = page
            .getByTestId(/^event-block-/)
            .filter({ has: page.locator('div[dir="auto"]') })
            .filter({ visible: true })
            .first()
        await expect(block).toBeVisible()

        const colors = await block.evaluate(el => {
            const title = el.querySelector('div[dir="auto"]')
            const fill = title?.parentElement
            if (!title || !fill) throw new Error('event block has no title')
            return {
                text: getComputedStyle(title).color,
                fill: getComputedStyle(fill).backgroundColor,
            }
        })
        expect(colors.text).not.toBe(colors.fill)
    })
})
