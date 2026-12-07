import { expect, type Locator, type Page, test } from '@playwright/test'
import { login, navigateToPackage } from '@tinycld/core/e2e-helpers'

// RN-Web mounts each time-grid block twice under the same testid: one copy
// measures 0×0 (getBoundingClientRect/getClientRects empty) and the other
// carries the real layout box. Playwright's .first() can land on the 0×0 one,
// which cannot be scrolled to, hovered or measured. Wait for the copy that
// has a box (the grid lays it out after it mounts) and use that one.
async function measurableCopy(locator: Locator): Promise<Locator> {
    let found: Locator | undefined
    await expect(async () => {
        const count = await locator.count()
        for (let i = 0; i < count; i++) {
            const box = await locator.nth(i).boundingBox()
            if (box && box.width > 0 && box.height > 0) {
                found = locator.nth(i)
                return
            }
        }
        throw new Error('event block has no measurable box')
    }).toPass({ timeout: 10_000 })
    if (!found) throw new Error('event block has no measurable box')
    return found
}

async function gridBlock(page: Page, title: string): Promise<Locator> {
    return page.getByTestId(/^event-block-/).filter({ hasText: title })
}

// Drives the bottom-edge resize gesture end-to-end on web and asserts the new
// end time is persisted (read back from the detail popover, not pixel
// geometry). useDragGesture engages after a 3px move, so the drag is performed
// as stepped mouse moves that cross the threshold — a single jump wouldn't
// engage. No retries / bumped timeouts: each step gates on a deterministic
// signal (the measurable block, then the committed popover text).
test.describe('Calendar — Drag to resize', () => {
    test.beforeEach(async ({ page }) => {
        await login(page)
        await navigateToPackage(page, 'calendar')
    })

    test('dragging an event bottom edge extends its end time', async ({ page }) => {
        const title = `Drag Resize ${Date.now()}`
        // The LOCAL day, never toISOString()'s UTC one — west of Greenwich the
        // UTC date rolls over at, e.g., 7pm CDT, and an event created on
        // "tomorrow" is simply absent from today's Day view. This spec failed
        // every evening until the runner's local day was used.
        const now = new Date()
        const today = [
            now.getFullYear(),
            String(now.getMonth() + 1).padStart(2, '0'),
            String(now.getDate()).padStart(2, '0'),
        ].join('-')

        // Create a one-off event today 08:00–09:00 — earlier than the seed's
        // first event (09:00), so nothing overlaps it. The in-SPA "+ Create"
        // button is a router.push, not a hard goto that would race the lazy
        // route chunk's compile. One press: the router queues a navigation
        // that arrives before the calendar's layouts have loaded and replays
        // it once they have, so a press as soon as the button paints opens
        // the form.
        await page.getByText('+ Create', { exact: true }).click()
        await expect(page.getByText('New Event')).toBeVisible()
        await page.getByPlaceholder('Event title').fill(title)
        await page.getByPlaceholder('YYYY-MM-DD').first().fill(today)
        await page.getByPlaceholder('YYYY-MM-DD').last().fill(today)
        await page.getByPlaceholder('HH:MM').first().fill('08:00')
        await page.getByPlaceholder('HH:MM').last().fill('09:00')
        await page.getByRole('button', { name: 'Save' }).click()
        // Gate on the form closing, which EventQuickCreate does from the
        // mutation's onSuccess — so this is the signal that the write actually
        // committed. Navigating straight after the click raced it: the Day
        // view would render before the event existed and the block assertion
        // below would find nothing.
        await expect(page.getByText('New Event')).toBeHidden()

        await navigateToPackage(page, 'calendar')
        const block = await gridBlock(page, title)
        const dayButton = page.getByRole('button', { name: 'Day', exact: true })
        await dayButton.click()
        // Today's block is attached in Week view too: wait for Day view itself
        // before measuring it, or the drag starts where the Week block was.
        await expect(dayButton).toHaveAttribute('aria-pressed', 'true')

        // The grid opens scrolled to the current hour, so the 08:00 block may
        // be off screen. Centre it: at the bottom of the viewport the one-hour
        // drag below it would run off screen. Then hover its bottom edge (the
        // resize handle strip): Playwright waits until the block stops moving
        // and checks that it takes the pointer, so the box measured after that
        // is where the block really is. (Mouse-wheel scrolling returned before
        // the grid had moved, so a box measured after it could be stale.)
        // HOUR_HEIGHT is 60px, so +60px ≈ +60min after 15-min snapping.
        const handle = await measurableCopy(block)
        await handle.evaluate(el => el.scrollIntoView({ block: 'center' }))
        const size = await handle.boundingBox()
        if (!size) throw new Error('event block has no measurable box')
        await handle.hover({ position: { x: size.width / 2, y: size.height - 2 } })
        const box = await handle.boundingBox()
        if (!box) throw new Error('event block has no measurable box')

        // Press the bottom edge, then nudge downward until the floating drag
        // ghost appears — proof the gesture actually engaged (useDragGesture
        // needs continuous movement past its 3px threshold, and under CPU load
        // the moves can arrive before pointer capture is ready, silently
        // no-opping). Only once it's live do we travel the full hour and
        // release, so the resize can't be dropped. Mirrors drive's
        // poll-for-the-drag-preview pattern.
        const grabX = box.x + box.width / 2
        const grabY = box.y + box.height - 2
        // RN-Web double-mounts the ghost under one testid (same as the blocks),
        // so match the first.
        const ghost = page.getByTestId('drag-ghost').first()
        await page.mouse.move(grabX, grabY)
        await page.mouse.down()
        await expect(async () => {
            await page.mouse.move(grabX, grabY + 6)
            await page.mouse.move(grabX, grabY + 12)
            await expect(ghost).toBeAttached({ timeout: 200 })
        }).toPass({ timeout: 10_000 })
        for (let dy = 18; dy <= 60; dy += 6) {
            await page.mouse.move(grabX, grabY + dy)
        }
        await page.mouse.up()

        // Re-measure the now-taller block and click its vertical centre — well
        // clear of the top slot boundary and the bottom resize handle — to open
        // the detail popover. Confirm the end advanced to 10:00 while the start
        // stayed at 08:00. The popover renders "start – end".
        await (await measurableCopy(block)).click()
        await expect(page.getByText(/8:00\s*AM\s*–\s*10:00\s*AM/)).toBeVisible()
    })
})
