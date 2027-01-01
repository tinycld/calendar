/**
 * The most private events that one write can hold. A test, a seed and an import write in parts of this size.
 *
 * All `beforeCommit` hooks of a collection share 100 ms of CPU, and the limit does not grow with the rows of a write
 * (G199). A private event costs about four times a public one: its busy copy is a second row. This number passed with a
 * limit of 25 ms, so it has a margin of 4 for a slow server. Measure it again before you make it larger.
 */
export const MOST_PRIVATE_EVENTS_IN_A_WRITE = 50
