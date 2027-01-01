import { KeyboardScrollView } from '@tinycld/core/client/components/KeyboardScrollView'
import { PageHeading } from '@tinycld/core/client/components/PageHeading'
import { useBreakpoint } from '@tinycld/core/client/components/workspace/use-breakpoint'
import { useRegisterShortcuts, useShortcutScope } from '@tinycld/core/client/lib/shortcuts'
import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { useLeaveGuard } from '@tinycld/core/client/lib/use-leave-guard'
import { Button } from '@tinycld/core/client/ui/button'
import { ConfirmDialog } from '@tinycld/core/client/ui/ConfirmDialog'
import { ShortcutButton } from '@tinycld/core/client/ui/shortcut-button'
import { ArrowLeft } from 'lucide-react-native'
import { type ReactNode, useEffect, useMemo, useRef } from 'react'
import { Text, View } from 'react-native'

interface FormPageProps {
    title: 'New Event' | 'Edit Event'
    onBack: () => void
    onSave: () => void
    isSaving: boolean
    /** True while a leave would lose what the user typed */
    isDirty: boolean
    /** True when the save ended: the page then goes back */
    isSaved: boolean
    /** Why a save is not possible now: the page says it, and Save does nothing */
    problem?: string
    fields: ReactNode
    guests: ReactNode
}

/** The page of the event form: its head, the fields and the guests, and the question before a leave. */
export function FormPage(props: FormPageProps) {
    const { title, onBack, onSave, isSaving, isDirty, isSaved, problem, fields, guests } = props
    const scopeOwner = useShortcutScope('compose')
    const muted = useThemeColor('muted-foreground')
    const isPhone = useBreakpoint() === 'mobile'
    const leave = useLeaveGuard(isDirty && !isSaved)

    const keys = useMemo(
        () => [
            {
                id: 'calendar.form.back',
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

    return (
        <View className="flex-1 bg-background">
            {/* Outside the scroll view: Save stays in view above a keyboard */}
            <View className="flex-row items-center gap-3 px-5 pt-5 pb-3">
                <Button variant="ghost" size="icon" accessibilityLabel="Back" onPress={onBack}>
                    <ArrowLeft size={20} color={muted} />
                </Button>
                <PageHeading className="flex-1 text-xl font-bold text-foreground">
                    {title}
                </PageHeading>
                <ShortcutButton
                    label="Save"
                    shortcut={{ keys: '$mod+Enter', scope: 'compose', allowInInputs: true }}
                    scopeOwner={scopeOwner}
                    onPress={onSave}
                    isDisabled={isSaving || problem !== undefined}
                    size="sm"
                    serverAction
                />
            </View>
            <Problem message={problem} />
            <KeyboardScrollView className="flex-1" contentContainerClassName="px-5 pb-10">
                <View className={isPhone ? 'gap-6' : 'flex-row items-start gap-8'}>
                    <View className={isPhone ? '' : 'min-w-0 flex-[2]'}>{fields}</View>
                    <View className={isPhone ? '' : 'min-w-0 flex-1'}>{guests}</View>
                </View>
            </KeyboardScrollView>
            <ConfirmDialog
                isOpen={leave.isConfirming}
                onClose={leave.cancel}
                onConfirm={leave.discard}
                title="Leave without saving?"
                message="Your changes are lost."
                confirmLabel="Leave"
                requiresServer={false}
                isDestructive
            />
            <GoBack isVisible={isSaved} onBack={onBack} />
        </View>
    )
}

function Problem({ message }: { message: string | undefined }) {
    if (!message) return null
    return (
        <Text role="alert" className="px-5 pb-3 text-sm text-danger">
            {message}
        </Text>
    )
}

/**
 * Goes back one time, after the render that turned the leave question off: a move from the answer of the save would
 * still meet the question.
 */
function GoBack({ isVisible, onBack }: { isVisible: boolean; onBack: () => void }) {
    const hasGone = useRef(false)
    useEffect(() => {
        if (!isVisible || hasGone.current) return
        hasGone.current = true
        onBack()
    }, [isVisible, onBack])
    return null
}
