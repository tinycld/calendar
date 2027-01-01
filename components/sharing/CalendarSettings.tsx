import { useFerrobase } from '@ferrobase/client/react'
import { KeyboardScrollView } from '@tinycld/core/client/components/KeyboardScrollView'
import { PageHeading } from '@tinycld/core/client/components/PageHeading'
import {
    type ScopeOwner,
    useRegisterShortcuts,
    useShortcutScope,
} from '@tinycld/core/client/lib/shortcuts'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { useLeaveGuard } from '@tinycld/core/client/lib/use-leave-guard'
import { Button } from '@tinycld/core/client/ui/button'
import { ConfirmDialog } from '@tinycld/core/client/ui/ConfirmDialog'
import { ShortcutButton } from '@tinycld/core/client/ui/shortcut-button'
import { ArrowLeft } from 'lucide-react-native'
import { useMemo, useState } from 'react'
import { Text, View } from 'react-native'
import type { CalendarActions } from '../../hooks/use-calendar-actions'
import type { CalendarRow } from '../../hooks/use-calendars'
import { useColorChange } from '../../hooks/use-color-change'
import { useDeletingCalendars } from '../../hooks/use-deleting-calendars'
import { useDetailsForm } from '../../hooks/use-details-form'
import { type SettingsRights, settingsRights } from '../../lib/settings-rights'
import { CalendarColors } from '../CalendarColors'
import { DeleteCalendarDialog } from './DeleteCalendarDialog'
import { DetailsForm } from './DetailsForm'
import { PeopleSection } from './PeopleSection'

interface CalendarSettingsProps {
    calendar: CalendarRow
    access: string
    isGuest: boolean
    actions: CalendarActions
    onBack: () => void
}

export function CalendarSettings(props: CalendarSettingsProps) {
    const { calendar, access, isGuest, actions, onBack } = props
    const { userId } = useFerrobase()
    const viewer = { userId: userId ?? '', access, isGuest, role: calendar.role }
    const rights = settingsRights(calendar, viewer)
    const details = useDetailsForm(calendar.id)
    const scopeOwner = useShortcutScope('compose')
    const leave = useLeaveGuard(details.isDirty)
    useBackKey(scopeOwner, onBack)
    const isDeleting = useDeletingCalendars().has(calendar.id)
    // A form with changes stays, with the reason: the typed text must not go with the right
    const showsForm = rights.canEdit || details.isDirty

    return (
        <View className="flex-1 bg-background">
            <Header
                name={calendar.name}
                onBack={onBack}
                details={details}
                isEditor={showsForm}
                canSave={rights.canEdit}
                scopeOwner={scopeOwner}
            />
            <Notice
                isVisible={calendar.is_deleting}
                text="This calendar is being deleted. It takes no new events."
            />
            <Notice
                isVisible={isDeleting && !calendar.is_deleting}
                text="This calendar is being deleted."
            />
            <Notice
                isVisible={showsForm && !rights.canEdit && !calendar.is_deleting}
                text="You can no longer change this calendar."
            />
            <KeyboardScrollView className="flex-1" contentContainerClassName="px-5 pb-10">
                <View className="w-full max-w-[640px] gap-8">
                    <Details
                        isEditor={showsForm}
                        details={details}
                        colorLabel={calendar.membershipId ? 'Calendar color' : 'Color'}
                    />
                    <OwnColor isVisible={rights.hasOwnColor} calendar={calendar} />
                    <PeopleSection
                        calendar={calendar}
                        userId={userId ?? ''}
                        rights={rights}
                        actions={actions}
                        scopeOwner={scopeOwner}
                    />
                    <Endings
                        isDeleting={isDeleting}
                        calendar={calendar}
                        isDirty={details.isDirty}
                        rights={rights}
                        actions={actions}
                        scopeOwner={scopeOwner}
                    />
                </View>
            </KeyboardScrollView>
            <DiscardChanges
                isOpen={leave.isConfirming}
                onClose={leave.cancel}
                onConfirm={leave.discard}
            />
        </View>
    )
}

/** The one question before the typed changes go, at each way out. */
function DiscardChanges(props: { isOpen: boolean; onClose: () => void; onConfirm: () => void }) {
    return (
        <ConfirmDialog
            {...props}
            title="Leave without saving?"
            message="Your changes are lost."
            confirmLabel="Leave"
            requiresServer={false}
            isDestructive
        />
    )
}

function useBackKey(scopeOwner: ScopeOwner, onBack: () => void) {
    const keys = useMemo(
        () => [
            {
                id: 'calendar.settings.back',
                keys: 'Escape',
                scope: 'compose' as const,
                group: 'Calendar',
                description: 'Back',
                run: onBack,
            },
        ],
        [onBack]
    )
    useRegisterShortcuts(keys, scopeOwner)
}

type Details = ReturnType<typeof useDetailsForm>

interface HeaderProps {
    name: string
    onBack: () => void
    details: Details
    isEditor: boolean
    canSave: boolean
    scopeOwner: ScopeOwner
}

/** Outside the scroll view: Save stays in view above a keyboard. */
function Header({ name, onBack, details, isEditor, canSave, scopeOwner }: HeaderProps) {
    const muted = useThemeColor('muted-foreground')
    return (
        <View className="flex-row items-center gap-3 px-5 pt-5 pb-3">
            <Button variant="ghost" size="icon" accessibilityLabel="Back" onPress={onBack}>
                <ArrowLeft size={20} color={muted} />
            </Button>
            <View className="min-w-0 flex-1">
                <Text className="text-xs text-muted-foreground">Calendar settings</Text>
                <PageHeading numberOfLines={1} className="text-xl font-bold text-foreground">
                    {name}
                </PageHeading>
            </View>
            <SavedMark isVisible={details.isSaved} />
            <SaveButton
                isVisible={isEditor}
                isDisabled={!canSave || !details.isDirty || details.isSaving}
                onPress={details.save}
                scopeOwner={scopeOwner}
            />
        </View>
    )
}

