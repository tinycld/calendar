import { handleMutationErrorsWithForm } from '@tinycld/core/client/lib/errors'
import { writeError } from './write-error'
import { EVENT_ACTIONS, type EventWrite, writeTimeoutError } from './write-timeout'

const show = (operation: string, error: unknown) =>
    handleMutationErrorsWithForm({ setError: () => {}, getValues: () => ({}), operation })(error)

/** The `onError` of a write of an event that no form shows. */
export const showWriteError = (write: EventWrite, guests: number | null) => (error: unknown) =>
    show(
        `${write} event`,
        writeError(writeTimeoutError(error, write, guests), EVENT_ACTIONS[write])
    )

/** The `onError` of each other write that no form shows. */
export const showFailure = (operation: string, action: string) => (error: unknown) =>
    show(operation, writeError(error, action))
