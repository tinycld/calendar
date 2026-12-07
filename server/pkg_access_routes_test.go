package calendar

import (
	"net/http"
	"strings"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// pkg_access_routes_test.go pins that a read-only package grant binds the raw
// calendar routes that write. Core's guard runs only on the records API's
// create/update/delete hooks, so a raw route must check it itself:
//
//	POST /api/calendar/import             writes events   -> checked
//	POST /api/calendar/events/{id}/rsvp   writes an event -> checked
//	GET  /api/calendar/export             reads           -> not a write
//
// A read-only grant still reads, the same as over REST.

func giveCalendarReadonly(t *testing.T, app core.App, user *core.Record) {
	t.Helper()
	users, err := app.FindCollectionByNameOrId("users")
	if err != nil {
		t.Fatal(err)
	}
	access, err := app.FindCollectionByNameOrId("org_pkg_access")
	if err != nil {
		access = core.NewBaseCollection("org_pkg_access")
		access.Fields.Add(
			&core.RelationField{Name: "user", Required: true, CollectionId: users.Id, MaxSelect: 1},
			&core.TextField{Name: "pkg", Required: true},
			&core.SelectField{Name: "access", Required: true, Values: []string{"full", "readonly", "none"}, MaxSelect: 1},
		)
		if err := app.Save(access); err != nil {
			t.Fatal(err)
		}
	}
	row := core.NewRecord(access)
	row.Set("user", user.Id)
	row.Set("pkg", "calendar")
	row.Set("access", "readonly")
	if err := app.Save(row); err != nil {
		t.Fatal(err)
	}
}

func TestICSImport_ReadonlyGrantRefused(t *testing.T) {
	env := setupICSApp(t)
	giveCalendarReadonly(t, env.app, env.editor)

	rec := env.importReq(t, env.editorToken, env.calendar.Id, icsDoc("urn:uuid:ro-1", "Readonly import"))
	if rec.Code != http.StatusForbidden {
		t.Fatalf("read-only editor import = %d %s, want 403", rec.Code, rec.Body.String())
	}
	if n, _ := env.app.CountRecords("calendar_events"); n != 0 {
		t.Fatalf("a refused import wrote %d event(s)", n)
	}
}

func TestICSExport_ReadonlyGrantStillReads(t *testing.T) {
	env := setupICSApp(t)
	giveCalendarReadonly(t, env.app, env.editor)
	if rec := env.exportReq(t, env.editorToken, env.calendar.Id); rec.Code != http.StatusOK {
		t.Fatalf("read-only export = %d, want 200", rec.Code)
	}
}

func TestRSVP_ReadonlyGrantRefused(t *testing.T) {
	env := setupGuestApp(t)
	event := env.seedGuestEvent(t, "default", guestEntry("ics-outsider@test.local", "pending"))
	giveCalendarReadonly(t, env.app, env.outsider)

	if rec := env.rsvp(t, env.outsiderToken, event.Id, "yes"); rec.Code != http.StatusForbidden {
		t.Fatalf("read-only rsvp = %d, want 403", rec.Code)
	}
	stored, _ := env.app.FindRecordById("calendar_events", event.Id)
	if eventGuests(stored)[0]["rsvp"] != "pending" {
		t.Error("a refused rsvp was stored")
	}
}

// A calendar with no events exports as an empty VCALENDAR, not a 500.
func TestICSExport_EmptyCalendar(t *testing.T) {
	env := setupICSApp(t)
	rec := env.exportReq(t, env.ownerToken, env.calendar.Id)
	if rec.Code != http.StatusOK {
		t.Fatalf("empty export = %d %s", rec.Code, rec.Body.String())
	}
	body := rec.Body.String()
	if !strings.HasPrefix(body, "BEGIN:VCALENDAR") || !strings.Contains(body, "END:VCALENDAR") {
		t.Errorf("empty export = %q", body)
	}
}
