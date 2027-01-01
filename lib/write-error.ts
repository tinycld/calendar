// The text of a failed write. A message of a rule or of the server is for a developer
import { FerrobaseError } from '@ferrobase/client'
import { UserError } from '@tinycld/core/client/lib/user-error'
import { timeoutError } from './write-timeout'

// Our server wrote the text of `rejected` for the user, and core has its own words for each other code here
const KEPT = new Set([
    'rejected',
    'offline',
    'unknown_outcome',
    'write_too_large',
    'closed',
    'signed_out',
    'other_user',
    'user_changed',
    'reauth_cancelled',
])

const TEXTS: Record<string, (action: string) => string> = {
    rule_denied: action => `You cannot ${action}. Your rights may have changed. Nothing changed.`,
    not_found: action => `You cannot ${action}: it is not there any more. Nothing changed.`,
}

const otherwise = (action: string) => `The server could not ${action}. Nothing changed. Try again.`

/** `error` with a text for the user. `action` says what the user did, such as "delete the event". */
export function writeError(error: unknown, action: string): unknown {
    const explained = timeoutError(error)
    if (!(explained instanceof FerrobaseError) || KEPT.has(explained.code)) return explained
    return new UserError((TEXTS[explained.code] ?? otherwise)(action))
}
