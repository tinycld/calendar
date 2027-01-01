// A write of an event with very many guests can end in `hook_timeout`, and then it changes nothing. This gives it a text
// for the user, until G199 of Ferrobase. At the pin that corrects G199, this file and its calls go
import { UserError } from '@tinycld/core/client/lib/user-error'
import { MOST_GUESTS_IN_A_WRITE } from '../shared/write-limits'

export type EventWrite = 'create' | 'change' | 'delete'

// The app does not split such a write: a part of it would invite some guests and not others, or show a private event to
// some of them, and no screen could say which
const ADVICE: Record<EventWrite, string> = {
    create: `Save it with at most ${MOST_GUESTS_IN_A_WRITE} guests, then add the others.`,
    change: `Add or remove at most ${MOST_GUESTS_IN_A_WRITE} guests in one save. To change the event itself, first remove guests until at most ${MOST_GUESTS_IN_A_WRITE} are left.`,
    delete: `First remove guests in groups until at most ${MOST_GUESTS_IN_A_WRITE} are left, then delete the event.`,
}

function textOf(write: EventWrite, guests: number | null) {
    // The drag of a block, which does not know the guests
    if (guests === null) {
        return 'The server could not move the event in time. If it has very many guests, remove some of them in the event form first. Nothing changed.'
    }
    if (guests <= MOST_GUESTS_IN_A_WRITE) {
        return 'The server could not finish this in time. Try again. Nothing changed.'
    }
    return `This event has ${guests.toLocaleString('en-US')} guests. That is too much for one step. ${ADVICE[write]} Nothing changed.`
}

const isTimeout = (error: unknown) =>
    error instanceof Error && 'code' in error && error.code === 'hook_timeout'

/** `error`, or for a write that did not end in time an error with a text for the user. */
export function writeTimeoutError(error: unknown, write: EventWrite, guests: number | null) {
    return isTimeout(error) ? new UserError(textOf(write, guests)) : error
}
