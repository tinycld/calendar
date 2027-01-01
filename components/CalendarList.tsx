import { useWorkspaceStore } from '@tinycld/core/client/lib/stores/workspace-store'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { useCurrentRole } from '@tinycld/core/client/lib/use-current-role'
import { usePkgGrant } from '@tinycld/core/client/lib/use-pkg-access'
import { useTouchTarget } from '@tinycld/core/client/lib/use-touch-target'
import { ChevronDown, ChevronRight } from 'lucide-react-native'
import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { type CalendarGroup, type CalendarRow, useCalendars } from '../hooks/use-calendars'
import { useColorChange } from '../hooks/use-color-change'
import { useDeletingCalendars } from '../hooks/use-deleting-calendars'
import { openCalendarSettings } from '../lib/calendar-href'
import { canChangeColor } from '../lib/can-write'
import { useCalendarUIStore } from '../stores/calendar-ui-store'
import { CalendarMenu } from './CalendarMenu'
import { CheckRow } from './CheckRow'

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
    const grant = usePkgGrant('calendar')
    const role = useCurrentRole()
    // While the role loads, no color of a calendar is offered
    const colorRights = { grant, isGuest: !role.isReady || role.isGuest }
    const changeColor = useColorChange()
    const deleting = useDeletingCalendars()
    const setDrawerOpen = useWorkspaceStore(s => s.setDrawerOpen)

    // On a phone the sidebar is a drawer, which would cover the page
    const openSettings = (id: string) => {
        setDrawerOpen(false)
        openCalendarSettings(id)
    }
    const showOnly = (id: string) => hideCalendars(list.map(c => c.id).filter(c => c !== id))
    const rowOf = (calendar: CalendarRow) => (
        <CheckRow
            key={calendar.id}
            label={calendar.name}
            color={calendar.color}
            isChecked={!hidden.includes(calendar.id)}
            onToggle={() => toggle(calendar.id)}
            note={
                calendar.is_deleting || deleting.has(calendar.id)
                    ? 'This calendar is being deleted'
                    : undefined
            }
        >
            <CalendarMenu
                name={calendar.name}
                color={calendar.color}
                canColor={canChangeColor(calendar, colorRights)}
                onShowOnly={() => showOnly(calendar.id)}
                onSettings={() => openSettings(calendar.id)}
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
