import { useTouchTarget } from '@tinycld/core/client/lib/use-touch-target'
import { PressableChoice } from '@tinycld/core/client/ui/choice'
import { Check } from 'lucide-react-native'
import type { ReactNode } from 'react'
import { Text, View } from 'react-native'
import { calendarColors } from '../lib/calendar-color'

interface CheckRowProps {
    label: string
    color: string
    isChecked: boolean
    onToggle: () => void
    note?: string
    testID?: string
    /** The menu of the row */
    children?: ReactNode
}

/** A row of the sidebar that shows or hides a calendar or a source. */
export function CheckRow({
    label,
    color,
    isChecked,
    onToggle,
    note,
    testID,
    children,
}: CheckRowProps) {
    const touchTarget = useTouchTarget()
    const colors = calendarColors(color)

    return (
        <View className="flex-row items-center pr-2">
            <PressableChoice
                kind="checkbox"
                isChecked={isChecked}
                testID={testID}
                accessibilityLabel={label}
                onPress={onToggle}
                className={`flex-1 flex-row items-center gap-2.5 py-[5px] pl-5 ${touchTarget}`}
            >
                <View
                    className="size-4 items-center justify-center rounded-[3px] border-2"
                    style={{
                        backgroundColor: isChecked ? colors.bg : 'transparent',
                        borderColor: colors.bg,
                    }}
                >
                    <CheckMark isVisible={isChecked} color={colors.text} />
                </View>
                <View className="flex-1">
                    <Text className="text-[15px] text-foreground" numberOfLines={1}>
                        {label}
                    </Text>
                    <Note text={note} />
                </View>
            </PressableChoice>
            {children}
        </View>
    )
}

function CheckMark({ isVisible, color }: { isVisible: boolean; color: string }) {
    if (!isVisible) return null
    return <Check size={11} color={color} />
}

function Note({ text }: { text?: string }) {
    if (!text) return null
    return <Text className="text-[11px] text-muted-foreground">{text}</Text>
}
