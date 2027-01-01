/** The form of an address in a guest row: ASCII lower case, with no spaces at its ends. */
export const guestEmail = (email: string) =>
    email.trim().replace(/[A-Z]+/g, letters => letters.toLowerCase())
