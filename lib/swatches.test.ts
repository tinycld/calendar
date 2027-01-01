import { describe, expect, test } from 'vitest'
import { CALENDAR_COLOR_SWATCHES } from '../shared/colors'
import { SWATCHES, swatchesFor } from './swatches'

describe('the choices of a color of a calendar', () => {
    test('each one has a name of its own, not a code', () => {
        const names = SWATCHES.map(swatch => swatch.label)
        expect(new Set(names).size).toBe(CALENDAR_COLOR_SWATCHES.length)
        expect(names.filter(name => !name || name.startsWith('#'))).toEqual([])
    })

    // A phone writes a color in another case
    test('the chosen one is the one of the palette in each case of the letters', () => {
        expect(swatchesFor('#d50000')).toEqual({ palette: SWATCHES, selected: '#D50000' })
    })

    test('a color that is not in the palette is one more choice', () => {
        const { palette, selected } = swatchesFor('#123456FF')
        expect(selected).toBe('#123456')
        expect(palette.at(-1)).toEqual({ hex: '#123456', label: 'Current color' })
        expect(palette).toHaveLength(SWATCHES.length + 1)
    })
})
