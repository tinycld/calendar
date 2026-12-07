package calendar

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/apis"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/subscriptions"

	"tinycld.org/core/audit"
	"tinycld.org/core/caldav"
	"tinycld.org/core/search"
)

// privacy_test.go pins private-event masking on every read path: the records
// API (list and view), realtime, CalDAV, the ICS export, search, reminders and
// personal automation rules. The fixture is the shipped migrations with an
// owner, an editor, a viewer and an outsider (setupICSApp).

const (
	secretTitle    = "SECRET-PRIVATE-TITLE"
	secretDesc     = "SECRET-PRIVATE-DESC"
	secretLocation = "SECRET-PRIVATE-ROOM"
	secretGuest    = "secret-guest@test.local"
)

var secretMarkers = []string{secretTitle, secretDesc, secretLocation, secretGuest}

type privacyEnv struct {
	*icsEnv
	private *core.Record
}

func setupPrivacyApp(t *testing.T) *privacyEnv {
	t.Helper()
	env := setupICSApp(t)
	registerPrivateEventMasking(env.app)
	return &privacyEnv{icsEnv: env, private: seedPrivateEvent(t, env, env.owner)}
}

// seedPrivateEvent writes a private event created by createdBy, and indexes it
// for search the way the FTS sync hook would.
func seedPrivateEvent(t *testing.T, env *icsEnv, createdBy *core.Record) *core.Record {
	t.Helper()
	col, err := env.app.FindCollectionByNameOrId("calendar_events")
	if err != nil {
		t.Fatal(err)
	}
	r := core.NewRecord(col)
	r.Set("calendar", env.calendar.Id)
	r.Set("created_by", createdBy.Id)
	r.Set("title", secretTitle)
	r.Set("description", secretDesc)
	r.Set("location", secretLocation)
	r.Set("guests", []map[string]any{{"email": secretGuest, "name": "Guest", "rsvp": "pending", "role": "attendee"}})
	r.Set("reminder", 15)
	r.Set("start", "2026-03-02 09:00:00.000Z")
	r.Set("end", "2026-03-02 10:00:00.000Z")
	r.Set("busy_status", "busy")
	r.Set("visibility", "private")
	if err := env.app.Save(r); err != nil {
		t.Fatalf("seed private event: %v", err)
	}
	if _, err := env.app.DB().NewQuery(`
		INSERT INTO fts_calendar_events (record_id, title, description, location)
		VALUES ({:id}, {:t}, {:d}, {:l})
	`).Bind(map[string]any{"id": r.Id, "t": secretTitle, "d": secretDesc, "l": secretLocation}).
		Execute(); err != nil {
		t.Fatal(err)
	}
	return r
}

func (env *privacyEnv) get(t *testing.T, token, url string) string {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, url, nil)
	req.Header.Set("Authorization", token)
	rec := env.do(t, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET %s = %d: %s", url, rec.Code, rec.Body.String())
	}
	return rec.Body.String()
}

func wantMasked(t *testing.T, path, body string) {
	t.Helper()
	for _, secret := range secretMarkers {
		if strings.Contains(body, secret) {
			t.Errorf("%s: a reader who may not see the details got %q", path, secret)
		}
	}
	if !strings.Contains(body, privateEventTitle) {
		t.Errorf("%s: the masked event is missing; want it shown as %q", path, privateEventTitle)
	}
}

func wantDetails(t *testing.T, path, body string) {
	t.Helper()
	for _, secret := range []string{secretTitle, secretDesc, secretLocation} {
		if !strings.Contains(body, secret) {
			t.Errorf("%s: a reader who may see the details did not get %q", path, secret)
		}
	}
}

// --- records API -----------------------------------------------------------

func TestPrivacy_RecordsAPI_ViewerGetsBusyBlock(t *testing.T) {
	env := setupPrivacyApp(t)
	wantMasked(t, "list", env.get(t, env.viewerToken, "/api/collections/calendar_events/records"))
	view := env.get(t, env.viewerToken, "/api/collections/calendar_events/records/"+env.private.Id)
	wantMasked(t, "view", view)
	// The time block itself is what a viewer is owed.
	if !strings.Contains(view, "2026-03-02 09:00:00.000Z") {
		t.Errorf("view: the start time was masked too: %s", view)
	}
}

