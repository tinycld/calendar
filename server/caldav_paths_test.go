package calendar

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"

	"tinycld.org/core/caldav"
)

// CalDAV mounts at /dav/calendar and still answers at /calendar, where
// clients set up before the move point.
func TestCalDAVPaths_NewAndOldPrefixBothServe(t *testing.T) {
	env := setupICSApp(t)
	event := seedICSEvent(t, env, env.calendar, "PATH-EVENT", time.Date(2026, 5, 1, 9, 0, 0, 0, time.UTC))
	handler, _ := caldav.HandlerFor(env.app, []caldav.Source{calDAVSource}, caldav.HostBindings{})

	for _, prefix := range []string{"/dav/calendar", "/calendar"} {
		path := prefix + "/u/cal/" + env.calendar.Id + "/" + event.GetString("ical_uid") + ".ics"
		req := httptest.NewRequest(http.MethodGet, path, nil)
		req.SetBasicAuth(env.editor.GetString("username"), "Password123!")
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "PATH-EVENT") {
			t.Errorf("GET %s = %d %s", path, rec.Code, rec.Body.String())
		}
	}

	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/.well-known/caldav", nil))
	if loc := rec.Header().Get("Location"); loc != "/dav/calendar/" {
		t.Errorf("/.well-known/caldav redirects to %q, want /dav/calendar/", loc)
	}
}

// The ICS export writes an all-day event's exclusive DTEND: the app stores a
// one-day event as starting and ending on the same date.
func TestICSExport_AllDayEndIsExclusive(t *testing.T) {
	env := setupICSApp(t)
	event := seedICSEvent(t, env, env.calendar, "ALL-DAY", time.Date(2026, 5, 1, 0, 0, 0, 0, time.UTC))
	event.Set("all_day", true)
	event.Set("end", event.GetString("start"))
	if err := env.app.Save(event); err != nil {
		t.Fatal(err)
	}
	rec := env.exportReq(t, env.ownerToken, env.calendar.Id)
	body := rec.Body.String()
	if !strings.Contains(body, "DTSTART;VALUE=DATE:20260501") || !strings.Contains(body, "DTEND;VALUE=DATE:20260502") {
		t.Errorf("export = %s", body)
	}
}

// Under the shipped rules a viewer's calendar and the Invitations calendar are
// read-only (no DAV write privilege); an editor's is writable.
func TestCalDAVPaths_ViewerCalendarIsReadOnly(t *testing.T) {
	env := setupICSApp(t)
	handler, _ := caldav.HandlerFor(env.app, []caldav.Source{calDAVSource}, caldav.HostBindings{})
	propfind := func(user *core.Record, path string) string {
		req := httptest.NewRequest("PROPFIND", path, strings.NewReader(
			`<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:current-user-privilege-set/></d:prop></d:propfind>`))
		req.Header.Set("Depth", "0")
		req.Header.Set("Content-Type", "application/xml")
		req.SetBasicAuth(user.GetString("username"), "Password123!")
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		return rec.Body.String()
	}
	calPath := calDAVSource.Prefix + "/u/cal/" + env.calendar.Id + "/"
	if body := propfind(env.editor, calPath); !strings.Contains(body, "write") {
		t.Errorf("editor privilege set has no write: %s", body)
	}
	if body := propfind(env.viewer, calPath); strings.Contains(body, "write") || !strings.Contains(body, "read") {
		t.Errorf("viewer privilege set = %s, want read only", body)
	}
	if body := propfind(env.viewer, calDAVSource.Prefix+"/u/cal/invitations/"); strings.Contains(body, "write") {
		t.Errorf("Invitations privilege set = %s, want read only", body)
	}
	if n, _ := env.app.CountRecords("calendar_events"); n != 0 {
		t.Errorf("the write probe left %d event(s)", n)
	}
}

// A calendar shared after a client's first listing appears in its next
// listing at both prefixes, beside the Invitations calendar. (The read-only
// probe and the Invitations entry do not hide it.)
func TestCalDAVPaths_SharedCalendarAppearsInListing(t *testing.T) {
	env := setupGuestApp(t)
	sharee := calGuestUser(t, env.app, "x-sharee@test.local", "member")
	own := calAuthzCalendar(t, env.app, "Sharee own")
	calAuthzMember(t, env.app, own, sharee, "owner")
	handler, _ := caldav.HandlerFor(env.app, []caldav.Source{calDAVSource}, caldav.HostBindings{})
	list := func(prefix string) string {
		req := httptest.NewRequest("PROPFIND", prefix+"/u/cal/", strings.NewReader(
			`<?xml version="1.0"?><propfind xmlns="DAV:"><prop><displayname/><resourcetype/></prop></propfind>`))
		req.Header.Set("Depth", "1")
		req.Header.Set("Content-Type", "application/xml; charset=utf-8")
		req.SetBasicAuth(sharee.GetString("username"), "Password123!")
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		return rec.Body.String()
	}
	if strings.Contains(list("/calendar"), env.calendar.Id) {
		t.Fatal("the calendar is listed before it is shared")
	}
	calAuthzMember(t, env.app, env.calendar, sharee, "viewer")
	for _, prefix := range []string{"/calendar", "/dav/calendar"} {
		body := list(prefix)
		for _, want := range []string{env.calendar.Id, own.Id, "/u/cal/invitations/"} {
			if !strings.Contains(body, want) {
				t.Errorf("%s listing is missing %q: %s", prefix, want, body)
			}
		}
	}
}
