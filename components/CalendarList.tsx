import { usePackage } from '@ferrobase/client/react'
import { useMutation } from '@tinycld/core/client/lib/mutations'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { usePkgAccess } from '@tinycld/core/client/lib/use-pkg-access'
import { useTouchTarget } from '@tinycld/core/client/lib/use-touch-target'
import { ChevronDown, ChevronRight } from 'lucide-react-native'
import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { type CalendarGroup, type CalendarRow, useCalendars } from '../hooks/use-calendars'
import schema from '../schema'
import { useCalendarUIStore } from '../stores/calendar-ui-store'
import { CalendarMenu } from './CalendarMenu'
import { CheckRow } from './CheckRow'

/** The owner changes the colour of the calendar, and a member the own colour of it. */
function useColorChange() {
    const calendars = usePackage('calendar').collection(schema.calendars)
    const members = usePackage('calendar').collection(schema.members)
    const { mutate } = useMutation({
        mutationFn: function* ({ calendar, color }: { calendar: CalendarRow; color: string }) {
            if (calendar.membershipId) {
                yield members.update(calendar.membershipId, draft => {
                    draft.color = color
                })
                return
            }
            yield calendars.update(calendar.id, draft => {
                draft.color = color
            })
        },
    })
    return (calendar: CalendarRow, color: string) => mutate({ calendar, color })
}

const SECTIONS: { group: CalendarGroup; title: string }[] = [
    { group: 'mine', title: 'My calendars' },
    { group: 'other', title: 'Other calendars' },
    { group: 'subscribed', title: 'Subscribed calendars' },
]

export function CalendarList() {
    const { list } = useCalendars()
    const hidden = useCalendarUIStore(s => s.hiddenCalendarIds)
    const toggle = useCalendarUIStore(s => s.toggleCalendar)
    const hideCalendars = useCalendarUIStore(s => s.hideCalendars)
    const canColor = usePkgAccess('calendar') === 'full'
    const changeColor = useColorChange()

    const showOnly = (id: string) => hideCalendars(list.map(c => c.id).filter(c => c !== id))
    const rowOf = (calendar: CalendarRow) => (
        <CheckRow
            key={calendar.id}
            label={calendar.name}
            color={calendar.color}
            isChecked={!hidden.includes(calendar.id)}
            onToggle={() => toggle(calendar.id)}
            note={calendar.is_deleting ? 'Being deleted' : undefined}
        >
            <CalendarMenu
                name={calendar.name}
                color={calendar.color}
                canColor={canColor}
                onShowOnly={() => showOnly(calendar.id)}
                onColorChange={color => changeColor(calendar, color)}
            />
        </CheckRow>
    )
    const sections = SECTIONS.map(({ group, title }) => {
        const rows = list.filter(c => c.group === group).map(rowOf)
        const isVisible = group !== 'subscribed' || rows.length > 0
        return (
            <Section key={group} title={title} isVisible={isVisible}>
                {rows}
            </Section>
        )
    })

    return <View className="gap-1">{sections}</View>
}

function Section({
    title,
    isVisible,
    children,
}: {
    title: string
    isVisible: boolean
    children: React.ReactNode
}) {
    const [isOpen, setIsOpen] = useState(true)
    const muted = useThemeColor('muted-foreground')
    const touchTarget = useTouchTarget()
    if (!isVisible) return null
    const Chevron = isOpen ? ChevronDown : ChevronRight

    return (
        <View>
            <Pressable
                accessibilityRole="button"
                aria-expanded={isOpen}
                className={`flex-row items-center gap-1.5 px-3 py-1.5 ${touchTarget}`}
                onPress={() => setIsOpen(!isOpen)}
            >
                <Chevron size={14} color={muted} />
                <Text className="text-[13px] font-semibold text-muted-foreground">{title}</Text>
            </Pressable>
            <View className={isOpen ? '' : 'hidden'}>{children}</View>
        </View>
    )
}
