import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { isToday, toDateString } from '@tinycld/core/shared/lib/dates'
import { ScrollView, type ScrollViewInstance, StyleSheet, Text, View } from 'react-native'
import type { PressItem } from '../hooks/use-calendar-view'
import { calendarColors } from '../lib/calendar-color'
import { type GridItem, partOfDay } from '../lib/grid-items'
import { layoutTimedEvents } from '../lib/layout'
import { blockTimeOf, hourLabel } from '../lib/view-dates'
import { EventButton } from './EventButton'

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
    const columns = days.map((day, index) => (
        <DayColumn
            key={toDateString(day)}
            day={day}
            items={items}
            hasBorder={index < days.length - 1}
            onPress={onPress}
        />
    ))

    return (
        <ScrollView ref={scrollToNow} className="flex-1">
            <View className="flex-row">
                <View className="w-[50px]">{labels}</View>
                <View className="flex-1 flex-row">{columns}</View>
            </View>
        </ScrollView>
    )
}

function DayColumn({
    day,
    items,
    hasBorder,
    onPress,
}: {
    day: Date
    items: GridItem[]
    hasBorder: boolean
    onPress: PressItem
}) {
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
        const colors = calendarColors(item.color)
        const timeLabel = blockTimeOf(item.start)
        return (
            <EventButton
                key={item.key}
                item={item}
                timeLabel={timeLabel}
                onPress={onPress}
                className="absolute z-10 px-px"
                style={{
                    top: layout.top,
                    left: `${layout.left}%`,
                    width: `${layout.width}%`,
                    height: Math.max(layout.height - 2, 18),
                }}
                fillClassName="h-full overflow-hidden rounded px-1.5 py-0.5"
                fill={{ backgroundColor: colors.bg }}
            >
                <Text
                    className="text-xs font-semibold"
                    style={{ color: colors.text }}
                    numberOfLines={1}
                >
                    {item.title}
                </Text>
                <BlockTime isVisible={layout.height > 40} time={timeLabel} color={colors.text} />
            </EventButton>
        )
    })

    return (
        <View
            testID={`day-column-${toDateString(day)}`}
            className="relative flex-1"
            style={{ borderRightWidth: hasBorder ? 1 : 0, borderRightColor: borderColor }}
        >
            {lines}
            {blocks}
            <NowLine isVisible={isToday(day)} />
        </View>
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
