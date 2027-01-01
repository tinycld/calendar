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
import { useGuestEntry } from '../hooks/use-guest-entry'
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
    const guests = useGuestEntry({
        stored: [],
        added: added.value,
        removed: [],
        // Of the values of now: the save reads them before the next render
        onAdd: guest => added.onChange([...event.form.getValues('added'), guest]),
    })
    // The start is filled in: only what the user did is a change. A title of quick create is text of the user
    const isDirty = formState.isDirty || Boolean(draft?.title) || guests.text.trim() !== ''
    const save = async () => {
        if ((await guests.take()) !== false) event.onSave()
    }

    return (
        <FormPage
            title="New Event"
            onBack={goBack}
            onSave={() => void save()}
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
                    entry={guests}
                    added={added.value}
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
    const problem = problemOf(event, rights)
    // A form with changes stays, with the reason: the typed text must not go with the right
    if (problem && !edit.isDirty) return <EmptyState message={problem} action={back} />
    return <EditForm edit={edit} rights={rights} goBack={goBack} problem={problem} />
}

/** Why the user cannot save this event. `undefined` when they can. */
function problemOf(event: Edit['event'], rights: Rights) {
    if (!event) return 'This event is not there any more'
    if (rights.writes(event.calendar)) return undefined
    return rights.byId.get(event.calendar)?.is_subscribed
        ? 'Events from subscribed calendars cannot be edited'
        : 'You can view this event but not change it'
}

type EditFormProps = Omit<ContentProps, 'id'> & { edit: Edit; problem: string | undefined }

function EditForm({ edit, rights, goBack, problem }: EditFormProps) {
    const { control, formState } = edit.form
    const guests = useGuestEntry({
        stored: edit.stored,
        added: edit.guestChanges.added,
        removed: edit.guestChanges.removed,
        onAdd: edit.addGuest,
    })
    const save = async () => {
        const typed = await guests.take()
        if (typed !== false) edit.onSave(typed)
    }
    const zone = edit.event?.timezone
    const calendarZone = rights.byId.get(edit.event?.calendar ?? '')?.timezone
    const isOtherZone = !edit.event?.all_day && zone && zone !== deviceZone()

    return (
        <FormPage
            title="Edit Event"
            onBack={goBack}
            onSave={() => void save()}
            problem={problem}
            isSaving={edit.isSaving}
            isSaved={edit.isSaved}
            isDirty={edit.isDirty || guests.text.trim() !== ''}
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
                    entry={guests}
                    added={edit.guestChanges.added}
                    onRemoveAdded={edit.removeAdded}
                    onRemoveStored={edit.removeStored}
                />
            }
        />
    )
}