func TestPrivacy_RecordsAPI_EditorAndOwnerSeeDetails(t *testing.T) {
	env := setupPrivacyApp(t)
	wantDetails(t, "editor view", env.get(t, env.editorToken, "/api/collections/calendar_events/records/"+env.private.Id))
	wantDetails(t, "owner list", env.get(t, env.ownerToken, "/api/collections/calendar_events/records"))
}

// The event's creator sees it, even with a role that would not.
func TestPrivacy_RecordsAPI_CreatorSeesDetails(t *testing.T) {
	env := setupICSApp(t)
	registerPrivateEventMasking(env.app)
	own := seedPrivateEvent(t, env, env.viewer)
	wantDetails(t, "creator view", (&privacyEnv{icsEnv: env}).get(t, env.viewerToken,
		"/api/collections/calendar_events/records/"+own.Id))
}

func TestPrivacy_RecordsAPI_NonPrivateEventIsNotMasked(t *testing.T) {
	env := setupPrivacyApp(t)
	open := seedICSEvent(t, env.icsEnv, env.calendar, "OPEN-EVENT-TITLE", time.Date(2026, 3, 3, 9, 0, 0, 0, time.UTC))
	body := env.get(t, env.viewerToken, "/api/collections/calendar_events/records/"+open.Id)
	if !strings.Contains(body, "OPEN-EVENT-TITLE") {
		t.Errorf("a default-visibility event was masked: %s", body)
	}
}

// An expand from another collection runs the enrich hooks of the expanded
// record too.
func TestPrivacy_RecordsAPI_ExpandIsMasked(t *testing.T) {
	env := setupPrivacyApp(t)
	body := env.get(t, env.viewerToken,
		"/api/collections/calendar_calendars/records/"+env.calendar.Id+"?expand=calendar_events_via_calendar")
	for _, secret := range secretMarkers {
		if strings.Contains(body, secret) {
			t.Errorf("expand: viewer got %q", secret)
		}
	}
}

// --- realtime --------------------------------------------------------------

func TestPrivacy_Realtime_ViewerGetsBusyBlock(t *testing.T) {
	env := setupPrivacyApp(t)
	// Building the router binds the realtime record hooks.
	env.get(t, env.viewerToken, "/api/collections/calendar_events/records")

	client := subscriptions.NewDefaultClient()
	client.Set(apis.RealtimeClientAuthKey, env.viewer)
	client.Subscribe("calendar_events")
	env.app.SubscriptionsBroker().Register(client)
	t.Cleanup(func() { env.app.SubscriptionsBroker().Unregister(client.Id()) })

	env.private.Set("location", secretLocation+"-2")
	if err := env.app.Save(env.private); err != nil {
		t.Fatal(err)
	}

	select {
	case msg := <-client.Channel():
		wantMasked(t, "realtime", string(msg.Data))
	case <-time.After(5 * time.Second):
		t.Fatal("no realtime message arrived for the viewer")
	}
}

// --- CalDAV ----------------------------------------------------------------

func TestPrivacy_CalDAV_ViewerGetsBusyBlock(t *testing.T) {
	env := setupPrivacyApp(t)
	handler, _ := caldav.HandlerFor(env.app, []caldav.Source{calDAVSource}, caldav.HostBindings{})

	get := func(user *core.Record) string {
		req := httptest.NewRequest(http.MethodGet,
			calDAVSource.Prefix+"/u/cal/"+env.calendar.Id+"/"+env.private.GetString("ical_uid")+".ics", nil)
		req.SetBasicAuth(user.GetString("username"), "Password123!")
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("CalDAV GET as %s = %d: %s", user.Email(), rec.Code, rec.Body.String())
		}
		body, _ := io.ReadAll(rec.Body)
		return string(body)
	}

	wantMasked(t, "caldav viewer", get(env.viewer))
	wantDetails(t, "caldav editor", get(env.editor))
}

// --- ICS export ------------------------------------------------------------

func TestPrivacy_ICSExport_ViewerGetsBusyBlock(t *testing.T) {
	env := setupPrivacyApp(t)
	rec := env.exportReq(t, env.viewerToken, env.calendar.Id)
	if rec.Code != http.StatusOK {
		t.Fatalf("viewer export = %d", rec.Code)
	}
	wantMasked(t, "export viewer", rec.Body.String())

	rec = env.exportReq(t, env.editorToken, env.calendar.Id)
	if rec.Code != http.StatusOK {
		t.Fatalf("editor export = %d", rec.Code)
	}
	wantDetails(t, "export editor", rec.Body.String())
}

