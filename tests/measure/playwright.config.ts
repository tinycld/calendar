// The speed measure of this package, with 5,000 events. The normal e2e run does not match `*.measure.ts`.
// See "Speed measure" in the README.
import { defineConfig } from '@playwright/test'
import base from '../../../../playwright.config'

// Not `defineConfig(base, …)`: that adds the projects to those of the app
export default defineConfig({
    ...base,
    // A trace takes time in each run
    use: { ...base.use, trace: 'off' },
    projects: [
        {
            name: 'measure',
            testDir: import.meta.dirname,
            testMatch: 'speed.measure.ts',
            testIgnore: [],
            outputDir: `${import.meta.dirname}/../../../../test-results/measure`,
        },
    ],
    // One browser at a time, so that a run does not compete with another run
    workers: 1,
    fullyParallel: false,
})
