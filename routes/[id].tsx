import { DocumentTitle } from '@tinycld/core/client/components/DocumentTitle'
import { EmptyState } from '@tinycld/core/client/components/EmptyState'
import { PageLoading } from '@tinycld/core/client/components/PageLoading'
import { packageHref } from '@tinycld/core/client/lib/org-routes'
import { useNavigateBack } from '@tinycld/core/client/lib/use-navigate-back'
import { useController } from '@tinycld/core/client/ui/form'
import { useParams } from 'one'
import { useState } from 'react'
import { View } from 'react-native'
import { EventForm } from '../components/EventForm'
import { FormPage } from '../components/FormPage'
import { GuestsField } from '../components/GuestsField'
import { useCalendarRights } from '../hooks/use-calendar-rights'
import { useEditEvent } from '../hooks/use-edit-event'
import { useNewEvent } from '../hooks/use-new-event'
import { deviceZone } from '../lib/device-zone'
import { nextHalfHour } from '../lib/event-form-seed'
import { useEventDraftStore } from '../stores/event-draft-store'

export { AppErrorBoundary as ErrorBoundary } from '@tinycld/core/client/components/AppErrorBoundary'

type Rights = ReturnType<typeof useCalendarRights>
type Edit = ReturnType<typeof useEditEvent>

const NOTHING = () => {}

export default function EventPage() {
    const { id = '' } = useParams<{ id: string }>()
    const rights = useCalendarRights()
    const goBack = useNavigateBack(() => packageHref('calendar'))

    // A new form for another event
    return (
        <View className="flex-1 bg-background">
            <DocumentTitle pkg="Calendar" title={id === 'new' ? 'New event' : 'Edit event'} />
            <Content key={id} id={id} rights={rights} goBack={goBack} />
        </View>
    )
}

interface ContentProps {
    id: string
    rights: Rights
    goBack: () => void
}

function Content({ id, rights, goBack }: ContentProps) {
    if (!rights.isReady) return <PageLoading />
    if (id !== 'new') return <EditPage id={id} rights={rights} goBack={goBack} />
    const first = rights.writable[0]
    if (!first) {
        return (
            <EmptyState
                message="You cannot add an event to a calendar."
                action={{ label: 'Back to calendar', onPress: goBack }}
            />
        )
    }
    return <NewPage calendar={first.id} rights={rights} goBack={goBack} />
}

function NewPage({ calendar, rights, goBack }: Omit<ContentProps, 'id'> & { calendar: string }) {
    // One time: a later quick create must not change the values of this form
    const [draft] = useState(() => useEventDraftStore.getState().draft)
    const [start] = useState(() => (draft ? new Date(draft.start) : nextHalfHour(new Date())))
    const event = useNewEvent({
        calendar,
        start,
        title: draft?.title ?? '',
        onSaved: NOTHING,
    })
    const { control, formState } = event.form
    const added = useController({ control, name: 'added' }).field
    // The start is filled in: only what the user did is a change. A title of quick create is text of the user
    const isDirty = formState.isDirty || Boolean(draft?.title)

    return (
        <FormPage
            title="New Event"
            onBack={goBack}
            onSave={event.onSave}
            isSaving={event.isSaving}
            isSaved={event.isSaved}
            isDirty={isDirty}
            fields={
                <EventForm
                    control={control}
                    isSubmitted={formState.isSubmitted}
                    calendars={rights.writable}
                    eventZone={deviceZone()}
                />
            }
            guests={
                <GuestsField
                    stored={[]}
                    added={added.value}
                    removed={[]}
                    onAdd={guest => added.onChange([...added.value, guest])}
                    onRemoveAdded={id => added.onChange(added.value.filter(g => g.id !== id))}
                    onRemoveStored={NOTHING}
                />
            }
        />
    )
}

function EditPage({ id, rights, goBack }: ContentProps) {
    const edit = useEditEvent(id, goBack)
    const { event } = edit
    const back = { label: 'Back to calendar', onPress: goBack }

    if (edit.isLoading) return <PageLoading />
    // What the user typed stays on the screen when another device deletes the event
    if (!event && !edit.isDirty) {
        return <EmptyState message="This event is not there any more" action={back} />
    }
    if (event && !rights.writes(event.calendar)) {
        const message = rights.byId.get(event.calendar)?.is_subscribed
            ? 'Events from subscribed calendars cannot be edited'
            : 'You can view this event but not change it'
        return <EmptyState message={message} action={back} />
    }
    return <EditForm edit={edit} rights={rights} goBack={goBack} />
}

function EditForm({ edit, rights, goBack }: Omit<ContentProps, 'id'> & { edit: Edit }) {
    const { control, formState } = edit.form
    const zone = edit.event?.timezone
    const calendarZone = rights.byId.get(edit.event?.calendar ?? '')?.timezone
    const isOtherZone = !edit.event?.all_day && zone && zone !== deviceZone()

    return (
        <FormPage
            title="Edit Event"
            onBack={goBack}
            onSave={edit.onSave}
            isSaving={edit.isSaving}
            isSaved={edit.isSaved}
            isDirty={edit.isDirty}
            fields={
                <EventForm
                    control={control}
                    isSubmitted={formState.isSubmitted}
                    calendars={rights.writable}
                    otherZone={isOtherZone ? zone : undefined}
                    eventZone={zone || calendarZone || deviceZone()}
                />
            }
            guests={
                <GuestsField
                    stored={edit.stored}
                    added={edit.guestChanges.added}
                    removed={edit.guestChanges.removed}
                    onAdd={edit.addGuest}
                    onRemoveAdded={edit.removeAdded}
                    onRemoveStored={edit.removeStored}
                />
            }
        />
    )
}
