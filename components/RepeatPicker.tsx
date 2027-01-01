import { useThemeColor } from '@tinycld/core/client/lib/use-app-theme'
import { ChoiceGroup } from '@tinycld/core/client/ui/choice'
import { Dialog } from '@tinycld/core/client/ui/dialog'
import { type Control, useController } from '@tinycld/core/client/ui/form'
import { ChevronDown } from 'lucide-react-native'
import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { presetsWithRule } from '../lib/custom-recurrence'
import type { EventFormValues } from '../lib/event-schema'
import type { RuleStart } from '../lib/recurrence-text'
import { CustomRepeatDialog } from './CustomRepeatDialog'

const CUSTOM = '__custom__'

export function RepeatPicker({
    control,
    start,
}: {
    control: Control<EventFormValues>
    start: RuleStart
}) {
    const { field } = useController({ name: 'recurrence', control })
    const [open, setOpen] = useState<'closed' | 'presets' | 'custom'>('closed')
    const muted = useThemeColor('muted-foreground')
    const presets = presetsWithRule(start, field.value)
    const label = presets.find(preset => preset.value === field.value)?.label ?? 'Does not repeat'
    const close = () => setOpen('closed')
    const take = (value: string) => {
        field.onChange(value)
        close()
    }

    return (
        <View className="mb-3 gap-1.5">
            <Text className="text-sm font-semibold text-foreground">Repeat</Text>
            <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Repeat: ${label}`}
                onPress={() => setOpen('presets')}
                className="min-h-11 flex-row items-center justify-between rounded-lg border border-border px-3"
            >
                <Text className="text-sm text-foreground">{label}</Text>
                <ChevronDown size={16} color={muted} />
            </Pressable>
            <Presets
                isOpen={open === 'presets'}
                onClose={close}
                presets={presets}
                value={field.value}
                onChoose={value => (value === CUSTOM ? setOpen('custom') : take(value))}
            />
            <CustomRepeatDialog
                isOpen={open === 'custom'}
                onClose={close}
                start={start}
                current={field.value}
                onDone={take}
            />
        </View>
    )
}

function Presets({
    isOpen,
    onClose,
    presets,
    value,
    onChoose,
}: {
    isOpen: boolean
    onClose: () => void
    presets: { label: string; value: string }[]
    value: string
    onChoose: (value: string) => void
}) {
    const options = presets.map(preset => ({
        value: preset.value,
        label: preset.label,
        className: 'min-h-11 justify-center rounded-md px-2 hover:bg-surface-secondary',
        content: <Text className="text-sm text-foreground">{preset.label}</Text>,
    }))
    return (
        <Dialog isOpen={isOpen} onClose={onClose} title="Repeat" size="sm">
            <Dialog.Body>
                <ChoiceGroup
                    label="Repeat"
                    options={options}
                    value={value}
                    onChoose={onChoose}
                    arrowKeys="move"
                />
            </Dialog.Body>
        </Dialog>
    )
}
