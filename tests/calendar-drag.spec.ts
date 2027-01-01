// Each test writes, so each one has its own server
import { expect, holdWrites, test, watchSaves } from '@tinycld/core/e2e-helpers'
import { SEED_ZONE } from '../shared/seed-data'
import {
    chooseRepeat,
    drag,
    field,
    fillTimes,
    makeEvent,
    newEvent,
    openEvent,
    resizeHandle,
    saveForm,
    showView,
} from './form-helpers'
import { blocks, openCalendar, popover, seedDay } from './helpers'

test.use({ timezoneId: SEED_ZONE })

const times = (from: number, to: number) => new RegExp(`${from}:00\\s*AM\\s*–\\s*${to}:00\\s*AM`)

test('a drag of the lower edge changes the end', async ({ page, seedClock, startSecondServer }) => {
    const server = await startSecondServer()
    const saves = watchSaves(page)
    await openCalendar(page, { startAt: server.url })
    await showView(page, 'Day')
    await makeEvent(page, { title: 'Longer', day: seedDay(seedClock), from: '07:00', to: '08:00' })
    const before = saves.length
    await drag(page, resizeHandle(page, 'Longer'), { dy: 60 })
    await expect.poll(() => saves.length).toBe(before + 1)
    expect(saves[before]).not.toContain('"start"')
    await openEvent(page, 'Longer')
    await expect(popover(page).getByText(times(7, 9))).toBeVisible()
})

test('a drag moves an event to another day', async ({ page, seedClock, startSecondServer }) => {
    const server = await startSecondServer()
    const saves = watchSaves(page)
    await openCalendar(page, { startAt: server.url })
    await makeEvent(page, { title: 'Moving', day: seedDay(seedClock) })
    const column = page.getByTestId(`day-column-${seedDay(seedClock)}`)
    const width = (await column.boundingBox())?.width ?? 0
    // Saturday is the last column of the week
    const step = new Date(`${seedDay(seedClock)}T12:00:00Z`).getUTCDay() === 6 ? -1 : 1
    const before = saves.length
    await drag(page, blocks(page, 'Moving'), { dx: step * width, dy: 60 })
    await expect.poll(() => saves.length).toBe(before + 1)
    const target = page.getByTestId(`day-column-${seedDay(seedClock, step)}`)
    await expect(target.getByText('Moving', { exact: true })).toBeVisible()
    // The drag opens nothing
    await expect(popover(page)).toHaveCount(0)
    await openEvent(page, 'Moving')
    await expect(popover(page).getByText(times(8, 9))).toBeVisible()
})

test('a repeated event does not move', async ({ page, seedClock, startSecondServer }) => {
    const server = await startSecondServer()
    const saves = watchSaves(page)
    await openCalendar(page, { startAt: server.url })
    await showView(page, 'Day')
    await newEvent(page)
    await field(page, 'Title').fill('Each day')
    await fillTimes(page, seedDay(seedClock), '07:00', '08:00')
    await chooseRepeat(page, 'Daily')
    await saveForm(page)
    const before = saves.length
    await expect(resizeHandle(page, 'Each day')).toHaveCount(0)
    await drag(page, blocks(page, 'Each day'), { dy: 60 })
    await openEvent(page, 'Each day')
    await expect(popover(page).getByText(times(7, 8))).toBeVisible()
    expect(saves).toHaveLength(before)
})

test('a refused drag goes back and shows why', async ({ page, seedClock, startSecondServer }) => {
    const server = await startSecondServer()
    const held = await holdWrites(page)
    await openCalendar(page, { startAt: server.url })
    await showView(page, 'Day')
    await makeEvent(page, { title: 'Stays', day: seedDay(seedClock) })
    held.start()
    await drag(page, blocks(page, 'Stays'), { dy: 60 })
    await held.refuse({ code: 'rejected', reason: 'bad_range', message: 'The end is wrong.' })
    await expect(page.getByText('The end is wrong.')).toBeVisible()
    await openEvent(page, 'Stays')
    await expect(popover(page).getByText(times(7, 8))).toBeVisible()
})
