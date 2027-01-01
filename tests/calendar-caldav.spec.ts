// What a phone writes over CalDAV shows in the open app. The phone is requests of the test, with an app password, so
// the app must get each change by itself. Each test has its own user and calendar.
import { randomUUID } from 'node:crypto'
import { expect, loginAs, type NewMember, navigateToPackage, test } from '@tinycld/core/e2e-helpers'
import { dateLabel, viewButton } from './helpers'

type Page = Parameters<typeof loginAs>[0]
type Server = Parameters<Parameters<typeof test>[2]>[0]['server']

const HOUR = 3_600_000

/** The phone of a new user: a calendar, an app password for it, and its requests for one event. */
async function phoneOf(server: Server, user: NewMember) {
    const calendar = await server.records.create('calendar/calendars', {
        owner: user.id,
        name: 'Phone',
    })
    const session = await server.signInAs(user.email)
    const made = await session.fetch('/api/auth/app-passwords', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Phone', scopes: ['dav'] }),
    })
    const { password } = (await made.json()) as { password: string }
    const authorization = `Basic ${Buffer.from(`${user.email}:${password}`).toString('base64')}`
    const uid = randomUUID()
    const path = `/dav/cal/${user.id}/calendar/${calendar.id}/${uid}.ics`
    const send = async (method: string, body?: string) => {
        const answer = await server.fetch(path, {
            method,
            headers: { authorization, 'content-type': 'text/calendar' },
            body,
        })
        return answer.status
    }
    return { uid, send }
}

const stampOf = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '')

function eventText(uid: string, title: string) {
    const start = Date.now() + 24 * HOUR
    const lines = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//phone//EN',
        'BEGIN:VEVENT',
        `UID:${uid}`,
        `DTSTAMP:${stampOf(Date.now())}`,
        `DTSTART:${stampOf(start)}`,
        `DTEND:${stampOf(start + HOUR)}`,
        `SUMMARY:${title}`,
        'END:VEVENT',
        'END:VCALENDAR',
        '',
    ]
    return lines.join('\r\n')
}

async function openSchedule(page: Page, user: NewMember) {
    await loginAs(page, user.email, user.password)
    await navigateToPackage(page, 'calendar')
    await expect(dateLabel(page)).toBeVisible()
    await viewButton(page, 'Schedule').click()
}

const listed = (page: Page, title: string) =>
    page.getByTestId(/^calendar-event-/).filter({ hasText: title })

test('a PUT shows in the app', async ({ page, server, newMember }) => {
    const user = await newMember()
    const phone = await phoneOf(server, user)
    await openSchedule(page, user)
    await expect(listed(page, 'From the phone')).toHaveCount(0)

    expect(await phone.send('PUT', eventText(phone.uid, 'From the phone'))).toBe(201)
    await expect(listed(page, 'From the phone')).toBeVisible()
})

test('a DELETE takes the event away', async ({ page, server, newMember }) => {
    const user = await newMember()
    const phone = await phoneOf(server, user)
    expect(await phone.send('PUT', eventText(phone.uid, 'Soon gone'))).toBe(201)
    await openSchedule(page, user)
    await expect(listed(page, 'Soon gone')).toBeVisible()

    expect(await phone.send('DELETE')).toBe(204)
    await expect(listed(page, 'Soon gone')).toHaveCount(0)
})
