import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { Button } from '@tinycld/core/client/ui/button'
import { ColorPickerGrid } from '@tinycld/core/client/ui/color-picker/ColorPickerGrid'
import { Menu } from '@tinycld/core/client/ui/menu'
import { MoreVertical } from 'lucide-react-native'
import { CALENDAR_COLOR_SWATCHES, normalizeCalendarColor } from '../shared/colors'

const SWATCHES = CALENDAR_COLOR_SWATCHES.map(hex => ({ hex, label: hex }))

interface CalendarMenuProps {
    name: string
    color: string
    canColor: boolean
    onShowOnly: () => void
    onColorChange: (color: string) => void
}

export function CalendarMenu({
    name,
    color,
    canColor,
    onShowOnly,
    onColorChange,
}: CalendarMenuProps) {
    const muted = useThemeColor('muted-foreground')
    return (
        <Menu
            trigger={
                <Button variant="ghost" size="icon" accessibilityLabel={`Options for ${name}`}>
                    <MoreVertical size={14} color={muted} />
                </Button>
            }
            placement="bottom-start"
            title={name}
        >
            <Menu.Item label="Display this only" onSelect={onShowOnly} />
            <ColorItems isVisible={canColor} color={color} onColorChange={onColorChange} />
        </Menu>
    )
}

function ColorItems({
    isVisible,
    color,
    onColorChange,
}: {
    isVisible: boolean
    color: string
    onColorChange: (color: string) => void
}) {
    if (!isVisible) return null
    return (
        <>
            <Menu.Separator />
            <Menu.Custom className="px-3 py-2">
                <ColorPickerGrid
                    selected={normalizeCalendarColor(color)}
                    onSelect={onColorChange}
                    palette={SWATCHES}
                />
            </Menu.Custom>
        </>
    )
}
