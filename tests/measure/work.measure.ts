// The jobs and hooks of calendar on a real server with 5,000 events, first directly after the seed (G215: the server
// then has no statistics of the large tables) and then after a second start. The times of hooks and jobs are those of
// the log of the server. Not a Playwright file: a job starts at the next minute, which is longer than a test can take.
// See "Speed measure" in the README.
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { fileURLToPath } from 'node:url'
import type { Connection, Row, WriteOp } from '@ferrobase/client'
import { transformSync } from 'esbuild'
import {
    MOST_EVENTS_IN_A_WRITE,
    MOST_PRIVATE_EVENTS_IN_A_WRITE,
} from '../../shared/write-limits.ts'
import {
    dropData,
    load,
    newData,
    query,
    type Server,
    type Span,
    seed,
    signIn,
    startServer,
    tableOf,
    until,
} from './server.ts'

// `@ferrobase/client` is a link to a directory beside the app: plain Node finds its peers only from the app, and it
// cannot strip all of its TypeScript. Vite does both by itself
registerHooks({
    resolve(specifier, context, next) {
        try {
            return next(specifier, context)
        } catch (error) {
            if (specifier.startsWith('.')) throw error
            return next(specifier, { ...context, parentURL: import.meta.url })
        }
    },
    load(url, context, next) {
        if (!url.includes('/ferrobase/client/src/')) return next(url, context)
        const source = readFileSync(fileURLToPath(url), 'utf8')
        const { code } = transformSync(source, { loader: 'ts', format: 'esm' })
        return { format: 'module', source: code, shortCircuit: true }
    },
})
const { connect, newId } = await import('@ferrobase/client')

const RUNS = 20
const HOUR = 3_600_000
const MINUTE = 60_000
const EVENTS = 'calendar/events'
const DUE = 1_000
const LARGE = 5_000

const say = (line: string) => process.stdout.write(`${line}\n`)
const ms = (value: number) => `${value.toFixed(1)} ms`

interface Session {
    server: Server
    connection: Connection
    user: string
}

async function session(server: Server): Promise<Session> {
    const { token, id } = await signIn(server)
    const url = `${server.url.replace(/^http/, 'ws')}/ws`
    const connection = connect({ url, auth: () => token })
    await until('the sync connection', () => (connection.status() === 'open' ? true : undefined))
    return { server, connection, user: id }
}

const insert = (collection: string, row: Row): WriteOp => ({ op: 'insert', collection, row })

const write = ({ connection }: Session, ops: WriteOp[]) =>
    connection.write(ops, { jsonFields: new Set() })

async function newCalendar(on: Session, name: string) {
    const id = newId()
    await write(on, [insert('calendar/calendars', { id, owner: on.user, name })])
    return id
}

function events(calendar: string, count: number, more: Row = {}) {
    const start = Date.now() + HOUR
    return Array.from({ length: count }, () => {
        const id = newId()
        const row = {
            id,
            calendar,
            title: 'Measure',
            start,
            ends: start + HOUR,
            ical_uid: id,
            reminder_minutes: 10,
            ...more,
        }
        return insert(EVENTS, row)
    })
}

async function fill(on: Session, calendar: string, count: number, more: Row = {}) {
    for (let done = 0; done < count; done += MOST_EVENTS_IN_A_WRITE) {
        await write(on, events(calendar, Math.min(MOST_EVENTS_IN_A_WRITE, count - done), more))
    }
}

const jobsAfter = ({ server }: Session, mark: number, job: string) =>
    server.spans.slice(mark).filter(span => span.job === job)

const jobLine = (runs: Span[]) => {
    const first = Math.min(...runs.map(run => run.at - run.ms))
    const last = Math.max(...runs.map(run => run.at))
    const sum = runs.reduce((total, run) => total + run.ms, 0)
    const most = Math.max(...runs.map(run => run.ms))
    return `${runs.length} runs, ${ms(sum)} in all, longest ${ms(most)}, ${ms(last - first)} from the first start to the last end`
}

async function reminderJobWithNothing(on: Session) {
    const mark = on.server.spans.length
    const run = await until('a run of the reminder job', () => {
        const [first] = jobsAfter(on, mark, 'calendar.reminders')
        return first
    })
    say(`reminder job, no due row: ${ms(run.ms)} (${run.outcome})`)
}

