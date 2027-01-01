// A real `ferrobase serve` on a data directory of its own, for the measures. The harness of the e2e specs cannot do this:
// its test server has no data directory that stays for a second start.
//
// A measure waits with a timer on purpose: it reads the server from outside and changes nothing of it.
import { execFile, execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { loadavg, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { DatabaseSync } from 'node:sqlite'
import { promisify } from 'node:util'
import { outDirsOf } from '../../../../scripts/out-dirs.mjs'

const APP = resolve(import.meta.dirname, '../../../..')
const FERROBASE = process.env.FERROBASE_BIN ?? resolve(APP, '../ferrobase/ferrobase')
const BUILD = resolve(APP, process.env.TINYCLD_E2E_BUILD ?? outDirsOf(APP).build)

export const USER = { email: 'user@tinycld.org', password: 'TestUser1234!' }

/** One run of a hook or of a job, as the log of the server has it. */
export interface Span {
    kind: 'before_commit' | 'job'
    at: number
    collection: string
    job: string
    request: string
    depth: number
    ms: number
    cpuMs: number
    outcome: string
}

export interface Server {
    url: string
    data: string
    pid: number
    spans: Span[]
    /** The lines of the log at warn and error level, as the server writes them. */
    warnings: string[]
    stop(): Promise<void>
}

export const newData = () => mkdtempSync(join(tmpdir(), 'tinycld-measure-'))

export const dropData = (data: string) => rmSync(data, { recursive: true, force: true })

/** Calls `read` each `everyMs` until it gives a value. */
export function until<T>(
    what: string,
    read: () => T | undefined | Promise<T | undefined>,
    { everyMs = 20, limitMs = 180_000 } = {}
): Promise<T> {
    const end = Date.now() + limitMs
    return new Promise((done, fail) => {
        let isReading = false
        const timer = setInterval(async () => {
            if (isReading) return
            isReading = true
            try {
                const value = await read()
                if (value !== undefined) {
                    clearInterval(timer)
                    done(value)
                } else if (Date.now() > end) {
                    throw new Error(`waited too long for ${what}`)
                }
            } catch (error) {
                clearInterval(timer)
                fail(error)
            }
            isReading = false
        }, everyMs)
    })
}

function freePort(): Promise<number> {
    return new Promise(done => {
        const probe = createServer()
        probe.listen(0, '127.0.0.1', () => {
            const address = probe.address()
            const port = typeof address === 'object' && address ? address.port : 0
            probe.close(() => done(port))
        })
    })
}

function spanOf(line: string): Span | undefined {
    if (!line.includes('"kind":')) return
    const { timestamp, span } = JSON.parse(line)
    if (span?.kind !== 'before_commit' && span?.kind !== 'job') return
    return {
        kind: span.kind,
        at: Date.parse(timestamp),
        collection: span.collection ?? '',
        job: span.job ?? '',
        request: span.request_id ?? '',
        depth: span.depth,
        ms: span.duration_us / 1000,
        cpuMs: (span.cpu_us ?? 0) / 1000,
        outcome: span.outcome,
    }
}

export async function startServer(data: string, more: string[] = []): Promise<Server> {
    const port = await freePort()
    const url = `http://localhost:${port}`
    const child = spawn(
        FERROBASE,
        [
            'serve',
            '--app',
            APP,
            '--data',
            data,
            '--prebuilt',
            BUILD,
            '--port',
            String(port),
            '--public-url',
            url,
            // Each browser context gives its own address, as each device of a person has one
            '--trusted-proxy',
            '127.0.0.1/32',
            '--log-format',
            'json',
            ...more,
        ],
        { cwd: APP, stdio: ['ignore', 'pipe', 'pipe'] }
    )
    const spans: Span[] = []
    const exited = new Promise<void>(done => child.once('exit', () => done()))
    const warnings: string[] = []
    createInterface({ input: child.stderr }).on('line', line => {
        if (line.includes('"level":"WARN"') || line.includes('"level":"ERROR"')) warnings.push(line)
        const span = spanOf(line)
        if (span) spans.push(span)
    })
    const ready = new Promise<void>((done, fail) => {
        createInterface({ input: child.stdout }).on('line', line => {
            if (line.includes('"event":"ready"')) done()
        })
        exited.then(() => fail(new Error(`the server stopped with ${child.exitCode}`)))
    })
    await ready
    return {
        url,
        data,
        pid: child.pid ?? 0,
        spans,
        warnings,
        async stop() {
            child.kill('SIGTERM')
            await exited
        },
    }
}

/** Seeds through the control socket of the server, so the server that ran before the seed is the one that serves it. */
export async function seed({ data }: Server, env: string): Promise<void> {
    await promisify(execFile)(FERROBASE, [
        'seed',
        '--app',
        APP,
        '--data',
        data,
        '--env',
        env,
        '--production-seed',
    ])
}

export function query<T>({ data }: Server, sql: string, ...values: (string | number)[]): T[] {
    const database = new DatabaseSync(join(data, 'db/data.sqlite'))
    try {
        database.exec('PRAGMA busy_timeout = 20000')
        return database.prepare(sql).all(...values) as T[]
    } finally {
        database.close()
    }
}

export const rssMb = ({ pid }: Server) =>
    Number(execFileSync('ps', ['-o', 'rss=', '-p', String(pid)]).toString()) / 1024

/** The memory of a server at rest: six reads, half a second apart, within 1 MB. */
export function idleRssMb(server: Server): Promise<number> {
    const reads: number[] = []
    return until(
        'a quiet server',
        () => {
            reads.push(rssMb(server))
            const last = reads.slice(-6)
            const isStill = Math.max(...last) - Math.min(...last) < 1
            return last.length === 6 && isStill ? last.at(-1) : undefined
        },
        { everyMs: 500 }
    )
}

let addresses = 0

export const nextAddress = () => {
    addresses += 1
    return `198.18.${addresses >> 8}.${addresses & 255}`
}

export async function postJson<T>(
    server: Server,
    path: string,
    body: unknown,
    token?: string
): Promise<T> {
    // raw write: the sign-in and the app password of a measure, not the thing measured; no screen gives a script a token
    const answer = await fetch(`${server.url}${path}`, {
        method: 'POST',
        headers: {
            'content-type': 'application/json',
            'x-forwarded-for': nextAddress(),
            ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(body),
    })
    const text = await answer.text()
    if (!answer.ok) throw new Error(`${path}: ${answer.status} ${text.slice(0, 500)}`)
    return JSON.parse(text) as T
}

export async function signIn(server: Server): Promise<{ token: string; id: string }> {
    const answer = await postJson<{ accessToken: string; user: { id: string } }>(
        server,
        '/api/auth/sign-in',
        { name: USER.email, password: USER.password }
    )
    return { token: answer.accessToken, id: answer.user.id }
}

export function middleOf(values: number[]) {
    const sorted = values.toSorted((a, b) => a - b)
    const half = sorted.length / 2
    return ((sorted[Math.ceil(half) - 1] ?? Number.NaN) + (sorted[Math.floor(half)] ?? 0)) / 2
}

export function tableOf(times: Map<string, number[]>) {
    const lines = [...times].map(([name, values]) => {
        const row = [Math.min(...values), middleOf(values), Math.max(...values)]
        return `| ${name} | ${values.length} | ${row.map(v => v.toFixed(1)).join(' | ')} |`
    })
    return ['| Measure, ms | Runs | Min | Middle | Max |', '|---|---|---|---|---|', ...lines]
}

export const load = () =>
    loadavg()
        .map(value => value.toFixed(1))
        .join(' ')
