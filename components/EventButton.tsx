import type { ReactNode } from 'react'
import { Pressable, type PressableProps, View, type ViewProps } from 'react-native'
import type { PressItem } from '../hooks/use-calendar-view'
import type { GridItem } from '../lib/grid-items'

interface EventButtonProps extends Omit<ViewProps, 'children'> {
    item: GridItem
    /** The time, as the name of the button says it */
    timeLabel: string
    onPress: PressItem
    fill?: PressableProps['style']
    fillClassName?: string
    children: ReactNode
}

/** An event in a view: a button with the title and the time in its name. The caller places it. */
export function EventButton({
    item,
    timeLabel,
    onPress,
    fill,
    fillClassName = '',
    children,
    ...place
}: EventButtonProps) {
    return (
        <View testID={`event-block-${item.key}`} {...place}>
            <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${item.title}, ${timeLabel}`}
                onPress={event => onPress(item, event)}
                className={fillClassName}
                style={fill}
            >
                {children}
            </Pressable>
        </View>
    )
}
