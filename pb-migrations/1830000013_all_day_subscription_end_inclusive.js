/// <reference path="../../tinycld/server/pb_data/types.d.ts" />
// Store the last day, not the day after, as the end of an all-day event that
// a calendar subscription imported.
//
// The app reads an all-day event's `end` as its last day; iCalendar's DTEND is
// the day after. Until the CalDAV/ICS codec converted between them
// (caldav.EventMap.AllDayEndInclusive), every imported all-day event kept the
// raw DTEND and showed one extra day.
//
// Only subscription rows are fixed here. Every one of them was written by the
// codec from a feed, so its end is DTEND for certain. The sync does not repair
// them itself: it skips an event whose DTSTAMP predates the last sync. An
// all-day row created over CalDAV or by the ICS import has the same problem,
// but nothing tells it apart from a row the web editor wrote (a one-day web
// event and a CalDAV event from the 26th to the 27th look alike), so those
// are left alone; a client fixes its own on the next change it sends.
//
// `end > start` keeps the change from ever moving an end before its start.
// Static SQL; the values come from the rows themselves.
//
// Covered by server/allday_migration_test.go.
migrate(
    app => {
        app.db()
            .newQuery(`
                UPDATE calendar_events
                SET "end" = strftime('%Y-%m-%d %H:%M:%fZ', "end", '-1 day')
                WHERE all_day = 1
                    AND from_subscription = 1
                    AND "end" != ''
                    AND "end" > start
            `)
            .execute()
    },
    app => {
        app.db()
            .newQuery(`
                UPDATE calendar_events
                SET "end" = strftime('%Y-%m-%d %H:%M:%fZ', "end", '+1 day')
                WHERE all_day = 1
                    AND from_subscription = 1
                    AND "end" != ''
            `)
            .execute()
    }
)
