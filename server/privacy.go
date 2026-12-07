package calendar

import (
	"ganigeorgiev.com/pocketbase/pocketbase/core"

	"tinycld.org/core/audit"
)

// Private events.
//
// An event whose visibility is "private" shows its details only to the user
// who created it, to the members who may edit its calendar (owner and
// editor), and to its invited guests. Every other member of the calendar sees
// the time block as busy and nothing else: no title, description, location,
// guests or reminder.
//
// Guests see the details on purpose: an invitation to a meeting whose title,
// place and attendees are hidden is not one a person can answer. "Private"
// hides the event from the calendar's other members, not from the people
// invited to it.
//
// The masking is an OnRecordEnrich hook because that is the one seam every
// read of a record passes: the records API (list, view, expand), realtime
// messages, and core's CalDAV server, which runs the same hooks on each object
// it serves. The ICS export calls apis.EnrichRecords for the same reason.
// Search does not serve records, so its FTS scope drops private hits instead
// (search.go).
//
// Masking changes only the copy sent to the reader. The members it applies to
// cannot write events (the update rule admits owner and editor only), so a
// masked row is never saved back.

const (
	visibilityPrivate = "private"
	// privateEventTitle is what a member who may not see the details reads as
	// the event's title.
	privateEventTitle = "Busy"
)

// registerPrivateEventMasking masks private events for readers who may not see
// their details. Takes core.App so a tests.TestApp can bind it directly.
func registerPrivateEventMasking(app core.App) {
	// The same fields read as masked in client filters and sorts
	// (privacy_filters.go), so a filter cannot test what the response hides.
	registerPrivateEventFilterMasks(app)

	app.OnRecordEnrich("calendar_events").BindFunc(func(e *core.RecordEnrichEvent) error {
		var auth *core.Record
		if e.RequestInfo != nil {
			auth = e.RequestInfo.Auth
		}
		if auth != nil && auth.IsSuperuser() {
			return e.Next()
		}
		userID, email := "", ""
		if auth != nil {
			userID, email = auth.Id, auth.Email()
		}
		if !userSeesEventDetails(e.App, userID, email, e.Record) {
			maskEventDetails(e.Record)
		}
		return e.Next()
	})
}

// THE PRIVATE-EVENT DETAILS CONDITION.
//
// Who may read a private event's details is defined once, here, in two forms
// that must agree (privacy_rule_test.go checks them against each other):
//
//   - eventDetailsRule, a PocketBase rule over a calendar_events row, for code
//     that evaluates in SQL (a field mask on filters and sorts, say);
//   - userSeesEventDetails, the same decision in Go, for the enrich hook, the
//     reminders and the personal rules.
//
// The reader sees the details when the event is not private, or they created
// it, or they are an owner or editor of its calendar, or their address is on
// its guest list (exact, case-insensitive match through calendar_event_guests).
const eventDetailsRule = `visibility != "private" || ` +
	`(@request.auth.id != "" && (` +
	`created_by = @request.auth.id || ` +
	`(calendar.calendar_members_via_calendar.user ?= @request.auth.id && ` +
	`(calendar.calendar_members_via_calendar.role ?= "owner" || ` +
	`calendar.calendar_members_via_calendar.role ?= "editor")) || ` +
	`(@request.auth.email != "" && calendar_event_guests_via_event.email ?= @request.auth.email:lower)))`

// eventDetailMask maps each field a reader who may not see the details does
// not get to the value they read instead.
var eventDetailMask = map[string]any{
	"title":       privateEventTitle,
	"description": "",
	"location":    "",
	"guests":      []any{},
	"reminder":    0,
}

// userSeesEventDetails reports whether the user (userID, with address email)
// may read the event's details: the Go form of eventDetailsRule. Every event
// that is not private is readable in full by whoever may read it at all; the
// collection rules decide that.
func userSeesEventDetails(app core.App, userID, email string, event *core.Record) bool {
	if event.GetString("visibility") != visibilityPrivate {
		return true
	}
	if userID == "" {
		return false
	}
	if userID == event.GetString("created_by") || isEventGuest(event, email) {
		return true
	}
	return writableCalendarRoles[calendarRole(app, event.GetString("calendar"), userID)]
}

// calendarRole returns userID's role on the calendar, or "" when they have no
// membership or the lookup fails. A failure denies: the details stay masked.
func calendarRole(app core.App, calendarID, userID string) string {
	if calendarID == "" || userID == "" {
		return ""
	}
	rows, err := app.FindRecordsByFilter(
		"calendar_members",
		"calendar = {:calendar} && user = {:user}",
		"", 1, 0,
		map[string]any{"calendar": calendarID, "user": userID},
	)
	if err != nil {
		log.Warn("calendar role lookup failed; masking the private event",
			"calendar", calendarID, "err", err)
		return ""
	}
	if len(rows) == 0 {
		return ""
	}
	return rows[0].GetString("role")
}

// maskEventDetails blanks every field that says what a private event is,
// keeping when it is and whether it blocks time.
func maskEventDetails(event *core.Record) {
	for field, masked := range eventDetailMask {
		event.Set(field, masked)
	}
}

// privateEventAuditLabel names a private event in the audit log.
const privateEventAuditLabel = "Private event"

// eventAuditLabel is the audit-log label of an event: its title, or a neutral
// label for a private event. The audit log is read by admins who need not be
// members of the calendar, so it must not carry a private event's title.
func eventAuditLabel(event *core.Record) string {
	if event.GetString("visibility") == visibilityPrivate {
		return privateEventAuditLabel
	}
	return event.GetString("title")
}

// eventAuditConfig is how calendar_events is audited: a private event gets a
// neutral label, and its details stay out of diffs and delete snapshots. A
// change that makes an event private is redacted on both sides (core audit
// unions the before and after records), so the old title is not left in the
// "before" value.
func eventAuditConfig() *audit.CollectionConfig {
	return &audit.CollectionConfig{
		ExtractLabel: eventAuditLabel,
		RedactRecord: func(event *core.Record) []string {
			if event.GetString("visibility") != visibilityPrivate {
				return nil
			}
			return []string{"title", "description", "location", "guests"}
		},
	}
}

// usersWhoSeeEventDetails narrows userIDs to the users who may read the
// event's details, for the server paths that act for a user without a
// request: reminders and personal automation rules.
func usersWhoSeeEventDetails(app core.App, event *core.Record, userIDs []string) []string {
	if event.GetString("visibility") != visibilityPrivate {
		return userIDs
	}
	out := make([]string, 0, len(userIDs))
	for _, id := range userIDs {
		email := ""
		if user, err := app.FindRecordById("users", id); err == nil {
			email = user.Email()
		}
		if userSeesEventDetails(app, id, email, event) {
			out = append(out, id)
		}
	}
	return out
}
