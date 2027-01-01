/**
 * The most guests that one write adds, removes or changes with its event: a save, a change of the visibility, and a
 * delete. The audit log and the copy of the mark of a private event run for each guest row, and all `beforeCommit` hooks
 * of a collection share 100 ms of CPU (G199). This number passed with a limit of 25 ms, so it has a margin of 4 for a
 * slow server. Measure it again before you make it larger.
 */
export const MOST_GUESTS_IN_A_WRITE = 150

/**
 * The most events that one write can hold, each with a reminder and none private. A test, a seed and an import write in
 * parts of this size, or of `MOST_PRIVATE_EVENTS_IN_A_WRITE` when an event can be private.
 *
 * All `beforeCommit` hooks of a collection share 100 ms of CPU, and the limit does not grow with the rows of a write
 * (G199). With a limit of 25 ms, a margin of 4 for a slow server, 125 passed each time on an M4 Pro, and 150 did not.
 * This is that number rounded down. Measure it again before you make it larger.
 */
export const MOST_EVENTS_IN_A_WRITE = 100

/**
 * The same for private events with a reminder. Each one also has a busy copy, which is a second row. With a limit of
 * 25 ms, 60 passed each time and 75 did not.
 */
export const MOST_PRIVATE_EVENTS_IN_A_WRITE = 50

/**
 * Interim for G199: the delete of a calendar removes its events and their guests in one transaction. So a direct delete
 * takes at most this number of rows, events (busy copies counted) and guests together. `calendar.deleteCalendar` does a
 * larger one with a job, and no transaction of the job is larger. A phone gets a refusal.
 *
 * With a limit of 25 ms of CPU, a margin of 4 for a slow server, these passed each time: 175 public events, 240 rows of
 * private events, 125 rows with guests. The bound is the smallest one, rounded down. It goes at the pin that has the fix.
 */
export const MOST_ROWS_DELETED_AT_ONCE = 100
