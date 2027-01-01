// `busy_status` of an event stores the `TRANSP` word of iCalendar, because CalDAV writes no other word into the text
// of a phone. Empty is Busy
export const BUSY_STATUS = { busy: 'OPAQUE', free: 'TRANSPARENT' } as const

export type BusyStatus = (typeof BUSY_STATUS)[keyof typeof BUSY_STATUS]

// A row can have another word: the column is a text. The form has only the two
export const busyStatusOf = (value: string | null | undefined): BusyStatus =>
    value === BUSY_STATUS.free ? BUSY_STATUS.free : BUSY_STATUS.busy
