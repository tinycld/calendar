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

    test('takes the most private class of all VEVENTs', () => {
        const two = (a: string, b: string) => `${text(a)}${text(b)}`
        expect(classOf(two('SUMMARY:a', 'CLASS:PRIVATE'))).toBe('private')
        expect(classOf(two('CLASS:PUBLIC', 'CLASS:CONFIDENTIAL'))).toBe('private')
        expect(classOf(two('CLASS:PUBLIC', 'CLASS:X-SECRET'))).toBe('private')
        expect(classOf(two('CLASS:PRIVATE', 'CLASS:PUBLIC'))).toBe('private')
        expect(classOf(two('SUMMARY:a', 'CLASS:PUBLIC'))).toBe('public')
        expect(classOf(text('CLASS:PUBLIC', 'CLASS:PRIVATE'))).toBe('private')
    })

    // A component with no end must not hide the events after it
    test('reads a VEVENT after a component with no END line', () => {
        expect(classOf(`${text('BEGIN:VALARM')}${text('CLASS:PRIVATE')}`)).toBe('private')
    })

    test('takes each line end and spaces around a line', () => {
        expect(classOf('BEGIN:VEVENT\rCLASS:PRIVATE\rEND:VEVENT\r')).toBe('private')
        expect(classOf('BEGIN:VEVENT\rCLA\r\tSS:PRIVATE\rEND:VEVENT\r')).toBe('private')
        expect(classOf(' BEGIN:VEVENT \r\nCLASS:PRIVATE  \r\nEND:VEVENT\t\r\n')).toBe('private')
        expect(classOf('BEGIN:VEVENT\r\nCLASS:PUBLIC \nEND:VEVENT\r')).toBe('public')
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

    // A series: the public line of one event was there before, so it is no change of the phone
    test('an old public line of a series does not undo a private event', () => {
        const series = `${pub}${priv}`
        expect(visibilityOfText(pub, series, 'private')).toBe('private')
        expect(visibilityOfText(`${pub}${pub}`, series, 'private')).toBe('private')
        expect(visibilityOfText(series, series, 'private')).toBe('private')
        expect(visibilityOfText(`${pub}${pub}`, `${priv}${priv}`, 'private')).toBe('public')
    })

    test('a public line counts when the phone changed a private line, or the event is not private', () => {
        expect(visibilityOfText(pub, priv, 'private')).toBe('public')
        expect(visibilityOfText(pub, null, 'default')).toBe('public')
    })
})