async function reminderJob(on: Session) {
    const calendar = await newCalendar(on, 'Due')
    await fill(on, calendar, DUE)
    const count = (sql: string) =>
        query<{ n: number }>(on.server, sql, calendar, Date.now())[0]?.n ?? 0
    const ofCalendar = `FROM calendar_event_reminders WHERE event IN
        (SELECT id FROM calendar_events WHERE calendar = ?) AND at <= ?`
    // The rows are made due in one statement, so one minute of the schedule sees all of them
    const mark = on.server.spans.length
    const warned = on.server.warnings.length
    query(
        on.server,
        `UPDATE calendar_event_reminders SET at = ? WHERE event IN
            (SELECT id FROM calendar_events WHERE calendar = ?) RETURNING id`,
        Date.now() - 1_000,
        calendar
    )
    const due = count(`SELECT count(*) AS n ${ofCalendar}`)
    const unsent = () =>
        query<{ n: number }>(
            on.server,
            `SELECT count(*) AS n FROM calendar_events WHERE calendar = ? AND id NOT IN
                (SELECT record_id FROM core_notifications WHERE type = 'calendar_reminder')`,
            calendar
        )[0]?.n
    // A job that waits or runs. The log has a run only at its end, and the last row of a run is done
    // before core delivers its notification
    const openJobs = () =>
        query<{ name: string; state: string; n: number }>(
            on.server,
            `SELECT name, state, count(*) AS n FROM _jobs WHERE state IN ('waiting', 'running')
                AND (name LIKE '%calendar.reminders' OR name LIKE '%notify.deliver')
                GROUP BY name, state`
        )
    await until('the due reminders', () =>
        count(`SELECT count(*) AS n ${ofCalendar}`) === 0 ? true : undefined
    )
    const lastRow = Date.now()
    say(`at the last row: ${unsent()} events with no notification, open jobs:`)
    say(`  ${JSON.stringify(openJobs())}`)
    await until('the jobs of the reminders', () => (openJobs().length === 0 ? true : undefined))
    say(`  all jobs ended ${ms(Date.now() - lastRow)} later`)
    // The log comes from another pipe than the database
    let seen = 0
    let since = Date.now()
    await until('the log of the runs', () => {
        const runs = jobsAfter(on, mark, 'calendar.reminders').length
        if (runs !== seen) {
            seen = runs
            since = Date.now()
        }
        return runs > 0 && Date.now() - since > 2_000 ? true : undefined
    })
    say(`reminder job, ${due} due rows: ${jobLine(jobsAfter(on, mark, 'calendar.reminders'))}`)
    for (const run of jobsAfter(on, mark, 'calendar.reminders')) {
        say(`  run: ${ms(run.ms)}, ${run.outcome}`)
    }
    const missing = unsent()
    say(`  events with no reminder notification: ${missing}`)
    for (const line of on.server.warnings.slice(warned)) say(`  log: ${line.slice(0, 700)}`)
    return missing
}

/** Writes of private events, as many as the promise of one write, and the hooks of the events for each write. */
async function busyCopies(on: Session, visibility: 'private' | 'default') {
    const calendar = await newCalendar(on, `Busy ${visibility}`)
    const times = new Map<string, number[]>()
    const keep = (name: string, value: number) =>
        times.set(name, [...(times.get(name) ?? []), value])
    let shape = ''
    let failed = 0
    for (let run = 1; run <= RUNS; run += 1) {
        const mark = on.server.spans.length
        const ops = events(calendar, MOST_PRIVATE_EVENTS_IN_A_WRITE, { visibility })
        const start = performance.now()
        try {
            await write(on, ops)
        } catch (error) {
            failed += 1
            say(`  a write failed: ${error instanceof Error ? error.message : String(error)}`)
            continue
        }
        keep('the write, as the client waits', performance.now() - start)
        // The log comes from another pipe than the answer
        const hooks = await until('the log of the hooks', () => {
            const found = on.server.spans
                .slice(mark)
                .filter(span => span.kind === 'before_commit' && span.collection === EVENTS)
            return found.length > 0 ? found : undefined
        })
        const total = (list: Span[], of: 'ms' | 'cpuMs') =>
            list.reduce((sum, span) => sum + span[of], 0)
        const top = hooks.filter(span => span.depth === Math.min(...hooks.map(h => h.depth)))
        // The busy copy hook is the first `beforeCommit` of the events that the package registers
        keep('busy copy hook, wall', top[0]?.ms ?? 0)
        keep('busy copy hook, CPU', top[0]?.cpuMs ?? 0)
        keep('all beforeCommit hooks of the events, wall', total(top, 'ms'))
        keep('all beforeCommit hooks of the events, CPU', total(hooks, 'cpuMs'))
        shape ||= hooks.map(h => `${h.depth}:${h.ms.toFixed(1)}/${h.cpuMs.toFixed(1)}`).join(' ')
    }
    say(
        `${RUNS} writes of ${MOST_PRIVATE_EVENTS_IN_A_WRITE} events, visibility ${visibility}: ${failed} failed`
    )
    say(`  hooks of the first write (depth:wall/CPU): ${shape}`)
    for (const line of tableOf(times)) say(line)
}

