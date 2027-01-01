import { expect, login, navigateToPackage, test } from '@tinycld/core/e2e-helpers'

test('the app opens Calendar and shows its heading', async ({ page }) => {
    await login(page)
    await navigateToPackage(page, 'calendar')
    await expect(page.getByRole('heading', { name: 'Calendar', exact: true })).toBeVisible()
})
