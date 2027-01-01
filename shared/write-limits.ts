/**
 * The most guests that one write adds, removes or changes with its event: a save, a change of the visibility, and a
 * delete. The audit log and the copy of the mark of a private event run for each guest row, and all `beforeCommit` hooks
 * of a collection share 100 ms of CPU (G199). This number passed with a limit of 25 ms, so it has a margin of 4 for a
 * slow server. Measure it again before you make it larger.
 */
export const MOST_GUESTS_IN_A_WRITE = 150
