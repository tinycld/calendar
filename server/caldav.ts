// The calendars of each user for CalDAV, at `/dav/cal/...`. There is no alias: `/calendar` is the page of this package.
// The rules of `schema.ts` decide what a phone reads and writes
import { registries } from 'ferrobase:server'

registries.provide('dav.calendars', {
    name: 'calendar',
    schedulingDefault: true,
    parent: {
        collection: 'calendar/calendars',
        owner: 'owner',
        members: {
            collection: 'calendar/members',
            parent: 'calendar',
            user: 'user',
            color: 'color',
        },
        name: 'name',
        description: 'description',
        color: 'color',
        timezone: 'timezone',
        order: 'sort',
    },
    objects: {
        collection: 'calendar/events',
        parent: 'calendar',
        raw: 'ics',
        mark: 'ics_mark',
        href: 'dav_name',
        modified: 'updated',
        index: {
            uid: 'ical_uid',
            component: 'kind',
            summary: 'title',
            description: 'description',
            location: 'location',
            start: 'start',
            end: 'ends',
            allDay: 'all_day',
            tz: 'timezone',
            rrule: 'recurrence',
            recurrenceEnd: 'recurrence_end',
            status: 'status',
            transp: 'busy_status',
            organizer: 'organizer_email',
        },
    },
    // The app shows no task
    components: ['VEVENT'],
})
