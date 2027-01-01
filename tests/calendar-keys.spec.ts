// The keys `t` then `c` open Calendar. Nothing here writes, so the test shares the server of the worker
import { expect, login, openSettings, test } from '@tinycld/core/e2e-helpers'

type Page = Parameters<typeof login>[0]

const helpDialog = (page: Page) => page.getByRole('dialog', { name: 'Keyboard shortcuts' })

/** The key comes after a load of the entry of the package. The open list of shortcuts shows it then. */
async function waitForKey(page: Page) {
    // With Shift, as a person types a `?`
    await page.keyboard.press('Shift+?')
    await expect(helpDialog(page).getByText('Go to Calendar', { exact: true })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(helpDialog(page)).toHaveCount(0)
}

test('the keys t then c open the calendar from another page', async ({ page }) => {
    await login(page)
    await openSettings(page)
    await waitForKey(page)
    await page.keyboard.press('t')
    await page.keyboard.press('c')
    // The heading of the page is the date of the view
    await expect(page.getByTestId('calendar-date-label')).toBeVisible()
})
