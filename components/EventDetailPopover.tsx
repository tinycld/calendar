import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { Button } from '@tinycld/core/client/ui/button'
import { LayerScope } from '@tinycld/core/client/ui/overlay'
import { Popover, usePopoverContext } from '@tinycld/core/client/ui/popover'
import { Clock, MapPin, X } from 'lucide-react-native'
import type { ReactNode } from 'react'
import { Text, useWindowDimensions, View } from 'react-native'
import { useCalendars } from '../hooks/use-calendars'
import { useEventDetail } from '../hooks/use-event-detail'
import { calendarColors } from '../lib/calendar-color'
import { intlClock } from '../lib/intl-clock'
import { describeRule } from '../lib/recurrence-text'
import { whenOf } from '../lib/view-dates'
import { INVITATION_COLOR } from '../shared/colors'
import { zoneFor } from '../shared/zone-clock'
import { EventButtons, EventGuests } from './EventActions'

const WIDTH = 360

type Detail = ReturnType<typeof useEventDetail>

/** What an event is. A press outside closes it, and on a phone it is a sheet. */
export function EventDetailPopover() {
    const detail = useEventDetail()
    const { width, height } = useWindowDimensions()
    // A link and a key have no press point: then it hangs below the top of the window
    const anchor = detail.anchor ?? { x: width / 2, y: height / 4 }

    return (
        <Popover
            isOpen={detail.event !== undefined && detail.times !== null}
            onOpenChange={isOpen => {
                if (!isOpen) detail.close()
            }}
            anchor={anchor}
            placement={detail.anchor ? 'right-center' : 'bottom-center'}
            width={WIDTH}
            className="px-4 py-3"
            role="dialog"
            label={detail.event?.title || 'Event'}
            testID="event-detail-popover"
        >
            <Keys>
                <Body event={detail.event} times={detail.times} />
            </Keys>
        </Popover>
    )
}

/**
 * The `modal` scope of the shortcuts, for the keys of the event: they act, and those of the grid behind do not. The
 * sheet of a phone has its own, and a second one inside it would be below it, so its keys would be muted.
 */
function Keys({ children }: { children: ReactNode }) {
    const { close, isSheet } = usePopoverContext()
    if (isSheet) return children
    return <LayerScope onEscape={close}>{children}</LayerScope>
}

function Body({ event, times }: Pick<Detail, 'event' | 'times'>) {
    const muted = useThemeColor('muted-foreground')
    const { close, isSheet } = usePopoverContext()
    const calendars = useCalendars()
    if (!event || !times) return null

    const calendar = calendars.byId.get(event.calendar)
    const invited = calendars.isReady ? 'Invitations' : ''
    const colors = calendarColors(calendar ? calendar.color : INVITATION_COLOR)
    const when = whenOf(times, event.all_day)
    const repeats = event.recurrence
        ? describeRule(event.recurrence, {
              start: event.start,
              allDay: event.all_day,
              zone: event.all_day ? 'UTC' : zoneFor(intlClock, event.timezone, calendar?.timezone),
              clock: intlClock,
          })
        : ''

    return (
        <View>
            <View className="mb-1 flex-row justify-end">
                <Button variant="ghost" size="icon" accessibilityLabel="Close" onPress={close}>
                    <X size={18} color={muted} />
                </Button>
            </View>
            <View className="mb-3 flex-row items-center gap-2.5">
                <View className="h-6 w-1 rounded-sm" style={{ backgroundColor: colors.bg }} />
                <Text
                    accessibilityRole="header"
                    className="flex-1 text-lg font-semibold text-foreground"
                >
                    {event.title}
                </Text>
            </View>
            <View className="mb-2 flex-row items-start gap-2.5 pl-0.5">
                <Clock size={16} color={muted} />
                <Text className="flex-1 text-sm text-foreground">{when}</Text>
            </View>
            <Line text={repeats} className="mb-2 pl-[22px] text-[13px]" />
            <Location text={event.location} />
            <Line
                text={event.description}
                className="mt-1 mb-2 pl-0.5 text-[13px]"
                lines={isSheet ? undefined : 3}
            />
            <Line text={calendar?.name ?? invited} className="mt-2 pl-0.5 text-xs" />
            <EventGuests event={event} />
            <View className="mt-3">
                <EventButtons event={event} onClose={close} />
            </View>
        </View>
    )
}

function Line({
    text,
    className,
    lines,
}: {
    text: string | null | undefined
    className: string
    lines?: number
}) {
    if (!text) return null
    return (
        <Text className={`text-muted-foreground ${className}`} numberOfLines={lines}>
            {text}
        </Text>
    )
}

function Location({ text }: { text: string | null | undefined }) {
    const muted = useThemeColor('muted-foreground')
    if (!text) return null
    return (
        <View className="mb-2 flex-row items-start gap-2.5 pl-0.5">
            <MapPin size={16} color={muted} />
            <Text className="flex-1 text-sm text-foreground">{text}</Text>
        </View>
    )
}