// --- search ----------------------------------------------------------------

// A hit alone says the event's text matched, so a viewer must get none.
func TestPrivacy_Search_ViewerGetsNoHit(t *testing.T) {
	env := setupPrivacyApp(t)
	query := search.Query{Include: []string{"SECRET"}, Limit: 25}

	result, err := searchEvents(env.app, env.viewer.Id, query)
	if err != nil {
		t.Fatal(err)
	}
	if len(result.Rows) != 0 || result.Total != 0 {
		t.Errorf("viewer search = %+v, want no hit for a private event", result)
	}

	for _, user := range []*core.Record{env.owner, env.editor} {
		result, err := searchEvents(env.app, user.Id, query)
		if err != nil {
			t.Fatal(err)
		}
		if len(result.Rows) != 1 {
			t.Errorf("%s search = %+v, want the private event", user.Email(), result.Rows)
		}
	}
}

// --- reminders and personal rules -------------------------------------------

func TestPrivacy_ReminderAndRuleOwners_SkipViewer(t *testing.T) {
	env := setupPrivacyApp(t)

	got := map[string]bool{}
	for _, id := range eventOwnerResolver(env.app, env.private) {
		got[id] = true
	}
	if got[env.viewer.Id] {
		t.Error("a viewer's personal rules fire on a private event they cannot read")
	}
	if !got[env.owner.Id] || !got[env.editor.Id] {
		t.Errorf("owners = %v, want the owner and the editor", got)
	}

	recipients := reminderRecipients(env.app, env.private)
	for _, id := range recipients {
		if id == env.viewer.Id {
			t.Error("a viewer gets the reminder, and with it the title, of a private event")
		}
	}
	if len(recipients) != 2 {
		t.Errorf("reminder recipients = %v, want the owner and the editor", recipients)
	}
}

// The audit log is readable by admins who are not members of the calendar, so
// a private event's title must not become its audit label.
func TestEventAuditLabel_PrivateEventIsNeutral(t *testing.T) {
	env := setupPrivacyApp(t)
	if got := eventAuditLabel(env.private); got != privateEventAuditLabel {
		t.Errorf("private label = %q, want %q", got, privateEventAuditLabel)
	}
	open := seedICSEvent(t, env.icsEnv, env.calendar, "OPEN-EVENT-TITLE", time.Date(2026, 3, 3, 9, 0, 0, 0, time.UTC))
	if got := eventAuditLabel(open); got != "OPEN-EVENT-TITLE" {
		t.Errorf("default label = %q, want the title", got)
	}
}

// Diffs and delete snapshots of a private event carry no details either: the
// config the package registers redacts them per record.
func TestEventAudit_PrivateEventDetailsAreRedacted(t *testing.T) {
	env := setupPrivacyApp(t)
	config := eventAuditConfig()

	snapshot, _ := json.Marshal(audit.BuildSnapshot(env.private, config.RedactRecord(env.private)...))
	for _, secret := range []string{secretTitle, secretDesc, secretLocation, secretGuest} {
		if strings.Contains(string(snapshot), secret) {
			t.Errorf("delete snapshot leaks %q: %s", secret, snapshot)
		}
	}

	// Making an event private: the old title is on the "before" side.
	open := seedICSEvent(t, env.icsEnv, env.calendar, "OPEN-TITLE", time.Date(2026, 3, 3, 9, 0, 0, 0, time.UTC))
	original, _ := env.app.FindRecordById("calendar_events", open.Id)
	current, _ := env.app.FindRecordById("calendar_events", open.Id)
	current.Set("visibility", "private")
	current.Set("title", "NEW-SECRET-TITLE")
	redact := append(config.RedactRecord(original), config.RedactRecord(current)...)
	diff, _ := json.Marshal(audit.ComputeDiff(original, current, redact...))
	if strings.Contains(string(diff), "OPEN-TITLE") || strings.Contains(string(diff), "NEW-SECRET-TITLE") {
		t.Errorf("diff leaks a title: %s", diff)
	}

	// An event that is not private keeps its values in the log.
	if got := config.RedactRecord(original); len(got) != 0 {
		t.Errorf("a default event is redacted: %v", got)
	}
}
