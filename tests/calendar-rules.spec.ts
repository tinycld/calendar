// The rules of the calendar package, and their help topic. The first test has its own user, so the event of its rule is
// the only one of that name.
import {
    expect,
    login,
    loginAs,
    navigateToPackage,
    openSettingsItem,
    test,
} from '@tinycld/core/e2e-helpers'
import { dateLabel, viewButton } from './helpers'

type Page = Parameters<typeof login>[0]

const button = (page: Page, name: string | RegExp) =>
    page.getByRole('button', typeof name === 'string' ? { name, exact: true } : { name })

const param = (page: Page, key: string) =>
    page.getByTestId(`rule-param-${key}`).getByRole('textbox')

const ruleRow = (page: Page, name: string) =>
    page.getByTestId('rule-row').filter({ has: page.getByText(name, { exact: true }) })

const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true })

test('a rule makes an event that the calendar shows', async ({ page, newMember }) => {
    const user = await newMember()
    await loginAs(page, user.email, user.password)
    await openSettingsItem(page, 'Rules')

    await page.getByTestId('rule-new').click()
    await page.getByTestId('rule-name').fill('Plan the review')
    await button(page, /^Trigger: /).click()
    await page.getByTestId('trigger-option-core:manual').click()
    await button(page, 'add action').click()
    await page.getByTestId('action-option-calendar:create-event').click()
    await param(page, 'title').fill('Review from a rule')
    await param(page, 'starts_in_days').fill('1')
    await param(page, 'duration_minutes').fill('45')
    await page.getByTestId('rule-builder-save').click()
    await expect(page.getByTestId('rule-builder')).toHaveCount(0)

    await ruleRow(page, 'Plan the review').getByTestId('rule-row-menu').click()
    await page.getByRole('menuitem', { name: 'Run now', exact: true }).click()
    await expect(ruleRow(page, 'Plan the review').getByTestId('rule-last-run')).toContainText('Ran')

    await navigateToPackage(page, 'calendar')
    await expect(dateLabel(page)).toBeVisible()
    await viewButton(page, 'Schedule').click()
    const tomorrow = new Date()
    tomorrow.setDate(tomorrow.getDate() + 1)
    const day = page.getByTestId(`schedule-day-${tomorrow.toLocaleDateString('en-CA')}`)
    await expect(day.getByText('Review from a rule', { exact: true })).toBeVisible()
})

test('the calendar rules help topic is searchable and renders', async ({ page }) => {
    await login(page)
    await page.getByTestId('nav-help').click()
    const topic = page.getByTestId('help-topics').locator('a[href$="/a/help/calendar/rules"]')

    // Only the text of this topic has these words
    await page.getByPlaceholder('Search help topics').fill('event is removed')
    await expect(topic).toContainText('Calendar rules')
    await topic.click()

    await expect(heading(page, 'Calendar rules')).toBeVisible()
    await expect(heading(page, 'When an event is added')).toBeVisible()
})
