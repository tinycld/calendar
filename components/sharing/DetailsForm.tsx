import {
    type Control,
    FieldNote,
    TextAreaInput,
    TextInput,
    useController,
} from '@tinycld/core/client/ui/form'
import { useId } from 'react'
import { Text, View } from 'react-native'
import type { DetailsValues } from '../../lib/details-schema'
import { CalendarColors } from '../CalendarColors'

interface DetailsFormProps {
    control: Control<DetailsValues>
    refusal: string | undefined
    /** The owner sees the calendar in this colour. A member can have an own one */
    colorLabel: string
}

export function DetailsForm({ control, refusal, colorLabel }: DetailsFormProps) {
    return (
        <View>
            <Refusal message={refusal} />
            <TextInput control={control} name="name" label="Name" autoFocus />
            <TextAreaInput control={control} name="description" label="Description" />
            <ColorField control={control} label={colorLabel} />
        </View>
    )
}

function Refusal({ message }: { message: string | undefined }) {
    if (!message) return null
    return (
        <Text role="alert" className="pb-3 text-sm text-danger">
            {message}
        </Text>
    )
}

function ColorField({ control, label }: { control: Control<DetailsValues>; label: string }) {
    const { field } = useController({ control, name: 'color' })
    const noteId = useId()
    return (
        <View role="group" aria-label={label} aria-describedby={noteId}>
            <Text className="text-sm font-semibold text-foreground">{label}</Text>
            <CalendarColors color={field.value} onSelect={field.onChange} />
            <FieldNote control={control} name="color" id={noteId} />
        </View>
    )
}
