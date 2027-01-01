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
    /** Beside the button and not in it: a press there is no press of the event */
    edge?: ReactNode
    onPressStart?: () => void
}

/** An event in a view: a button with the title and the time in its name. The caller places it. */
export function EventButton({
    item,
    timeLabel,
    onPress,
    fill,
    fillClassName = '',
    children,
    edge,
    onPressStart,
    ...place
}: EventButtonProps) {
    return (
        <View testID={`event-block-${item.key}`} {...place}>
            <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${item.title}, ${timeLabel}`}
                onPressIn={onPressStart}
                onPress={event => onPress(item, event)}
                className={fillClassName}
                style={fill}
            >
                {children}
            </Pressable>
            {edge}
        </View>
    )
}
