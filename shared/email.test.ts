import { expect, test } from 'vitest'
import { guestEmail } from './email'

test('cuts the spaces and lowers the ASCII letters only', () => {
    expect(guestEmail('  Ann.Lee@X.ORG \n')).toBe('ann.lee@x.org')
    expect(guestEmail('ÉVA@x.org')).toBe('Éva@x.org')
})
