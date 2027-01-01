// A write of an event that the server cannot finish in time has words for the user at each place that writes
import {
    expect,
    holdWrites,
    TEST_USER_EMAIL,
    TEST_USER_NAME,
    test,
} from '@tinycld/core/e2e-helpers'
import { button, drag, field, resizeHandle, showView } from './form-helpers'
import { addEvent, blocks, openCalendar, popover, seedDay } from './helpers'

const FINISH = 'The server could not finish this in time. Try again. Nothing changed.'

test('each write of an event says in words that it did not end in time', async ({
    page,
    seedClock,
    startSecondServer,
}) => {
    const server = await startSecondServer()
    const held = await holdWrites(page)
    const start = Date.parse(`${seedDay(seedClock)}T07:00:00Z`)
    const event = await addEvent(server, 'Slow', start)
    const user = (await server.signInAs(TEST_USER_EMAIL)).id
    const stored = await server.records.get('calendar/events', event)
    await server.records.create('calendar/guests', {
        event,
        calendar: stored?.calendar,
        user,
        email: TEST_USER_EMAIL,
        name: TEST_USER_NAME,
        role: 'attendee',
        answer: 'pending',
    })
    await openCalendar(page, { startAt: server.url })
    await showView(page, 'Day')

    const refused = async (write: () => Promise<unknown>, text: string) => {
        held.start()
        await write()
        await held.refuse('hook_timeout')
        held.stop()
        await expect(page.getByText(text, { exact: false })).toBeVisible()
        // The message of the failure closes before the next write
        await button(page, 'Dismiss notification').click()
    }

    await refused(
        () => drag(page, blocks(page, 'Slow'), { dy: 60 }),
        'The server could not move the event in time.'
    )
    await refused(
        () => drag(page, resizeHandle(page, 'Slow'), { dy: 60 }),
        'The server could not change the length of the event in time.'
    )

    // Not `openEvent`: the calendar of the fixture has the title as its name, so the popover has it two times
    const open = () => blocks(page, 'Slow').first().click()
    await open()
    await refused(() => popover(page).getByRole('radio', { name: 'Yes' }).click(), FINISH)
    await popover(page).getByRole('button', { name: 'Delete event', exact: true }).click()
    await refused(
        () =>
            page
                .getByRole('dialog', { name: 'Delete event?' })
                .getByRole('button', { name: 'Delete', exact: true })
                .click(),
        FINISH
    )

    await open()
    await popover(page).getByRole('button', { name: 'Edit event', exact: true }).click()
    await field(page, 'Title').fill('Slower')
    held.start()
    await button(page, 'Save').click()
    await held.refuse('hook_timeout')
    held.stop()
    await expect(page.getByText(FINISH)).toBeVisible()
    await expect(field(page, 'Title')).toHaveValue('Slower')
})