async function deleteJob(on: Session) {
    const calendar = await newCalendar(on, 'Large')
    await fill(on, calendar, LARGE, { reminder_minutes: 0 })
    const mark = on.server.spans.length
    const start = performance.now()
    await on.connection.call('calendar.deleteCalendar', { calendar })
    const answered = performance.now() - start
    await until('the delete of the calendar', () => {
        const [row] = query(on.server, 'SELECT 1 FROM calendar_calendars WHERE id = ?', calendar)
        return row === undefined ? true : undefined
    })
    const gone = performance.now() - start
    const runs = await until('the log of the job', () => {
        const found = jobsAfter(on, mark, 'calendar.delete')
        return found.length > 0 ? found : undefined
    })
    say(
        `delete job, ${LARGE} events: answer ${ms(answered)}, calendar gone after ${ms(gone)}; ${jobLine(runs)}`
    )
}

// No file of `server/` has SQL of its own. These are the reads of the jobs and hooks, written as SQL by hand, so the plan
// can differ from that of the server
const READS = {
    'due reminders': `SELECT id FROM calendar_event_reminders WHERE at <= 1 AND (tried IS NULL OR tried < 1)
        AND occurrence <> 0 ORDER BY tried, at, id LIMIT 200`,
    'reminders of events': `SELECT id FROM calendar_event_reminders WHERE event IN ('a', 'b') LIMIT 2`,
    'events of a calendar to delete': `SELECT id FROM calendar_events WHERE calendar = 'a' AND is_busy_copy = 0 LIMIT 50`,
    'busy copies of events': `SELECT id FROM calendar_events WHERE busy_for IN ('a', 'b') LIMIT 2`,
    'guests of events': `SELECT id FROM calendar_guests WHERE event IN ('a', 'b') LIMIT 10000`,
}

function plans({ server }: Session) {
    const [hasStats] = query(server, "SELECT 1 FROM sqlite_master WHERE name = 'sqlite_stat1'")
    const stats = hasStats
        ? query<{ idx: string; stat: string }>(
              server,
              "SELECT idx, stat FROM sqlite_stat1 WHERE tbl IN ('calendar_events', 'calendar_event_reminders')"
          )
        : []
    say(
        `statistics of events and reminders: ${stats.map(s => `${s.idx}=${s.stat}`).join('; ') || 'none'}`
    )
    for (const [name, sql] of Object.entries(READS)) {
        const plan = query<{ detail: string }>(server, `EXPLAIN QUERY PLAN ${sql}`)
        const start = performance.now()
        query(server, sql)
        say(`  ${name}: ${plan.map(p => p.detail).join('; ')} (${ms(performance.now() - start)})`)
    }
}

async function phase(server: Server, name: string) {
    say(`\n== ${name} (load ${load()})`)
    const on = await session(server)
    await reminderJobWithNothing(on)
    plans(on)
    await reminderJob(on)
    await busyCopies(on, 'private')
    await busyCopies(on, 'default')
    await deleteJob(on)
    plans(on)
    on.connection.close()
}

async function main() {
    const data = newData()
    say(`load before: ${load()}`)
    let server = await startServer(data)
    try {
        await seed(server, 'test-many-events')
        await phase(server, 'a new server, directly after the seed')

        await server.stop()
        server = await startServer(data)
        const again = await session(server)
        // The server runs `PRAGMA optimize` before a write
        await newCalendar(again, 'First write')
        again.connection.close()
        await phase(server, 'after a second start and one write')

        await server.stop()
        say('\n== the limit of the hooks divided by 4')
        server = await startServer(data, ['--before-commit-limit-ms', '25'])
        const quarter = await session(server)
        await busyCopies(quarter, 'private')
        quarter.connection.close()
    } finally {
        await server.stop()
        dropData(data)
        say(`load after: ${load()}`)
    }
}

// The jobs start by the minute: nothing here is shorter than one minute
say(`each wait for a job can take up to ${MINUTE / 1_000} s`)
await main()
