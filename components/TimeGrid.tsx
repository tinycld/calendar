import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { isToday, toDateString } from '@tinycld/core/shared/lib/dates'
import { type RefObject, useRef, useState } from 'react'
import {
    Pressable,
    ScrollView,
    type ScrollViewInstance,
    StyleSheet,
    Text,
    View,
} from 'react-native'
import { useCalendarRights } from '../hooks/use-calendar-rights'
import type { PressItem } from '../hooks/use-calendar-view'
import { isStillPress, type PressPlace } from '../lib/drag-touch'
import { endsInDay, type GridItem, partOfDay } from '../lib/grid-items'
import { layoutTimedEvents } from '../lib/layout'
import { hourLabel, longDayOf } from '../lib/view-dates'
import { useEventDraftStore } from '../stores/event-draft-store'
import { TimeBlock } from './TimeBlock'

const HOUR_HEIGHT = 60
const HOURS = Array.from({ length: 24 }, (_, hour) => hour)

// An hour before now at the top, one time for each grid
function scrollToNow(node: ScrollViewInstance | null) {
    const y = Math.max(0, (new Date().getHours() - 1) * HOUR_HEIGHT)
    node?.scrollTo({ y, animated: false })
}

export function TimeGrid({
    days,
    items,
    onPress,
}: {
    days: Date[]
    items: GridItem[]
    onPress: PressItem
}) {
    const labels = HOURS.map(hour => (
        <View key={hour} className="items-end pr-2" style={{ height: HOUR_HEIGHT }}>
            <Text className="-mt-1.5 text-[11px] text-muted-foreground">
                {hour === 0 ? '' : hourLabel(hour)}
            </Text>
        </View>
    ))
    const rights = useCalendarRights()
    const openQuick = useEventDraftStore(s => s.openQuick)
    // All columns have one width, and a drag to another day needs it
    const width = useRef(0)
    // The block that a finger drags in the phone app: the grid does not scroll then
    const [dragged, setDragged] = useState<string | null>(null)
    const columns = days.map((day, index) => (
        <DayColumn
            key={toDateString(day)}
            day={day}
            items={items}
            hasBorder={index < days.length - 1}
            onPress={onPress}
            onSlot={openQuick}
            canAdd={rights.writable.length > 0}
            writes={rights.writes}
            columnIndex={index}
            columnCount={days.length}
            width={width}
            dragged={dragged}
            onDragging={setDragged}
        />
    ))

    return (
        <ScrollView ref={scrollToNow} className="flex-1" scrollEnabled={dragged === null}>
            <View className="flex-row">
                <View className="w-[50px]">{labels}</View>
                <View className="flex-1 flex-row">{columns}</View>
            </View>
        </ScrollView>
    )
}

interface DayColumnProps {
    day: Date
    items: GridItem[]
    hasBorder: boolean
    onPress: PressItem
    onSlot: (start: Date) => void
    canAdd: boolean
    writes: (calendar: string) => boolean
    columnIndex: number
    columnCount: number
    width: RefObject<number>
    dragged: string | null
    onDragging: (itemKey: string | null) => void
}

// To the half hour above the press. A key has no place of a press
function slotOf(day: Date, y: number | undefined) {
    const start = new Date(day)
    const halfHours = y === undefined ? 18 : Math.floor((y / HOUR_HEIGHT) * 2)
    start.setHours(0, halfHours * 30, 0, 0)
    return start
}

/** The free place of a day: a press makes an event at that time. */
function Slot({
    isVisible,
    day,
    onSlot,
}: {
    isVisible: boolean
    day: Date
    onSlot: (start: Date) => void
}) {
    const pressed = useRef<{ y?: number; place?: PressPlace }>({})
    if (!isVisible) return null
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={`New event on ${longDayOf(day)}`}
            className="absolute inset-0"
            // The press event of the web has no place in the slot: the press-in has it
            onPressIn={event => {
                const { locationY, pageX, pageY } = event.nativeEvent
                pressed.current = { y: locationY, place: placeOf(pageX, pageY) }
            }}
            // A screen reader presses with no press-in, and must not get the one of a press that stopped. A press that
            // goes on can have its press-out before its press, so the clear waits for a turn
            onPressOut={() => {
                const ended = pressed.current
                setTimeout(() => {
                    if (pressed.current === ended) pressed.current = {}
                })
            }}
            onPress={event => {
                const { y, place } = pressed.current
                pressed.current = {}
                const { pageX, pageY } = event.nativeEvent
                if (isStillPress(place, placeOf(pageX, pageY))) onSlot(slotOf(day, y))
            }}
        />
    )
}

function placeOf(x: number | undefined, y: number | undefined): PressPlace | undefined {
    return x === undefined || y === undefined ? undefined : { x, y }
}

function DayColumn(props: DayColumnProps) {
    const { day, items, hasBorder, onPress, onSlot, writes, width } = props
    const borderColor = useThemeColor('border')
    const shown = items.flatMap(item => {
        const part = item.allDay ? null : partOfDay(item, day)
        return part ? [{ item, part }] : []
    })
    const layouts = new Map(
        layoutTimedEvents(
            shown.map(({ item, part }) => ({ id: item.key, allDay: false, ...part })),
            0,
            HOUR_HEIGHT
        ).map(layout => [layout.id, layout])
    )
    const lines = HOURS.map(hour => (
        <View
            key={hour}
            style={{
                height: HOUR_HEIGHT,
                borderBottomWidth: StyleSheet.hairlineWidth,
                borderBottomColor: borderColor,
            }}
        />
    ))
    const blocks = shown.map(({ item }) => {
        const layout = layouts.get(item.key)
        if (!layout) return null
        return (
            <TimeBlock
                key={item.key}
                item={item}
                layout={layout}
                onPress={onPress}
                canDrag={item.isMovable === true && writes(item.calendar ?? '')}
                hasEnd={endsInDay(item, day)}
                hourHeight={HOUR_HEIGHT}
                columnIndex={props.columnIndex}
                columnCount={props.columnCount}
                columnWidth={() => width.current}
                onDragging={props.onDragging}
            />
        )
    })

    // A `zIndex` of the phone app counts among siblings only: the column of the dragged block must be above the others
    const isRaised = shown.some(({ item }) => item.key === props.dragged)

    return (
        <View
            testID={`day-column-${toDateString(day)}`}
            className={`relative flex-1 ${isRaised ? 'z-10' : ''}`}
            style={{ borderRightWidth: hasBorder ? 1 : 0, borderRightColor: borderColor }}
            onLayout={event => {
                width.current = event.nativeEvent.layout.width
            }}
        >
            {lines}
            {/* Below the blocks, which take their own presses */}
            <Slot isVisible={props.canAdd} day={day} onSlot={onSlot} />
            {blocks}
            <NowLine isVisible={isToday(day)} />
        </View>
    )
}

function NowLine({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    const now = new Date()
    const top = ((now.getHours() * 60 + now.getMinutes()) / 60) * HOUR_HEIGHT
    return (
        <View
            className="absolute right-0 left-0 z-20 flex-row items-center"
            style={{ top, pointerEvents: 'none' }}
        >
            <View className="-ml-[5px] size-2.5 rounded-full bg-danger" />
            <View className="h-0.5 flex-1 bg-danger" />
        </View>
    )
}
