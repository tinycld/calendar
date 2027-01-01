import { handleMutationErrorsWithForm } from '@tinycld/core/client/lib/errors'
import { type EventWrite, timeoutError, writeTimeoutError } from './write-timeout'

const show = (operation: string, error: unknown) =>
    handleMutationErrorsWithForm({ setError: () => {}, getValues: () => ({}), operation })(error)

/** The `onError` of a write of an event that no form shows. */
export const showWriteError = (write: EventWrite, guests: number | null) => (error: unknown) =>
    show(`${write} event`, writeTimeoutError(error, write, guests))

/** The `onError` of each other write that no form shows. */
export const showFailure = (operation: string) => (error: unknown) =>
    show(operation, timeoutError(error))
