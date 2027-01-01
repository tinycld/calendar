import { PressableChoice } from '@tinycld/core/client/ui/choice'
import { DIALOG_SUBMIT_SHORTCUT, Dialog } from '@tinycld/core/client/ui/dialog'
import {
    ButtonGroup,
    type Control,
    NumberInput,
    TextInput,
    useController,
    useForm,
    useWatch,
    zodResolver,
} from '@tinycld/core/client/ui/form'
import { Text, View } from 'react-native'
import {
    buildCustomRRule,
    type CustomRecurrenceFormValues,
    customRecurrenceDefaults,
    customRecurrenceSchema,
    DAY_CODES,
    presetsWithRule,
} from '../lib/custom-recurrence'
import type { RuleStart } from '../lib/recurrence-text'

interface CustomRepeatProps {
    isOpen: boolean
    onClose: () => void
    start: RuleStart
    current: string
    onDone: (value: string) => void
}

/** A repeat rule of the user's own. */
export function CustomRepeatDialog(props: CustomRepeatProps) {
    return (
        <Dialog isOpen={props.isOpen} onClose={props.onClose} title="Custom recurrence" size="sm">
            <CustomForm {...props} />
        </Dialog>
    )
}

const FREQUENCIES = [
    { label: 'Day', value: 'DAILY' },
    { label: 'Week', value: 'WEEKLY' },
    { label: 'Month', value: 'MONTHLY' },
    { label: 'Year', value: 'YEARLY' },
]

const ENDS = [
    { label: 'Never', value: 'never' },
    { label: 'On date', value: 'on' },
    { label: 'After', value: 'after' },
]

// The form is there only while the dialog is open, so each open starts from the present rule
function CustomForm({ isOpen, onClose, start, current, onDone }: CustomRepeatProps) {
    const { control, handleSubmit } = useForm<CustomRecurrenceFormValues>({
        mode: 'onChange',
        resolver: zodResolver(customRecurrenceSchema),
        defaultValues: customRecurrenceDefaults(start, current),
    })
    const done = handleSubmit(values => {
        const checked = customRecurrenceSchema.parse(values)
        onDone(buildCustomRRule(checked, start, current || undefined))
    })
    if (!isOpen) return null
    return (
        <>
            <Dialog.Body>
                <NumberInput control={control} name="interval" label="Repeat every" min={1} />
                <ButtonGroup
                    control={control}
                    name="freq"
                    label="Unit"
                    options={FREQUENCIES}
                    horizontal
                />
                <WeekDays control={control} />
                <MonthlyMode control={control} start={start} />
                <ButtonGroup
                    control={control}
                    name="endType"
                    label="Ends"
                    options={ENDS}
                    horizontal
                />
                <EndValue control={control} />
            </Dialog.Body>
            <Dialog.Footer>
                <Dialog.CancelButton onPress={onClose} />
                <Dialog.ActionButton
                    label="Done"
                    onPress={() => void done()}
                    shortcut={DIALOG_SUBMIT_SHORTCUT}
                    requiresServer={false}
                />
            </Dialog.Footer>
        </>
    )
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

function WeekDays({ control }: { control: Control<CustomRecurrenceFormValues> }) {
    const freq = useWatch({ control, name: 'freq' })
    const { field, fieldState } = useController({ control, name: 'byDay' })
    if (freq !== 'WEEKLY') return null

    const toggle = (code: string) =>
        field.onChange(
            field.value.includes(code)
                ? field.value.filter(day => day !== code)
                : DAY_CODES.filter(day => day === code || field.value.includes(day))
        )
    const days = DAY_CODES.map((code, index) => {
        const isChecked = field.value.includes(code)
        const name = DAY_NAMES[index] ?? code
        return (
            <PressableChoice
                key={code}
                kind="checkbox"
                isChecked={isChecked}
                accessibilityLabel={name}
                onPress={() => toggle(code)}
                className={`size-9 items-center justify-center rounded-full border ${isChecked ? 'border-primary bg-primary' : 'border-border'}`}
            >
                <Text
                    className={`text-sm ${isChecked ? 'text-primary-foreground' : 'text-foreground'}`}
                >
                    {name.charAt(0)}
                </Text>
            </PressableChoice>
        )
    })
    return (
        <View className="mb-3 gap-1.5">
            <Text className="text-sm font-semibold text-foreground">Repeat on</Text>
            <View className="flex-row flex-wrap gap-1">{days}</View>
            <Refusal message={fieldState.error?.message} />
        </View>
    )
}

function Refusal({ message }: { message?: string }) {
    if (!message) return null
    return <Text className="text-sm text-destructive">{message}</Text>
}

function MonthlyMode({
    control,
    start,
}: {
    control: Control<CustomRecurrenceFormValues>
    start: RuleStart
}) {
    const freq = useWatch({ control, name: 'freq' })
    if (freq !== 'MONTHLY') return null
    // The text of the preset of the weekday, with no "Monthly on"
    const preset = presetsWithRule(start, '').find(p => p.value.startsWith('FREQ=MONTHLY'))
    const weekday = preset?.label.replace('Monthly on the ', 'The ') ?? 'Weekday'
    const options = [
        { label: 'Day of the month', value: 'dayOfMonth' },
        { label: weekday, value: 'dayOfWeek' },
    ]
    return <ButtonGroup control={control} name="monthlyMode" label="Monthly on" options={options} />
}

function EndValue({ control }: { control: Control<CustomRecurrenceFormValues> }) {
    const endType = useWatch({ control, name: 'endType' })
    if (endType === 'on') {
        return (
            <TextInput control={control} name="untilDate" label="End on" placeholder="YYYY-MM-DD" />
        )
    }
    if (endType !== 'after') return null
    return <NumberInput control={control} name="count" label="Occurrences" min={1} />
}