/** The page stays after a save, so it says that the save ended. */
function SavedMark({ isVisible }: { isVisible: boolean }) {
    if (!isVisible) return null
    return (
        <Text role="status" className="text-xs text-muted-foreground">
            Saved
        </Text>
    )
}

function SaveButton({
    isVisible,
    isDisabled,
    onPress,
    scopeOwner,
}: {
    isVisible: boolean
    isDisabled: boolean
    onPress: () => void
    scopeOwner: ScopeOwner
}) {
    if (!isVisible) return null
    return (
        <ShortcutButton
            label="Save"
            shortcut={{ keys: '$mod+Enter', scope: 'compose', allowInInputs: true }}
            scopeOwner={scopeOwner}
            onPress={onPress}
            isDisabled={isDisabled}
            size="sm"
            serverAction
        />
    )
}

function Notice({ isVisible, text }: { isVisible: boolean; text: string }) {
    if (!isVisible) return null
    return (
        <View role="alert" className="border-b border-border bg-surface-secondary px-5 py-2">
            <Text className="text-sm text-foreground">{text}</Text>
        </View>
    )
}

function Details({
    isEditor,
    details,
    colorLabel,
}: {
    isEditor: boolean
    details: Details
    colorLabel: string
}) {
    if (isEditor) {
        return (
            <DetailsForm
                control={details.control}
                refusal={details.refusal}
                colorLabel={colorLabel}
            />
        )
    }
    if (!details.description) return null
    return <Text className="text-sm text-foreground">{details.description}</Text>
}

/** Each member can have an own colour of a shared calendar. */
function OwnColor({ isVisible, calendar }: { isVisible: boolean; calendar: CalendarRow }) {
    const changeColor = useColorChange()
    if (!isVisible) return null
    return (
        <View role="group" aria-label="Your color">
            <Text className="text-sm font-semibold text-foreground">Your color</Text>
            <CalendarColors
                color={calendar.color}
                onSelect={color => changeColor(calendar, color)}
            />
        </View>
    )
}

interface EndingsProps {
    calendar: CalendarRow
    /** True while the form has changes, which a leave of the calendar would lose */
    isDirty: boolean
    isDeleting: boolean
    rights: SettingsRights
    actions: CalendarActions
    scopeOwner: ScopeOwner
}

/** The two ways to be done with a calendar: a member leaves it, the owner deletes it. */
function Endings(props: EndingsProps) {
    const { calendar, isDirty, isDeleting, rights, actions, scopeOwner } = props
    const [asked, setAsked] = useState<'discard' | 'leave' | 'delete' | null>(null)
    const close = () => setAsked(null)
    const { membershipId } = calendar

    return (
        <View className="flex-row gap-3">
            <EndButton
                isVisible={rights.canLeave}
                label="Leave this calendar"
                keys="l"
                scopeOwner={scopeOwner}
                onPress={() => setAsked(isDirty ? 'discard' : 'leave')}
            />
            <EndButton
                isVisible={rights.canDelete}
                label="Delete calendar"
                keys="Delete"
                scopeOwner={scopeOwner}
                onPress={() => setAsked('delete')}
            />
            <DiscardChanges
                isOpen={asked === 'discard' && rights.canLeave}
                onClose={close}
                onConfirm={() => setAsked('leave')}
            />
            <ConfirmDialog
                isOpen={asked === 'leave' && rights.canLeave}
                onClose={close}
                onConfirm={() => {
                    if (membershipId) actions.leave(membershipId, { onSettled: close })
                }}
                title="Leave this calendar?"
                message={`You will not see "${calendar.name}" and its events any more.`}
                confirmLabel="Leave"
                isSubmitting={actions.isLeaving}
                isDestructive
            />
            <Deleting
                isDeleting={isDeleting}
                isVisible={asked === 'delete' && rights.canDelete}
                calendar={calendar}
                actions={actions}
                onClose={close}
            />
        </View>
    )
}

function EndButton({
    isVisible,
    label,
    keys,
    scopeOwner,
    onPress,
}: {
    isVisible: boolean
    label: string
    keys: string
    scopeOwner: ScopeOwner
    onPress: () => void
}) {
    if (!isVisible) return null
    return (
        <ShortcutButton
            label={label}
            shortcut={{ keys, scope: 'compose' }}
            scopeOwner={scopeOwner}
            onPress={onPress}
            variant="outline"
            size="sm"
        />
    )
}

function Deleting({
    isDeleting,
    isVisible,
    calendar,
    actions,
    onClose,
}: {
    /** Of each screen: the delete can be of a page that the user left */
    isDeleting: boolean
    isVisible: boolean
    calendar: CalendarRow
    actions: CalendarActions
    onClose: () => void
}) {
    if (!isVisible) return null
    return (
        <DeleteCalendarDialog
            calendar={calendar}
            isDeleting={isDeleting}
            onConfirm={() =>
                actions.remove(
                    { calendar: calendar.id, name: calendar.name },
                    { onSettled: onClose }
                )
            }
            onClose={onClose}
        />
    )
}
