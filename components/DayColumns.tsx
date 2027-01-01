import { isToday, toDateString } from '@tinycld/core/shared/lib/dates'
import { Text, View } from 'react-native'
import type { PressItem } from '../hooks/use-calendar-view'
import { calendarColors } from '../lib/calendar-color'
import type { GridItem } from '../lib/grid-items'
import { layoutAllDayEvents } from '../lib/layout'
import { shortDayName } from '../lib/view-dates'
import { EventButton } from './EventButton'
import { TimeGrid } from './TimeGrid'

const ROW_HEIGHT = 22

interface DayColumnsProps {
    days: Date[]
    items: GridItem[]
    onPress: PressItem
}

/** The day view and the week view: a head for each day, the all-day events, and the time grid. */
export function DayColumns({ days, items, onPress }: DayColumnsProps) {
    const heads = days.map(day => <DayHead key={toDateString(day)} day={day} />)
    return (
        <View className="flex-1">
            <View className="flex-row border-b border-border">
                <View className="w-[50px]" />
                {heads}
            </View>
            <AllDayBar days={days} items={items} onPress={onPress} />
            <TimeGrid days={days} items={items} onPress={onPress} />
        </View>
    )
}

function DayHead({ day }: { day: Date }) {
    const today = isToday(day)
    return (
        <View className="flex-1 items-center gap-1 py-2">
            <Text
                className={`text-[11px] font-semibold ${today ? 'text-primary' : 'text-muted-foreground'}`}
            >
                {shortDayName(day)}
            </Text>
            <View
                className={`size-7 items-center justify-center rounded-full ${today ? 'bg-primary' : ''}`}
            >
                <Text
                    className={`text-base font-semibold ${today ? 'text-primary-foreground' : 'text-foreground'}`}
                >
                    {day.getDate()}
                </Text>
            </View>
        </View>
    )
}

function AllDayBar({ days, items, onPress }: DayColumnsProps) {
    const first = days[0]
    const allDay = items.filter(item => item.allDay)
    const byKey = new Map(allDay.map(item => [item.key, item]))
    const layouts = first
        ? layoutAllDayEvents(
              allDay.map(item => ({ ...item, id: item.key })),
              first,
              days.length
          )
        : []
    if (layouts.length === 0) return null

    const bars = layouts.map(layout => {
        const item = byKey.get(layout.id)
        if (!item) return null
        const colors = calendarColors(item.color)
        return (
            <EventButton
                key={item.key}
                item={item}
                timeLabel="All day"
                onPress={onPress}
                className="absolute px-px"
                style={{
                    top: layout.row * ROW_HEIGHT + 2,
                    left: `${(layout.startCol / days.length) * 100}%`,
                    width: `${(layout.span / days.length) * 100}%`,
                    height: ROW_HEIGHT - 2,
                }}
                fillClassName="h-full overflow-hidden rounded-sm px-1 py-px"
                fill={{ backgroundColor: colors.bg }}
            >
                <Text
                    className="text-xs font-semibold"
                    style={{ color: colors.text }}
                    numberOfLines={1}
                >
                    {item.title}
                </Text>
            </EventButton>
        )
    })
    const rows = Math.max(...layouts.map(l => l.row)) + 1

    return (
        <View className="flex-row border-b border-border bg-sidebar-background">
            <View className="w-[50px]" />
            <View className="relative flex-1" style={{ height: rows * ROW_HEIGHT + 4 }}>
                {bars}
            </View>
        </View>
    )
}
