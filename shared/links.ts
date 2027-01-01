// The links of a notification. Core has no helper for a `path` in server code: CONVERSION.md, "Notification of the
// server", says to write `/a/<package>`, and the app changes it to the address that the page has in the build
const HOME = '/a/calendar'

export const CALENDAR_PATH = HOME

/** Opens one event, or one instance of a series. The client finds the day from `at`: the server knows no zone of the user. */
export const eventPath = (eventId: string, at: number) =>
    `${HOME}?view=day&event=${encodeURIComponent(eventId)}&at=${at}`

export const UNTITLED = 'Untitled event'
export const titleOf = (title: string | null | undefined) => title?.trim() || UNTITLED
