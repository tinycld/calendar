// The speed of calendar with 5,000 events, on the built web app and a real server with a new data directory. The server
// gets the seed `test-many-events` while it runs, and each measure starts directly after it (G215: the server then has
// no statistics of the large tables). Each time is the min, middle and max of 20 runs. The page measures itself, so
// that no time of the test runner is in a number.
import { type Browser, type BrowserContext, expect, type Page, test } from '@playwright/test'
import {
    dropData,
    idleRssMb,
    load,
    newData,
    nextAddress,
    postJson,
    query,
    rssMb,
    type Server,
    seed,
    signIn,
    startServer,
    tableOf,
    USER,
    until,
} from './server'

const RUNS = 20
const DAY_MS = 86_400_000
const TODAY = Math.floor(Date.now() / DAY_MS) * DAY_MS
const MONTH = new Date(TODAY).toISOString().slice(0, 7)
const MONTH_PATH = '/a/calendar?view=month'
const LARGE_ICS_EVENTS = 100
const LARGE_ICS_BYTES = 100_000

const times = new Map<string, number[]>()
const facts: string[] = []
const keep = (name: string, ms: number) => times.set(name, [...(times.get(name) ?? []), ms])

let server: Server

// A signature of a month grid: each shown title of a load event and each "+N more". It is the same for the same data
const SIGNATURE = `() => [...document.querySelectorAll('[data-testid="month-view"] *')]
    .filter(el => el.children.length === 0)
    .map(el => el.textContent)
    .filter(text => /^Load event \\d+$|^\\+\\d+ more$/.test(text))
    .sort()
    .join('|')`

const signature = (page: Page) => page.evaluate<string>(`(${SIGNATURE})()`)

/**
 * The signature of a grid that did not change for 5 s. `not` is a signature of the view before. Not
 * `waitForFunction`: it evaluates a text, which the content security policy of the app refuses.
 */
function settled(page: Page, not = '') {
    let last = ''
    let since = Date.now()
    return until(
        'a grid that does not change',
        async () => {
            const now = await signature(page)
            if (now !== last) {
                last = now
                since = Date.now()
                return
            }
            return now !== '' && now !== not && Date.now() - since > 5000 ? now : undefined
        },
        { everyMs: 200, limitMs: 25_000 }
    )
}

// `from` is 'load' (the start of the navigation) or 'click' (the next press). The end is the first paint with the
// wanted grid, or with the title on top
const watcher = `({ from, wanted, title }) => {
    window.measured = new Promise(resolve => {
        let start = from === 'load' ? 0 : undefined
        const isShown = () => title === undefined
            ? (${SIGNATURE})() === wanted
            : [...document.querySelectorAll('[data-testid="month-view"] *')].some(el => {
                // On top, not only in the page: the grid stays mounted below the editor
                if (el.textContent !== title) return false
                const box = el.getBoundingClientRect()
                const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
                return box.width > 0 && hit !== null && (el.contains(hit) || hit.contains(el))
            })
        const observer = new MutationObserver(() => {
            if (start === undefined || !isShown()) return
            observer.disconnect()
            requestAnimationFrame(() => resolve(performance.now() - start))
        })
        if (from === 'click') {
            document.addEventListener('click', () => { start = performance.now() }, { capture: true, once: true })
        }
        observer.observe(document, { childList: true, subtree: true, characterData: true })
    })
}`

type Mark = { from: 'load' | 'click'; wanted?: string; title?: string }

const mark = (page: Page, what: Mark) => page.evaluate(`(${watcher})(${JSON.stringify(what)})`)
const measured = (page: Page) => page.evaluate<number>('window.measured')

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const field = (page: Page, name: string) => page.getByRole('textbox', { name, exact: true })
const loadEvent = (page: Page) => page.getByRole('button', { name: /^Load event / }).first()

const newContext = (browser: Browser, on: Server) =>
    browser.newContext({
        baseURL: on.url,
        viewport: { width: 1280, height: 720 },
        timezoneId: 'UTC',
        reducedMotion: 'reduce',
        extraHTTPHeaders: { 'X-Forwarded-For': nextAddress() },
    })

