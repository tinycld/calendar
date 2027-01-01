import { PageHeading } from '@tinycld/core/client/components/PageHeading'
import { ScreenHeader } from '@tinycld/core/client/components/ScreenHeader'
import { pressedA11y } from '@tinycld/core/client/lib/a11y-state'
import { useWorkspaceStore } from '@tinycld/core/client/lib/stores/workspace-store'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { useTouchTarget } from '@tinycld/core/client/lib/use-touch-target'
import { Button, ButtonText } from '@tinycld/core/client/ui/button'
import { ChevronLeft, ChevronRight, PanelLeft } from 'lucide-react-native'
import { Pressable, Text, View } from 'react-native'
import { useCalendarView } from '../hooks/use-calendar-view'
import { dateLabelOf, type ViewMode } from '../lib/view-dates'

const SEGMENTS: { mode: ViewMode; label: string }[] = [
    { mode: 'day', label: 'Day' },
    { mode: 'week', label: 'Week' },
    { mode: 'month', label: 'Month' },
    { mode: 'schedule', label: 'Schedule' },
]

export function CalendarHeader() {
    const view = useCalendarView()
    const color = useThemeColor('foreground')
    const setDrawerOpen = useWorkspaceStore(s => s.setDrawerOpen)
    const label = view.isDayPending ? '' : dateLabelOf(view.focusDate, view.viewMode)

    const today = (
        <Button onPress={view.goToday} variant="outline" size="sm">
            <ButtonText>Today</ButtonText>
        </Button>
    )
    const arrows = (
        <>
            <Button
                variant="ghost"
                size="icon"
                accessibilityLabel="Previous"
                onPress={view.goPrevious}
            >
                <ChevronLeft size={20} color={color} />
            </Button>
            <Button variant="ghost" size="icon" accessibilityLabel="Next" onPress={view.goNext}>
                <ChevronRight size={20} color={color} />
            </Button>
        </>
    )
    const heading = (
        <PageHeading
            testID="calendar-date-label"
            numberOfLines={1}
            className="flex-1 text-lg font-semibold text-foreground"
        >
            {label}
        </PageHeading>
    )

    if (view.isPhone) {
        return (
            <ScreenHeader>
                <View className="flex-row items-center px-3 py-2 gap-1">
                    <Button
                        variant="ghost"
                        size="icon"
                        accessibilityLabel="Open sidebar"
                        onPress={() => setDrawerOpen(true)}
                    >
                        <PanelLeft size={18} color={color} />
                    </Button>
                    {heading}
                    {today}
                    {arrows}
                </View>
            </ScreenHeader>
        )
    }

    const segments = SEGMENTS.map((segment, index) => (
        <Segment
            key={segment.mode}
            label={segment.label}
            isActive={view.viewMode === segment.mode}
            isFirst={index === 0}
            onPress={() => view.setViewMode(segment.mode)}
        />
    ))

    return (
        <ScreenHeader>
            <View className="flex-row items-center px-4 py-2 gap-2">
                {today}
                {arrows}
                {heading}
                <View className="flex-row border border-border rounded-md overflow-hidden">
                    {segments}
                </View>
            </View>
        </ScreenHeader>
    )
}

interface SegmentProps {
    label: string
    isActive: boolean
    isFirst: boolean
    onPress: () => void
}

function Segment({ label, isActive, isFirst, onPress }: SegmentProps) {
    const touchTarget = useTouchTarget()
    const background = isActive ? 'bg-active-indicator/15' : 'hover:bg-hover-background'
    const border = isFirst ? '' : 'border-l border-border'
    const text = isActive ? 'text-foreground font-semibold' : 'text-muted-foreground'

    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={label}
            {...pressedA11y(isActive)}
            onPress={onPress}
            className={`justify-center px-3 py-1.5 ${touchTarget} ${border} ${background}`}
        >
            <Text className={`text-sm ${text}`}>{label}</Text>
        </Pressable>
    )
}
