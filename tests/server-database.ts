// The database file of a test server. A test uses it to count rows that no user reads, and to make a delete of the
// server fail. `server.records` gives one row by its id only
import { globSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { startCoreServer, startWithJobs, type TestServer } from '@tinycld/core/server-test-helpers'

export interface ServerWithDatabase {
    server: TestServer
    /** A write here passes no rule and no hook of the server. */
    withDatabase<T>(run: (database: DatabaseSync) => T): T
}

export async function startWithDatabase(
    settings?: Record<string, string>
): Promise<ServerWithDatabase> {
    // `startWithJobs` gives the server a temporary directory of its own, where its database is
    let directory = ''
    const server = await startWithJobs(() => {
        directory = process.env.TMPDIR ?? ''
        return startCoreServer('test', settings)
    })
    const found = globSync(join(directory, '*/db/data.sqlite'))
    const [path] = found
    if (path === undefined || found.length > 1) {
        await server.stop()
        throw new Error(`the test server has ${found.length} databases, and the test needs one`)
    }
    return {
        server,
        withDatabase(run) {
            const database = new DatabaseSync(path)
            try {
                // A job of the server can hold the writer, and with no wait SQLite fails at once
                database.exec('PRAGMA busy_timeout = 20000')
                return run(database)
            } finally {
                database.close()
            }
        },
    }
}