/** The sign-in lands on the week view of calendar. */
async function signInPage(context: BrowserContext) {
    const page = await context.newPage()
    // full load: the first load of the sign-in
    await page.goto('/a/calendar')
    await page.getByTestId('identifier').fill(USER.email)
    await page.getByTestId('login-password').fill(USER.password)
    await page.getByTestId('login-submit').click()
    await expect(page.getByTestId('calendar-date-label')).toBeVisible()
    return page
}

test.describe('5,000 events', () => {
    let calendar = ''
    let wanted = { current: '', next: '' }
    let saving: { context: BrowserContext; page: Page } | undefined

    test.beforeAll(async () => {
        facts.push(`load before: ${load()}`)
        server = await startServer(newData())
        await seed(server, 'test-many-events')
        const count = (sql: string, ...values: number[]) =>
            query<{ n: number }>(server, sql, ...values)[0]?.n
        const month = Date.parse(`${MONTH}-01T00:00:00Z`)
        const nextMonth = new Date(month)
        nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1)
        const all = count(
            "SELECT count(*) AS n FROM calendar_events WHERE title LIKE 'Load event %'"
        )
        const repeated = count(
            "SELECT count(*) AS n FROM calendar_events WHERE title LIKE 'Load event %' AND recurrence != ''"
        )
        const inMonth = count(
            "SELECT count(*) AS n FROM calendar_events WHERE title LIKE 'Load event %' AND start >= ? AND start < ?",
            month,
            nextMonth.getTime()
        )
        facts.push(`data: ${all} events, ${repeated} repeated, ${inMonth} start in ${MONTH}`)
        // Not `Load 1`: the saves of the form go there
        calendar =
            query<{ id: string }>(
                server,
                "SELECT id FROM calendar_calendars WHERE name = 'Load 2'"
            )[0]?.id ?? ''
    })

    test.afterAll(async () => {
        await saving?.context.close()
        await server.stop()
        dropData(server.data)
    })

    test('the idle memory and the signatures of the months', async ({ browser }) => {
        facts.push(
            `memory, idle, directly after the seed: ${(await idleRssMb(server)).toFixed(0)} MB`
        )
        const context = await newContext(browser, server)
        const page = await signInPage(context)
        // full load: the month page, as a link opens it
        await page.goto(MONTH_PATH)
        const current = await settled(page)
        await button(page, 'Next').click()
        wanted = { current, next: await settled(page, current) }
        facts.push(
            `signatures: current month ${wanted.current.split('|').length} entries, next ${wanted.next.split('|').length}`
        )
        await context.close()
    })

    for (let run = 1; run <= RUNS; run += 1) {
        test(`views, run ${run}`, async ({ browser }) => {
            const context = await newContext(browser, server)
            const page = await signInPage(context)
            await expect(loadEvent(page)).toBeVisible()

            await mark(page, { from: 'click', wanted: wanted.current })
            await button(page, 'Month').click()
            keep('month button to month events (week view open)', await measured(page))

            const what: Mark = { from: 'load', wanted: wanted.current }
            await page.addInitScript(
                `if (location.search.includes('view=month')) (${watcher})(${JSON.stringify(what)})`
            )
            // full load: the first Month view is the thing measured
            await page.goto(MONTH_PATH)
            keep('first Month view: navigation to events', await measured(page))
            if (run === 1)
                facts.push(`memory, after the first view: ${rssMb(server).toFixed(0)} MB`)

            await mark(page, { from: 'click', wanted: wanted.next })
            await button(page, 'Next').click()
            keep('next month: press to events', await measured(page))
            await context.close()
        })
    }

    for (let run = 1; run <= RUNS; run += 1) {
        test(`save, run ${run}`, async ({ browser }) => {
            if (saving === undefined) {
                const context = await newContext(browser, server)
                const page = await signInPage(context)
                // full load: the month page
                await page.goto(MONTH_PATH)
                await settled(page)
                saving = { context, page }
            }
            const { page } = saving
            const title = `Saved event ${run}`
            // A day for each save, and early in the day, so the cell shows it
            const day = `${MONTH}-${String(9 + run).padStart(2, '0')}`
            await page.getByText('+ Create', { exact: true }).click()
            await field(page, 'Title').fill(title)
            await field(page, 'Start date').fill(day)
            await field(page, 'Start time').fill('00:00')
            await field(page, 'End date').fill(day)
            await field(page, 'End time').fill('00:30')
            await mark(page, { from: 'click', title })
            await button(page, 'Save').click()
            keep('save: press Save to event in the grid', await measured(page))
        })
    }

    test('CalDAV: calendar-query, then PUT', async () => {
        const { token, id } = await signIn(server)
        const { password } = await postJson<{ password: string }>(
            server,
            '/api/auth/app-passwords',
            { name: 'Measure', scopes: ['dav'] },
            token
        )
        const authorization = `Basic ${Buffer.from(`${USER.email}:${password}`).toString('base64')}`
        const base = `${server.url}/dav/cal/${id}/calendar/${calendar}/`

        const now = new Date(TODAY)
        const from = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)
        const to = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)
        const report = async (name: string, range: string) => {
            const body = `<?xml version="1.0" encoding="utf-8"?>
<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
<d:prop><d:getetag/><c:calendar-data/></d:prop>
<c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT">${range}</c:comp-filter></c:comp-filter></c:filter>
</c:calendar-query>`
            for (let run = 1; run <= RUNS; run += 1) {
                const start = performance.now()
                // raw write: a phone reads over CalDAV, which no screen does
                const answer = await fetch(base, {
                    method: 'REPORT',
                    headers: { authorization, depth: '1', 'content-type': 'application/xml' },
                    body,
                })
                const text = await answer.text()
                keep(name, performance.now() - start)
                expect(answer.status, text.slice(0, 500)).toBe(207)
                if (run === 1) {
                    const events = text.split('BEGIN:VEVENT').length - 1
                    facts.push(`${name}: ${events} VEVENT, ${text.length} bytes`)
                }
            }
        }
        // Before the PUTs, so the calendar has the events of the seed only
        const range = `<c:time-range start="${stamp(from)}" end="${stamp(to)}"/>`
        await report('CalDAV calendar-query, time-range of one month, one calendar', range)
        await report('CalDAV calendar-query, whole calendar, one calendar', '')

        for (let run = 1; run <= RUNS; run += 1) {
            const uid = crypto.randomUUID()
            const start = performance.now()
            // raw write: a phone writes over CalDAV, which no screen does
            const answer = await fetch(`${base}${uid}.ics`, {
                method: 'PUT',
                headers: { authorization, 'content-type': 'text/calendar; charset=utf-8' },
                body: eventText(uid, `Put event ${run}`, TODAY + 12 * 3_600_000),
            })
            const text = await answer.text()
            keep('CalDAV PUT, one event', performance.now() - start)
            expect(answer.status, text.slice(0, 500)).toBe(201)
        }
        facts.push(`memory, at the end: ${rssMb(server).toFixed(0)} MB`)
    })

    // The memory of a second start, as the measure of the old stack read it
    test('the memory of a server that started again', async ({ browser }) => {
        await saving?.context.close()
        saving = undefined
        await server.stop()
        server = await startServer(server.data)
        facts.push(`memory, idle, second start: ${(await idleRssMb(server)).toFixed(0)} MB`)
        const context = await newContext(browser, server)
        const page = await signInPage(context)
        // full load: the month page
        await page.goto(MONTH_PATH)
        await expect(loadEvent(page)).toBeVisible()
        facts.push(`memory, second start, after the first view: ${rssMb(server).toFixed(0)} MB`)
        await context.close()
    })
})

