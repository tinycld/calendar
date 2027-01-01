import { expect, type holdWrites, type login } from '@tinycld/core/e2e-helpers'
import { blocks, popover, sidebar, viewButton } from './helpers'

type Page = Parameters<typeof login>[0]
export type Held = Awaited<ReturnType<typeof holdWrites>>

export const field = (page: Page, name: string) => page.getByRole('textbox', { name, exact: true })

export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

export const heading = (page: Page, name: 'New Event' | 'Edit Event') =>
    page.getByRole('heading', { name, exact: true })

export async function newEvent(page: Page) {
    await sidebar(page).getByText('+ Create', { exact: true }).click()
    await expect(heading(page, 'New Event')).toBeVisible()
}

export async function fillTimes(page: Page, day: string, from: string, to: string) {
    await field(page, 'Start date').fill(day)
    await field(page, 'Start time').fill(from)
    await field(page, 'End date').fill(day)
    await field(page, 'End time').fill(to)
}

export async function saveForm(page: Page, name: 'New Event' | 'Edit Event' = 'New Event') {
    await button(page, 'Save').click()
    await expect(heading(page, name)).toHaveCount(0)
}

export async function makeEvent(
    page: Page,
    { title, day, from = '07:00', to = '08:00' }: Record<'title' | 'day', string> & Times
) {
    await newEvent(page)
    await field(page, 'Title').fill(title)
    await fillTimes(page, day, from, to)
    await saveForm(page)
}

interface Times {
    from?: string
    to?: string
}

export async function showView(page: Page, name: 'Day' | 'Week' | 'Month' | 'Schedule') {
    await viewButton(page, name).click()
    await expect(viewButton(page, name)).toHaveAttribute('aria-pressed', 'true')
}

export async function openEvent(page: Page, title: string) {
    await blocks(page, title).first().click()
    await expect(popover(page).getByText(title, { exact: true })).toBeVisible()
    return popover(page)
}

export async function chooseRepeat(page: Page, choice: string) {
    await page.getByRole('button', { name: /^Repeat: / }).click()
    await page
        .getByRole('dialog', { name: 'Repeat' })
        .getByRole('radio', { name: choice, exact: true })
        .click()
}

export const guestRow = (page: Page, email: string) =>
    page.getByTestId('event-guest-row').filter({ hasText: email })

export async function addGuest(page: Page, email: string) {
    await field(page, 'Add guests').fill(email)
    await field(page, 'Add guests').press('Enter')
    await expect(guestRow(page, email)).toBeVisible()
}

export async function answer(page: Page, label: 'Yes' | 'No' | 'Maybe') {
    const choice = popover(page).getByTestId('event-rsvp').getByRole('radio', { name: label })
    await choice.click()
    await expect(choice).toBeChecked()
}

export const resizeHandle = (page: Page, title: string) =>
    blocks(page, title).getByTestId(/^event-resize-/)

type Locator = ReturnType<Page['getByTestId']>

/** Presses at a point of `target`, moves by `dx` and `dy` in steps, and releases. */
export async function drag(
    page: Page,
    target: Locator,
    { dx = 0, dy = 0, fromBottom }: { dx?: number; dy?: number; fromBottom?: number }
) {
    await target.evaluate(el => el.scrollIntoView({ block: 'center' }))
    const size = await target.boundingBox()
    if (!size) throw new Error('the block has no box')
    const position = {
        x: size.width / 2,
        y: fromBottom === undefined ? size.height / 2 : size.height - fromBottom,
    }
    // The hover waits until the block stands still, so the box after it is where it is
    await target.hover({ position })
    const box = await target.boundingBox()
    if (!box) throw new Error('the block has no box')
    const x = box.x + position.x
    const y = box.y + position.y
    await page.mouse.down()
    await page.mouse.move(x + dx, y + dy, { steps: 10 })
    await page.mouse.up()
}
