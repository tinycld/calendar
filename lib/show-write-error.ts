import { handleMutationErrorsWithForm } from '@tinycld/core/client/lib/errors'
import { type EventWrite, writeTimeoutError } from './write-timeout'

/** The `onError` of a write of an event that no form shows. */
export const showWriteError = (write: EventWrite, guests: number | null) => (error: unknown) =>
    handleMutationErrorsWithForm({
        setError: () => {},
        getValues: () => ({}),
        operation: `${write} event`,
    })(writeTimeoutError(error, write, guests))
