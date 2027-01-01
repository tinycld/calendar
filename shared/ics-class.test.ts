import { describe, expect, test } from 'vitest'
import { classOf, visibilityOfText } from './ics-class'

const text = (...lines: string[]) =>
    ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', ...lines, 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n')

describe('classOf', () => {
    test('reads the line CLASS', () => {
        expect(classOf(text('CLASS:PRIVATE'))).toBe('private')
        expect(classOf(text('CLASS:CONFIDENTIAL'))).toBe('private')
        expect(classOf(text('CLASS:PUBLIC'))).toBe('public')
    })

    test('joins folded lines', () => {
        expect(classOf(text('CLASS:PRIV', ' ATE'))).toBe('private')
        expect(classOf(text('CLA', '\tSS:CONFI', ' DENTIAL'))).toBe('private')
        expect(classOf('BEGIN:VEVENT\nCLA\n SS:PRIVATE\nEND:VEVENT\n')).toBe('private')
    })

    test('takes any case and parameters', () => {
        expect(classOf(text('class:private'))).toBe('private')
        expect(classOf(text('Class;X-A="a:b":Public'))).toBe('public')
    })

    test('counts an unknown class as private (RFC 5545)', () => {
        expect(classOf(text('CLASS:X-SECRET'))).toBe('private')
        expect(classOf(text('CLASS:'))).toBe('private')
    })

    test('gives null with no line, also for a line of another component or property', () => {
        expect(classOf(text('SUMMARY:CLASS:PRIVATE'))).toBeNull()
        expect(classOf(text('DESCRIPTION:a', ' CLASS:PRIVATE'))).toBeNull()
        expect(classOf(text('BEGIN:VALARM', 'CLASS:PRIVATE', 'END:VALARM'))).toBeNull()
        expect(classOf('BEGIN:VTIMEZONE\r\nCLASS:PRIVATE\r\nEND:VTIMEZONE\r\n')).toBeNull()
        expect(classOf('')).toBeNull()
    })

    test('reads only the first VEVENT', () => {
        const two = `${text('SUMMARY:a')}${text('CLASS:PRIVATE')}`
        expect(classOf(two)).toBeNull()
    })
})

describe('visibilityOfText: the visibility after a new text of a phone', () => {
    const none = text('SUMMARY:a')
    const priv = text('CLASS:PRIVATE')
    const pub = text('CLASS:PUBLIC')

    test('a private line makes the event private', () => {
        expect(visibilityOfText(priv, null, 'default')).toBe('private')
        expect(visibilityOfText(priv, priv, 'public')).toBe('private')
    })

    test('no line keeps the visibility', () => {
        expect(visibilityOfText(none, null, 'private')).toBe('private')
        expect(visibilityOfText(none, priv, 'private')).toBe('private')
    })

    // The web does not change the stored text, so an old `CLASS:PUBLIC` comes back with each change of the phone
    test('an old public line does not undo the private of the web', () => {
        expect(visibilityOfText(pub, pub, 'private')).toBe('private')
        expect(visibilityOfText(pub, none, 'private')).toBe('private')
        expect(visibilityOfText(pub, null, 'private')).toBe('private')
    })

    test('a public line counts when the phone changed a private line, or the event is not private', () => {
        expect(visibilityOfText(pub, priv, 'private')).toBe('public')
        expect(visibilityOfText(pub, null, 'default')).toBe('public')
    })
})
