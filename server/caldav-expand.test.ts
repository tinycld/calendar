// A phone can ask `dav` for the instances of a series (`calendar-query` with `expand`). They are to be the instances
// that the app shows. `shared/recurrence.test.ts` proves that `expand` of this package gives `starts` of each case,
// so this test compares `dav` with the same list
import { newId } from '@ferrobase/client'
import {
    insert,
    type SignedInClient,
    settleJobs,
    startCoreServer,
    startWithJobs,
    type TestServer,
    testClients,
} from '@tinycld/core/server-test-helpers'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { type RuleCase, ruleCases } from '../shared/rrule-cases.fixture'
import { CALENDARS, calendarOf, EVENTS, emailOf, eventIn } from '../tests/server-helpers'

const MINUTE = 60_000

let server: TestServer
let clients: ReturnType<typeof testClients>
let owner: SignedInClient
let basic: string

beforeAll(async () => {
    server = await startWithJobs(() => startCoreServer())
    clients = testClients(server)
    owner = await clients.signIn('member')
    await settleJobs(server)
    const made = await owner.fetch('/api/auth/app-passwords', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Phone', scopes: ['dav'] }),
    })
    const { password } = (await made.json()) as { password: string }
    const email = await emailOf(server, owner)
    basic = `Basic ${Buffer.from(`${email}:${password}`).toString('base64')}`
})

afterAll(async () => {
    clients?.close()
    await server?.stop()
})

const stamp = (day: string) => `${day.replaceAll('-', '')}T000000Z`

async function expanded(calendar: string, { from, to }: RuleCase) {
    const range = `start="${stamp(from)}" end="${stamp(to)}"`
    const answer = await server.fetch(`/dav/cal/${owner.id}/calendar/${calendar}/`, {
        method: 'REPORT',
        headers: { authorization: basic, 'content-type': 'application/xml', depth: '1' },
        body: `<C:calendar-query xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav"><D:prop><C:calendar-data><C:expand ${range}/></C:calendar-data></D:prop><C:filter><C:comp-filter name="VCALENDAR"><C:comp-filter name="VEVENT"><C:time-range ${range}/></C:comp-filter></C:comp-filter></C:filter></C:calendar-query>`,
    })
    const text = (await answer.text()).replace(/\r?\n[ \t]/g, '').replaceAll('&#13;', '')
    expect(answer.status, text).toBe(207)
    return text
}

/** The start of each instance, in the form of `starts`. A start that is not in UTC and not a date stays as it is. */
function startsOf(text: string) {
    const events = text.split('BEGIN:VEVENT').slice(1)
    return events
        .map(event => /\nDTSTART([^\r\n<]*)/.exec(event)?.[1] ?? 'no DTSTART')
        .map(value => {
            const found = /^(?::|;VALUE=DATE:)(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)00Z)?$/.exec(value)
            if (found === null) return value
            const [, year, month, day, hour = '00', minute = '00'] = found
            return `${year}-${month}-${day}T${hour}:${minute}Z`
        })
        .sort()
}

test.each(ruleCases)('$name', async testCase => {
    const { rule, timezone, start, minutes, starts } = testCase
    const at = Date.parse(start)
    // A calendar of its own: `dav` counts the instances of all events of the calendar against its limit of one answer
    const calendar = await insert(owner, CALENDARS, calendarOf(owner, { id: newId() }))
    await insert(
        owner,
        EVENTS,
        eventIn(calendar, {
            start: at,
            ends: at + minutes * MINUTE,
            all_day: timezone === null,
            timezone,
            recurrence: rule,
        })
    )

    expect(startsOf(await expanded(String(calendar.id), testCase))).toEqual(starts)
})
