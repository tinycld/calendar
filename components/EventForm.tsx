import {
    ButtonGroup,
    type Control,
    type FieldErrors,
    FormErrorSummary,
    NumberInput,
    TextAreaInput,
    TextInput,
    Toggle,
    useFormErrors,
    useWatch,
} from '@tinycld/core/client/ui/form'
import { Text, View } from 'react-native'
import { storedTimes, zoneName } from '../lib/event-form-seed'
import type { EventFormValues } from '../lib/event-schema'
import { ruleStartOf } from '../lib/rule-start'
import { BUSY_STATUS } from '../shared/busy-status'
import { ReminderPermission } from './ReminderPermission'
import { RepeatPicker } from './RepeatPicker'

export interface CalendarChoice {
    id: string
    name: string
    timezone?: string | null
}

interface EventFormProps {
    control: Control<EventFormValues>
    isSubmitted: boolean
    calendars: CalendarChoice[]
    /** The zone of the stored event, when it is not the one of the device */
    otherZone?: string
    /** The zone of the event: where a rule has its days */
    eventZone: string
}

export function EventForm(props: EventFormProps) {
    const { control, isSubmitted, calendars, otherZone, eventZone } = props
    // A refusal can come after the submit, which compiled code sees only through this hook
    const { root, ...others } = useFormErrors({ control })
    const refusal: FieldErrors<EventFormValues> = { root }
    const fieldErrors: FieldErrors<EventFormValues> = others
    const options = calendars.map(calendar => ({ label: calendar.name, value: calendar.id }))

    return (
        <View className="gap-1">
            <FormErrorSummary errors={refusal} title={null} variant="destructive" isEnabled />
            <FormErrorSummary errors={fieldErrors} isEnabled={isSubmitted} showFieldNames={false} />
            <TextInput
                control={control}
                name="title"
                label="Title"
                placeholder="Event title"
                autoFocus
            />
            <Toggle control={control} name="all_day" label="All day" />
            <Repeat control={control} calendars={calendars} eventZone={eventZone} />
            <Times control={control} />
            <ZoneLine zone={otherZone} />
            <TextInput
                control={control}
                name="location"
                label="Location"
                placeholder="Add location"
            />
            <NumberInput
                control={control}
                name="reminder_minutes"
                label="Reminder (minutes)"
                min={0}
                max={10080}
            />
            <ReminderPermission />
            <ButtonGroup
                control={control}
                name="calendar"
                label="Calendar"
                options={options}
                horizontal
            />
            <ButtonGroup
                control={control}
                name="busy_status"
                label="Status"
                options={STATUSES}
                horizontal
            />
            <Visibility control={control} />
            <TextAreaInput
                control={control}
                name="description"
                label="Description"
                placeholder="Add description"
                numberOfLines={4}
            />
        </View>
    )
}

const STATUSES = [
    { label: 'Busy', value: BUSY_STATUS.busy },
    { label: 'Free', value: BUSY_STATUS.free },
]

const VISIBILITIES = [
    { label: 'Default', value: 'default' },
    { label: 'Public', value: 'public' },
    { label: 'Private', value: 'private' },
]

function Visibility({ control }: { control: Control<EventFormValues> }) {
    const visibility = useWatch({ control, name: 'visibility' })
    return (
        <ButtonGroup
            control={control}
            name="visibility"
            label="Visibility"
            options={VISIBILITIES}
            hint={
                visibility === 'private'
                    ? 'A viewer of the calendar sees only Busy and the time.'
                    : undefined
            }
            horizontal
        />
    )
}

function Repeat({
    control,
    calendars,
    eventZone,
}: Pick<EventFormProps, 'control' | 'calendars' | 'eventZone'>) {
    const values = useWatch({ control })
    const zone = calendars.find(calendar => calendar.id === values.calendar)?.timezone
    // Of the typed start. A text that is no date yet gives today, so the choices have words
    const typed = storedTimes(values as EventFormValues).start
    const start = Number.isNaN(typed) ? Date.now() : typed
    return (
        <RepeatPicker
            control={control}
            start={ruleStartOf(start, values.all_day ?? false, eventZone, zone)}
        />
    )
}

function Times({ control }: { control: Control<EventFormValues> }) {
    const allDay = useWatch({ control, name: 'all_day' })
    return (
        <View>
            <View className="flex-row gap-2">
                <View className="min-w-0 flex-1">
                    <TextInput
                        control={control}
                        name="startDate"
                        label="Start date"
                        placeholder="YYYY-MM-DD"
                    />
                </View>
                <TimeField isVisible={!allDay} control={control} name="startTime" />
            </View>
            <View className="flex-row gap-2">
                <View className="min-w-0 flex-1">
                    <TextInput
                        control={control}
                        name="endDate"
                        label="End date"
                        placeholder="YYYY-MM-DD"
                    />
                </View>
                <TimeField isVisible={!allDay} control={control} name="endTime" />
            </View>
        </View>
    )
}

function TimeField({
    isVisible,
    control,
    name,
}: {
    isVisible: boolean
    control: Control<EventFormValues>
    name: 'startTime' | 'endTime'
}) {
    if (!isVisible) return null
    return (
        <View className="min-w-0 flex-1">
            <TextInput
                control={control}
                name={name}
                label={name === 'startTime' ? 'Start time' : 'End time'}
                placeholder="HH:MM"
            />
        </View>
    )
}

function ZoneLine({ zone }: { zone?: string }) {
    if (!zone) return null
    return (
        <Text className="mb-3 text-xs text-muted-foreground">
            {`This event uses the time of ${zoneName(zone)}.`}
        </Text>
    )
}
