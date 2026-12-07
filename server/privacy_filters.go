package calendar

import (
	"fmt"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// Private events in client filters and sorts.
//
// The OnRecordEnrich hook in privacy.go masks the copy of a private event that
// is sent to a reader. PocketBase evaluates a client's `filter` and `sort` on
// the stored columns, so without more a member who reads "Busy" could test the
// hidden text with `?filter=title~"x"`, order by it, reach it from
// calendar_calendars through `calendar_events_via_calendar.title`, or use it
// in a realtime subscription filter.
//
// A field mask of the PocketBase fork (core.SetFieldMask) closes that path. In
// a client filter or sort of a reader who is not a superuser, each field of
// eventDetailMask reads as its masked value unless eventDetailsRule holds for
// that reader and row. Both come from privacy.go, the same definitions the
// enrich hook uses, so the filter and the response cannot disagree. The
// collection rules still read the real values.

// registerPrivateEventFilterMasks declares the field masks on calendar_events.
// Takes core.App so a tests.TestApp can bind it directly.
func registerPrivateEventFilterMasks(app core.App) {
	for field, value := range eventDetailMask {
		mask := core.FieldMask{Condition: eventDetailsRule, Value: value}
		if err := core.SetFieldMask(app, "calendar_events", field, mask); err != nil {
			// The inputs are constants, so this is a programming error. Stop
			// the boot rather than serve unmasked filters.
			panic(fmt.Sprintf("calendar: register the private event mask of %s: %v", field, err))
		}
	}
}
