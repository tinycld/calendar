// A write with very many rows can end in `hook_timeout`, and then it changes nothing. This gives it a text for the
// user, until G199 of Ferrobase. At the pin that corrects G199, this file and its calls go
import { UserError } from '@tinycld/core/client/lib/user-error'
import { MOST_GUESTS_IN_A_WRITE } from '../shared/write-limits'

/** `move` and `resize` are a drag of a block. */
export type EventWrite = 'create' | 'change' | 'delete' | 'move' | 'resize'

/** What each write does, for the text of a failure. */
export const EVENT_ACTIONS: Record<EventWrite, string> = {
    create: 'add the event',
    change: 'save the event',
    delete: 'delete the event',
    move: 'move the event',
    resize: 'change the length of the event',
}

const FINISH = 'The server could not finish this in time. Try again. Nothing changed.'

// The app does not split such a write: a part of it would invite some guests and not others, or show a private event to
// some of them, and no screen could say which
const ADVICE = {
    create: `Save it with at most ${MOST_GUESTS_IN_A_WRITE} guests, then add the others.`,
    change: `Add or remove at most ${MOST_GUESTS_IN_A_WRITE} guests in one save. To change the event itself, first remove guests until at most ${MOST_GUESTS_IN_A_WRITE} are left.`,
    delete: `First remove guests in groups until at most ${MOST_GUESTS_IN_A_WRITE} are left, then delete the event.`,
}

const COUNT = {
    create: 'This save adds',
    change: 'This save changes',
    delete: 'This event has',
}

const DRAGGED = {
    move: 'move the event',
    resize: 'change the length of the event',
}

function textOf(write: EventWrite, guests: number | null) {
    // A drag does not know the guests
    if (write === 'move' || write === 'resize') {
        return `The server could not ${DRAGGED[write]} in time. If it has very many guests, remove some of them in the event form first. Nothing changed.`
    }
    if (guests === null || guests <= MOST_GUESTS_IN_A_WRITE) return FINISH
    return `${COUNT[write]} ${guests.toLocaleString('en-US')} guests. That is too much for one step. ${ADVICE[write]} Nothing changed.`
}

const isTimeout = (error: unknown) =>
    error instanceof Error && 'code' in error && error.code === 'hook_timeout'

/** `error`, or for a write of an event that did not end in time an error with a text for the user. */
export function writeTimeoutError(error: unknown, write: EventWrite, guests: number | null) {
    return isTimeout(error) ? new UserError(textOf(write, guests)) : error
}

/** The same for each other write, such as one of the settings of a calendar. */
export function timeoutError(error: unknown) {
    return isTimeout(error) ? new UserError(FINISH) : error
}

interface GuestChange {
    stored: number
    added: number
    removed: number
    /** True for a change of the visibility or of the calendar, which goes over each guest row */
    touchesAll: boolean
}

/** The guest rows that a save of an event goes over. */
export function guestsOfChange({ stored, added, removed, touchesAll }: GuestChange) {
    // A removed row is one of the stored ones, and each row is counted one time
    return touchesAll ? stored + added : added + removed
}
