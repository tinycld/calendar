/** The IANA zone of the device, which a new event gets. */
export const deviceZone = () => new Intl.DateTimeFormat('en-US').resolvedOptions().timeZone