const stamp = (ms: number) => `${new Date(ms).toISOString().slice(0, 19).replace(/[-:]/g, '')}Z`

function eventText(uid: string, title: string, start: number, ...more: string[]) {
    return [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//measure//EN',
        'BEGIN:VEVENT',
        `UID:${uid}`,
        `DTSTAMP:${stamp(Date.now())}`,
        `DTSTART:${stamp(start)}`,
        `DTEND:${stamp(start + 3_600_000)}`,
        `SUMMARY:${title}`,
        ...more,
        'END:VEVENT',
        'END:VCALENDAR',
        '',
    ].join('\r\n')
}

// A line of an iCalendar text has 75 octets at most
const folded = (line: string) => line.match(/.{1,74}/g)?.join('\r\n ') ?? line

test.describe('events with a large ics', () => {
    let large: Server

    test.beforeAll(async () => {
        large = await startServer(newData())
        await seed(large, 'test')
    })

    test.afterAll(async () => {
        await large.stop()
        dropData(large.data)
    })

    test(`the bytes of a month with ${LARGE_ICS_EVENTS} events`, async ({ browser }) => {
        const { token, id } = await signIn(large)
        const { password } = await postJson<{ password: string }>(
            large,
            '/api/auth/app-passwords',
            { name: 'Measure', scopes: ['dav'] },
            token
        )
        const authorization = `Basic ${Buffer.from(`${USER.email}:${password}`).toString('base64')}`
        const calendar = query<{ id: string }>(
            large,
            'SELECT id FROM calendar_calendars WHERE personal_for = ?',
            id
        )[0]?.id
        const note = folded(`X-MEASURE-NOTE:${'x'.repeat(LARGE_ICS_BYTES)}`)
        for (let n = 1; n <= LARGE_ICS_EVENTS; n += 1) {
            const uid = crypto.randomUUID()
            const day = Date.parse(`${MONTH}-01T00:00:00Z`) + (n % 28) * DAY_MS
            // raw write: only a phone gives an event an `ics`
            const answer = await fetch(
                `${large.url}/dav/cal/${id}/calendar/${calendar}/${uid}.ics`,
                {
                    method: 'PUT',
                    headers: { authorization, 'content-type': 'text/calendar' },
                    body: eventText(uid, `Large ${n}`, day + 12 * 3_600_000, note),
                }
            )
            expect(answer.status, await answer.text()).toBe(201)
        }
        const stored = query<{ n: number; bytes: number }>(
            large,
            'SELECT count(*) AS n, sum(length(ics)) AS bytes FROM calendar_events WHERE length(ics) >= ?',
            LARGE_ICS_BYTES
        )[0]
        facts.push(`ics in the database: ${stored?.n} events, ${stored?.bytes} bytes`)

        const context = await newContext(browser, large)
        let socket = 0
        let http = 0
        let withIcs = 0
        const titles: string[] = []
        const received = (payload: string | Buffer) => {
            if (payload.includes('BEGIN:VCALENDAR') || payload.includes('X-MEASURE-NOTE')) {
                withIcs += 1
            }
            return Buffer.byteLength(payload)
        }
        context.on('page', page => {
            page.on('websocket', ws =>
                ws.on('framereceived', ({ payload }) => {
                    socket += received(payload)
                    for (const [, title] of String(payload).matchAll(/"title":"(Large \d+)"/g)) {
                        titles.push(title ?? '')
                    }
                })
            )
            page.on('response', async response => {
                if (!new URL(response.url()).pathname.startsWith('/api/')) return
                http += received(await response.body())
            })
        })
        const page = await signInPage(context)
        await button(page, 'Month').click()
        // The screen cannot say that each row is there: a cell shows three events and counts the rest of what it has
        await expect.poll(() => new Set(titles).size).toBe(LARGE_ICS_EVENTS)
        facts.push(
            `month with ${LARGE_ICS_EVENTS} large ics: ${socket} bytes on the socket, ${titles.length} rows of these events, ${http} bytes of /api, frames or bodies with ics text: ${withIcs}`
        )
        await context.close()
    })
})

test.afterAll(() => {
    console.log([...tableOf(times), ...facts, `load after: ${load()}`].join('\n'))
})
