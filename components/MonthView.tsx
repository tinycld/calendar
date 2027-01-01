import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { getMonthGrid, type MonthGridCell, toDateString } from '@tinycld/core/shared/lib/dates'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import type { PressItem } from '../hooks/use-calendar-view'
import { calendarColors } from '../lib/calendar-color'
import type { GridItem } from '../lib/grid-items'
import { layoutMonthEvents, type MonthCellLayout, type MonthEventLayout } from '../lib/layout'
import { shortDayName, shortTimeOf, timeOf } from '../lib/view-dates'
import { EventButton } from './EventButton'

const MOST_ROWS = 3
const ROW_HEIGHT = 18
const DATE_HEIGHT = 28

interface MonthViewProps {
    focusDate: Date
    items: GridItem[]
    onPress: PressItem
    onDay: (day: Date) => void
}

export function MonthView({ focusDate, items, onPress, onDay }: MonthViewProps) {
    const grid = getMonthGrid(focusDate)
    const weeks = Array.from({ length: 6 }, (_, i) => grid.slice(i * 7, i * 7 + 7))
    const heads = (weeks[0] ?? []).map(({ date }) => (
        <View key={toDateString(date)} className="flex-1 items-center py-2">
            <Text className="text-xs font-semibold text-muted-foreground">
                {shortDayName(date)}
            </Text>
        </View>
    ))
    const byKey = new Map(items.map(item => [item.key, item]))
    const events = items.map(item => ({ ...item, id: item.key }))
    const rows = weeks.map(week => {
        const first = week[0]
        if (!first) return null
        return (
            <WeekRow
                key={toDateString(first.date)}
                week={week}
                cells={layoutMonthEvents(events, first.date, MOST_ROWS)}
                byKey={byKey}
                onPress={onPress}
                onDay={onDay}
            />
        )
    })

    return (
        <View testID="month-view" className="flex-1 overflow-hidden">
            <View className="flex-row border-b border-border">{heads}</View>
            {rows}
        </View>
    )
}

interface WeekRowProps {
    week: MonthGridCell[]
    cells: Map<number, MonthCellLayout>
    byKey: Map<string, GridItem>
    onPress: PressItem
    onDay: (day: Date) => void
}

function WeekRow({ week, cells, byKey, onPress, onDay }: WeekRowProps) {
    // A bar is in each cell that it covers: one time
    const bars = new Map(
        [...cells.values()]
            .flatMap(cell => cell.layouts)
            .filter(layout => layout.isAllDay)
            .map(layout => [layout.id, layout])
    )
    const barViews = [...bars.values()].map(layout => {
        const item = byKey.get(layout.id)
        if (!item) return null
        return <MonthBar key={layout.id} layout={layout} item={item} onPress={onPress} />
    })
    const days = week.map((cell, col) => {
        const layout = cells.get(col)
        const single = (layout?.layouts ?? []).flatMap(l => {
            const item = l.isAllDay ? undefined : byKey.get(l.id)
            return item ? [{ item, row: l.row }] : []
        })
        return (
            <DayCell
                key={toDateString(cell.date)}
                cell={cell}
                single={single}
                overflow={layout?.overflowCount ?? 0}
                onPress={onPress}
                onDay={onDay}
            />
        )
    })

    return (
        <View className="relative min-h-0 flex-1 flex-row overflow-hidden">
            {days}
            {barViews}
        </View>
    )
}

function MonthBar({
    layout,
    item,
    onPress,
}: {
    layout: MonthEventLayout
    item: GridItem
    onPress: PressItem
}) {
    const colors = calendarColors(item.color)
    return (
        <EventButton
            item={item}
            timeLabel={item.allDay ? 'All day' : timeOf(item.start)}
            onPress={onPress}
            className="absolute z-10 px-px"
            style={{
                top: DATE_HEIGHT + layout.row * ROW_HEIGHT,
                left: `${(layout.startCol / 7) * 100}%`,
                width: `${(layout.span / 7) * 100}%`,
                height: ROW_HEIGHT - 2,
            }}
            fillClassName="h-full overflow-hidden rounded-sm px-1"
            fill={{ backgroundColor: colors.bg }}
        >
            <Text
                className="text-[10px] font-semibold"
                style={{ color: colors.text }}
                numberOfLines={1}
            >
                {item.title}
            </Text>
        </EventButton>
    )
}

interface DayCellProps {
    cell: MonthGridCell
    single: { item: GridItem; row: number }[]
    overflow: number
    onPress: PressItem
    onDay: (day: Date) => void
}

function DayCell({ cell, single, overflow, onPress, onDay }: DayCellProps) {
    const borderColor = useThemeColor('border')
    const { date, isToday, isCurrentMonth } = cell
    const monthText = isCurrentMonth ? 'text-foreground' : 'text-muted-foreground'
    // At their rows, below the bars of the week
    const events = single.map(({ item, row }) => {
        const colors = calendarColors(item.color)
        return (
            <EventButton
                key={item.key}
                item={item}
                timeLabel={timeOf(item.start)}
                onPress={onPress}
                className="absolute right-0.5 left-0.5"
                style={{ top: DATE_HEIGHT + row * ROW_HEIGHT, height: ROW_HEIGHT }}
                fillClassName="flex-row items-center gap-[3px]"
            >
                <View className="size-1.5 rounded-full" style={{ backgroundColor: colors.bg }} />
                <Text className="text-[10px] text-muted-foreground">{shortTimeOf(item.start)}</Text>
                <Text className="flex-1 text-[11px] text-foreground" numberOfLines={1}>
                    {item.title}
                </Text>
            </EventButton>
        )
    })

    return (
        <View
            className="flex-1 overflow-hidden"
            style={{
                borderRightWidth: StyleSheet.hairlineWidth,
                borderBottomWidth: StyleSheet.hairlineWidth,
                borderColor,
            }}
        >
            <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Open ${toDateString(date)}`}
                className="absolute inset-0 items-end p-0.5"
                onPress={() => onDay(date)}
            >
                <View
                    className={`mr-0.5 size-6 items-center justify-center rounded-full ${isToday ? 'bg-primary' : ''}`}
                >
                    <Text
                        className={`text-xs font-medium ${isToday ? 'text-primary-foreground' : monthText}`}
                    >
                        {date.getDate()}
                    </Text>
                </View>
            </Pressable>
            {events}
            <MoreCount count={overflow} />
        </View>
    )
}

// The press goes to the day below it
function MoreCount({ count }: { count: number }) {
    if (count === 0) return null
    return (
        <Text
            className="absolute right-0 bottom-0 left-0 text-center text-[11px] font-semibold text-muted-foreground"
            style={{ pointerEvents: 'none' }}
        >
            +{count} more
        </Text>
    )
}
