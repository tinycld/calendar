import { ColorPickerGrid } from '@tinycld/core/client/ui/color-picker/ColorPickerGrid'
import { swatchesFor } from '../lib/swatches'

/** The colors of a calendar, with the one of now as chosen. */
export function CalendarColors({
    color,
    onSelect,
}: {
    color: string
    onSelect: (color: string) => void
}) {
    const { palette, selected } = swatchesFor(color)
    return <ColorPickerGrid selected={selected} onSelect={onSelect} palette={palette} />
}
