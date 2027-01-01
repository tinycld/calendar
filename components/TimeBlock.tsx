import { Platform, Text, View } from 'react-native'
import type { PressItem } from '../hooks/use-calendar-view'
import { useEventDrag } from '../hooks/use-event-drag'
import { calendarColors } from '../lib/calendar-color'
import { edgeHeight } from '../lib/drag-touch'
import type { GridItem } from '../lib/grid-items'
import type { TimedEventLayout } from '../lib/layout'
import { blockTimeOf } from '../lib/view-dates'
import { EventButton } from './EventButton'

interface TimeBlockProps {
    item: GridItem
    layout: Pick<TimedEventLayout, 'top' | 'height' | 'left' | 'width'>
    onPress: PressItem
    canDrag: boolean
    /** The lower edge of the block is the end of the event: an event over midnight has it in its last column */
    hasEnd: boolean
    hourHeight: number
    columnIndex: number
    columnCount: number
    columnWidth: () => number
    onDragging: (itemKey: string | null) => void
}

/** One timed event in a day column. */
export function TimeBlock(props: TimeBlockProps) {
    const { item, layout, onPress, canDrag, hasEnd, hourHeight } = props
    const colors = calendarColors(item.color)
    const timeLabel = blockTimeOf(item.start)
    const drag = useEventDrag({
        eventId: item.eventId ?? '',
        itemKey: item.key,
        onDragging: props.onDragging,
        onTap: ({ x, y }) => onPress(item, { nativeEvent: { pageX: x, pageY: y } }),
        start: item.start,
        end: item.end,
        hourHeight,
        columnIndex: props.columnIndex,
        columnCount: props.columnCount,
        columnWidth: props.columnWidth,
        isDisabled: !canDrag,
    })
    const offset = drag.offset ?? { x: 0, y: 0, height: 0 }
    const height = Math.max(layout.height - 2 + offset.height, 18)

    return (
        <EventButton
            item={item}
            timeLabel={timeLabel}
            onPress={(pressed, event) => {
                if (drag.pressOpens()) onPress(pressed, event)
            }}
            onPressStart={drag.startPress}
            edge={
                <Edge
                    item={item}
                    isVisible={canDrag && hasEnd}
                    height={edgeHeight(height, Platform.OS !== 'web')}
                    handlers={drag.resizeHandlers}
                />
            }
            // The browser must not select text while a drag moves
            className={`absolute px-px web:select-none ${drag.offset ? 'z-30 opacity-80' : 'z-10'}`}
            style={{
                top: layout.top + offset.y,
                left: `${layout.left}%`,
                width: `${layout.width}%`,
                height,
                transform: [{ translateX: offset.x }],
            }}
            fillClassName="h-full overflow-hidden rounded"
            fill={{ backgroundColor: colors.bg }}
        >
            {/* In the button: the browser gives the click to the element that holds the pointer */}
            <View className="h-full px-1.5 py-0.5" {...drag.moveHandlers}>
                <Text
                    className="text-xs font-semibold"
                    style={{ color: colors.text }}
                    numberOfLines={1}
                >
                    {item.title}
                </Text>
                <BlockTime isVisible={height > 38} time={timeLabel} color={colors.text} />
            </View>
        </EventButton>
    )
}

function Edge({
    item,
    isVisible,
    height,
    handlers,
}: {
    item: GridItem
    isVisible: boolean
    height: number
    handlers: Record<string, unknown>
}) {
    if (!isVisible) return null
    return (
        <View
            testID={`event-resize-${item.key}`}
            className="absolute right-0 bottom-0 left-0 web:cursor-ns-resize"
            style={{ height }}
            {...handlers}
        />
    )
}

function BlockTime({
    isVisible,
    time,
    color,
}: {
    isVisible: boolean
    time: string
    color: string
}) {
    if (!isVisible) return null
    return (
        <Text className="text-[11px] opacity-90" style={{ color }} numberOfLines={1}>
            {time}
        </Text>
    )
}
