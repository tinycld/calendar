import { type Shortcut, useRegisterShortcuts } from '@tinycld/core/client/lib/shortcuts'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { addDays, isToday, toDateString } from '@tinycld/core/shared/lib/dates'
import { useMemo } from 'react'
import { FlatList, Platform, Pressable, StyleSheet, Text, View } from 'react-native'
import { useCalendarRights } from '../hooks/use-calendar-rights'
import type { PressItem } from '../hooks/use-calendar-view'
import { calendarColors } from '../lib/calendar-color'
import { byStart, type GridItem, partOfDay } from '../lib/grid-items'
import { endOfDay, SCHEDULE_DAYS, shortDayName, timeOf } from '../lib/view-dates'
import { useCalendarUIStore } from '../stores/calendar-ui-store'
import { useEventDraftStore } from '../stores/event-draft-store'

interface DayRow {
    key: string
    date: Date
    items: GridItem[]
}

const timeRangeOf = (item: GridItem) =>
    item.allDay ? 'All day' : `${timeOf(item.start)} – ${timeOf(item.end)}`

function rowsOf(focusDate: Date, items: GridItem[]): DayRow[] {
    return Array.from({ length: SCHEDULE_DAYS }, (_, i) => {
        const date = addDays(focusDate, i)
        const dayEnd = endOfDay(date)
        const ofDay = items.filter(item =>
            item.allDay ? item.start <= dayEnd && item.end >= date : partOfDay(item, date) !== null
        )
        return { key: toDateString(date), date, items: ofDay.sort(byStart) }
    })
}

/** `j` and `k` move between the events of the schedule, and `Enter` opens one. */
function useScheduleKeys(items: GridItem[], onPress: PressItem) {
    const stored = useCalendarUIStore(s => s.scheduleFocus)
    const setFocus = useCalendarUIStore(s => s.setScheduleFocus)
    const focus = Math.max(0, Math.min(stored, items.length - 1))
    const focused = items[focus]

    const shortcuts = useMemo<Shortcut[]>(() => {
        const key = (id: string, keys: string, description: string, run: () => void): Shortcut => ({
            id: `calendar.schedule.${id}`,
            keys,
            scope: 'list',
            group: 'Calendar',
            description,
            run,
        })
        return [
            key('next', 'j', 'Next event', () =>
                setFocus(Math.min(focus + 1, Math.max(items.length - 1, 0)))
            ),
            key('prev', 'k', 'Previous event', () => setFocus(Math.max(focus - 1, 0))),
            key('open', 'Enter', 'Open event', () => {
                if (focused) onPress(focused)
            }),
        ]
    }, [items.length, focus, focused, setFocus, onPress])
    // In the scope of the page, which has the keys of a new event: a second list scope would hide them
    useRegisterShortcuts(shortcuts)

    return focus
}

export function ScheduleView({
    focusDate,
    items,
    onPress,
}: {
    focusDate: Date
    items: GridItem[]
    onPress: PressItem
}) {
    const rows = useMemo(() => rowsOf(focusDate, items), [focusDate, items])
    const inOrder = useMemo(() => rows.flatMap(row => row.items), [rows])
    const focus = useScheduleKeys(inOrder, onPress)
    // An event of some days has a card on each of them, and one card has the ring: by its place, not by its event
    const firstOfRow = rows.map((_, i) =>
        rows.slice(0, i).reduce((sum, row) => sum + row.items.length, 0)
    )

    return (
        <FlatList
            // A new first day starts at the top
            key={toDateString(focusDate)}
            data={rows}
            keyExtractor={row => row.key}
            renderItem={({ item, index }) => (
                <DaySection
                    row={item}
                    focusedCard={focus - (firstOfRow[index] ?? 0)}
                    onPress={onPress}
                />
            )}
            className="flex-1"
        />
    )
}

function DaySection({
    row,
    focusedCard,
    onPress,
}: {
    row: DayRow
    focusedCard: number
    onPress: PressItem
}) {
    const today = isToday(row.date)
    const cards = row.items.map((item, index) => (
        <EventCard key={item.key} item={item} isFocused={index === focusedCard} onPress={onPress} />
    ))

    return (
        <View
            testID={`schedule-day-${row.key}`}
            className="flex-row gap-4 border-border px-4 py-3"
            style={{ borderBottomWidth: StyleSheet.hairlineWidth }}
        >
            <View className="w-[44px] items-center">
                <Text
                    className={`mb-0.5 text-[11px] font-semibold uppercase ${today ? 'text-primary' : 'text-muted-foreground'}`}
                >
                    {shortDayName(row.date)}
                </Text>
                <View
                    className={`size-8 items-center justify-center rounded-full ${today ? 'bg-primary' : ''}`}
                >
                    <Text
                        className={`text-lg font-medium ${today ? 'text-primary-foreground' : 'text-foreground'}`}
                    >
                        {row.date.getDate()}
                    </Text>
                </View>
            </View>
            <View className="flex-1 justify-center gap-1.5">
                <Nothing isVisible={row.items.length === 0} date={row.date} />
                {cards}
            </View>
        </View>
    )
}

/** 9:00 of a day: where a new event of a day with no time starts. */
const morningOf = (date: Date) => new Date(new Date(date).setHours(9, 0, 0, 0))

function Nothing({ isVisible, date }: { isVisible: boolean; date: Date }) {
    const openQuick = useEventDraftStore(s => s.openQuick)
    const canAdd = useCalendarRights().writable.length > 0
    if (!isVisible) return null
    const words = <Text className="text-[13px] text-muted-foreground italic">Nothing planned</Text>
    // A user who can write in no calendar has nothing to press
    if (!canAdd) return <View className="min-h-11 justify-center">{words}</View>
    return (
        <Pressable
            accessibilityRole="button"
            className="min-h-11 justify-center"
            onPress={() => openQuick(morningOf(date))}
        >
            {words}
        </Pressable>
    )
}

function EventCard({
    item,
    isFocused,
    onPress,
}: {
    item: GridItem
    isFocused: boolean
    onPress: PressItem
}) {
    const ring = useThemeColor('active-indicator')
    const colors = calendarColors(item.color)
    const time = timeRangeOf(item)

    return (
        <Pressable
            testID={`calendar-event-${item.key}`}
            accessibilityRole="button"
            accessibilityLabel={`${item.title}, ${time}`}
            className="min-h-11 flex-row overflow-hidden rounded-lg border hover:opacity-90"
            // The ring is for the keys, which only the web has
            style={{ borderColor: isFocused && Platform.OS === 'web' ? ring : 'transparent' }}
            onPress={event => onPress(item, event)}
        >
            <View className="w-1" style={{ backgroundColor: colors.bg }} />
            <View className="flex-1 bg-surface-secondary px-2.5 py-2">
                <Text className="mb-0.5 text-sm font-semibold text-foreground" numberOfLines={1}>
                    {item.title}
                </Text>
                <Text className="text-xs text-muted-foreground">{time}</Text>
                <Location text={item.location} />
            </View>
        </Pressable>
    )
}

function Location({ text }: { text: string }) {
    if (!text) return null
    return (
        <Text className="mt-px text-xs text-muted-foreground" numberOfLines={1}>
            {text}
        </Text>
    )
}
