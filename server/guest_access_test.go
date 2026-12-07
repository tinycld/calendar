package calendar

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"

	"tinycld.org/core/caldav"
	"tinycld.org/core/search"
)

// guest_access_test.go covers invited guests: the shipped read rules
// (migration 1830000012), the address mirror they match on, the RSVP route and
// the invitation notification. The fixture is setupICSApp (shipped migrations;
// owner, editor, viewer, outsider) with the guest Go bound.

type guestEnv struct {
	*privacyEnv
}

func setupGuestApp(t *testing.T) *guestEnv {
	t.Helper()
	env := setupICSApp(t)
	registerPrivateEventMasking(env.app)
	registerGuestSync(env.app)
	env.app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		bindRSVPEndpoint(env.app, e)
		return e.Next()
	})
	return &guestEnv{privacyEnv: &privacyEnv{icsEnv: env}}
}

func guestEntry(email, rsvp string) map[string]any {
	return map[string]any{"email": email, "name": "", "rsvp": rsvp, "role": "attendee"}
}

// seedGuestEvent writes an event through the app, so the guest mirror is
// filled by the same hook that runs in production.
func (env *guestEnv) seedGuestEvent(t *testing.T, visibility string, guests ...map[string]any) *core.Record {
	t.Helper()
	col, err := env.app.FindCollectionByNameOrId("calendar_events")
	if err != nil {
		t.Fatal(err)
	}
	r := core.NewRecord(col)
	r.Set("calendar", env.calendar.Id)
	r.Set("created_by", env.owner.Id)
	r.Set("title", "GUEST-EVENT-TITLE")
	r.Set("location", "GUEST-EVENT-ROOM")
	r.Set("start", "2026-04-01 09:00:00.000Z")
	r.Set("end", "2026-04-01 10:00:00.000Z")
	r.Set("busy_status", "busy")
	r.Set("visibility", visibility)
	r.Set("guests", guests)
	if err := env.app.Save(r); err != nil {
		t.Fatalf("seed guest event: %v", err)
	}
	return r
}

func (env *guestEnv) status(t *testing.T, token, url string) (int, string) {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, url, nil)
	req.Header.Set("Authorization", token)
	rec := env.do(t, req)
	return rec.Code, rec.Body.String()
}

func (env *guestEnv) rsvp(t *testing.T, token, eventID, answer string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, "/api/calendar/events/"+eventID+"/rsvp",
		strings.NewReader(`{"answer":"`+answer+`"}`))
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", token)
	}
	return env.do(t, req)
}

// --- read rules ------------------------------------------------------------

// The outsider is in no role on the calendar; only the guest list admits them.
// The stored address has different capitals from the account's.
func TestGuestRules_InvitedGuestCanViewAndList(t *testing.T) {
	env := setupGuestApp(t)
	event := env.seedGuestEvent(t, "default", guestEntry("ICS-Outsider@Test.Local", "pending"))

	code, body := env.status(t, env.outsiderToken, "/api/collections/calendar_events/records/"+event.Id)
	if code != http.StatusOK || !strings.Contains(body, "GUEST-EVENT-TITLE") {
		t.Fatalf("guest view = %d %s", code, body)
	}
	_, body = env.status(t, env.outsiderToken, "/api/collections/calendar_events/records")
	if !strings.Contains(body, event.Id) {
		t.Errorf("guest list does not include the event: %s", body)
	}
}

// Addresses that contain, or are contained in, the caller's address must not
// admit them: the match is on the whole address.
func TestGuestRules_NoSubstringMatch(t *testing.T) {
	env := setupGuestApp(t)
	event := env.seedGuestEvent(t, "default",
		guestEntry("xics-outsider@test.local", "pending"),
		guestEntry("ics-outsider@test.local.example", "pending"),
		guestEntry("outsider@test.local", "pending"),
	)
	code, _ := env.status(t, env.outsiderToken, "/api/collections/calendar_events/records/"+event.Id)
	if code != http.StatusNotFound {
		t.Fatalf("a near-miss address admitted the caller: %d", code)
	}
}

// A guest removed from the list loses the event.
func TestGuestRules_RemovedGuestLosesAccess(t *testing.T) {
	env := setupGuestApp(t)
	event := env.seedGuestEvent(t, "default", guestEntry("ics-outsider@test.local", "pending"))
	event.Set("guests", []any{})
	if err := env.app.Save(event); err != nil {
		t.Fatal(err)
	}
	code, _ := env.status(t, env.outsiderToken, "/api/collections/calendar_events/records/"+event.Id)
	if code != http.StatusNotFound {
		t.Fatalf("a removed guest still reads the event: %d", code)
	}
	rows, _ := env.app.FindRecordsByFilter(guestsCollection, "event = {:e}", "", 0, 0, map[string]any{"e": event.Id})
	if len(rows) != 0 {
		t.Errorf("guest mirror rows left behind: %d", len(rows))
	}
}

// An invited guest of a private event sees its details (privacy.go explains
// why); a viewer who is not invited still sees "Busy".
func TestGuestRules_PrivateEventDetailsForGuestOnly(t *testing.T) {
	env := setupGuestApp(t)
	event := env.seedGuestEvent(t, "private", guestEntry("ics-outsider@test.local", "pending"))

	_, body := env.status(t, env.outsiderToken, "/api/collections/calendar_events/records/"+event.Id)
	if !strings.Contains(body, "GUEST-EVENT-TITLE") {
		t.Errorf("an invited guest got the private event masked: %s", body)
	}
	_, body = env.status(t, env.viewerToken, "/api/collections/calendar_events/records/"+event.Id)
	if strings.Contains(body, "GUEST-EVENT-TITLE") || !strings.Contains(body, privateEventTitle) {
		t.Errorf("an uninvited viewer got the private details: %s", body)
	}
}

// The mirror table is not a way in: a user sees only their own rows and
// cannot write any.
func TestGuestRules_MirrorTableIsOwnRowsOnly(t *testing.T) {
	env := setupGuestApp(t)
	env.seedGuestEvent(t, "default", guestEntry("ics-outsider@test.local", "pending"))

	_, body := env.status(t, env.viewerToken, "/api/collections/calendar_event_guests/records")
	if !strings.Contains(body, `"totalItems":0`) {
		t.Errorf("a user listed someone else's guest rows: %s", body)
	}
	_, body = env.status(t, env.outsiderToken, "/api/collections/calendar_event_guests/records")
	if !strings.Contains(body, `"totalItems":1`) {
		t.Errorf("a guest cannot list their own row: %s", body)
	}

	req := httptest.NewRequest(http.MethodPost, "/api/collections/calendar_event_guests/records",
		strings.NewReader(`{"event":"x","email":"ics-viewer@test.local"}`))
	req.Header.Set("Authorization", env.viewerToken)
	req.Header.Set("Content-Type", "application/json")
	if rec := env.do(t, req); rec.Code < 400 {
		t.Fatalf("a client wrote a guest row: %d", rec.Code)
	}
}

// --- RSVP route -------------------------------------------------------------

func TestRSVP_GuestAnswersAndOnlyTheirEntryChanges(t *testing.T) {
	env := setupGuestApp(t)
	other := guestEntry("ada@example.com", "declined")
	other["custom"] = "kept"
	event := env.seedGuestEvent(t, "default", other, guestEntry("ICS-OUTSIDER@test.local", "pending"))

	rec := env.rsvp(t, env.outsiderToken, event.Id, "yes")
	if rec.Code != http.StatusOK {
		t.Fatalf("rsvp = %d %s", rec.Code, rec.Body.String())
	}
	var got []map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatalf("response is not a guest array: %s", rec.Body.String())
	}
	if len(got) != 2 || got[1]["rsvp"] != "accepted" || got[1]["email"] != "ICS-OUTSIDER@test.local" {
		t.Fatalf("response = %v", got)
	}
	if got[0]["rsvp"] != "declined" || got[0]["custom"] != "kept" {
		t.Errorf("another guest's entry changed: %v", got[0])
	}

	stored, _ := env.app.FindRecordById("calendar_events", event.Id)
	guests := eventGuests(stored)
	if guests[1]["rsvp"] != "accepted" || guests[0]["rsvp"] != "declined" || guests[0]["custom"] != "kept" {
		t.Errorf("stored guests = %v", guests)
	}
}

func TestRSVP_MemberNotInvitedIsForbidden(t *testing.T) {
	env := setupGuestApp(t)
	event := env.seedGuestEvent(t, "default", guestEntry("ada@example.com", "pending"))
	if rec := env.rsvp(t, env.viewerToken, event.Id, "yes"); rec.Code != http.StatusForbidden {
		t.Fatalf("uninvited member rsvp = %d, want 403", rec.Code)
	}
}

func TestRSVP_OutsiderNotInvitedGetsNotFound(t *testing.T) {
	env := setupGuestApp(t)
	event := env.seedGuestEvent(t, "default", guestEntry("ada@example.com", "pending"))
	if rec := env.rsvp(t, env.outsiderToken, event.Id, "yes"); rec.Code != http.StatusNotFound {
		t.Fatalf("outsider rsvp = %d, want 404", rec.Code)
	}
}

func TestRSVP_RejectsBadAnswerAndAnonymous(t *testing.T) {
	env := setupGuestApp(t)
	event := env.seedGuestEvent(t, "default", guestEntry("ics-outsider@test.local", "pending"))
	if rec := env.rsvp(t, env.outsiderToken, event.Id, "probably"); rec.Code != http.StatusBadRequest {
		t.Errorf("bad answer = %d, want 400", rec.Code)
	}
	if rec := env.rsvp(t, "", event.Id, "yes"); rec.Code != http.StatusUnauthorized {
		t.Errorf("anonymous = %d, want 401", rec.Code)
	}
}

// Two guests answer at the same time; neither answer may be lost.
func TestRSVP_ConcurrentAnswersAreBothKept(t *testing.T) {
	env := setupGuestApp(t)
	event := env.seedGuestEvent(t, "default",
		guestEntry("ics-outsider@test.local", "pending"),
		guestEntry("ics-viewer@test.local", "pending"),
	)
	// Build the router once before the goroutines share it.
	env.status(t, env.ownerToken, "/api/collections/calendar_events/records")

	var wg sync.WaitGroup
	codes := make([]int, 2)
	for i, c := range []struct{ token, answer string }{
		{env.outsiderToken, "yes"}, {env.viewerToken, "no"},
	} {
		wg.Add(1)
		go func() {
			defer wg.Done()
			req := httptest.NewRequest(http.MethodPost, "/api/calendar/events/"+event.Id+"/rsvp",
				strings.NewReader(`{"answer":"`+c.answer+`"}`))
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("Authorization", c.token)
			rec := httptest.NewRecorder()
			env.router.ServeHTTP(rec, req)
			codes[i] = rec.Code
		}()
	}
	wg.Wait()
	if codes[0] != http.StatusOK || codes[1] != http.StatusOK {
		t.Fatalf("statuses = %v", codes)
	}
	stored, _ := env.app.FindRecordById("calendar_events", event.Id)
	guests := eventGuests(stored)
	if guests[0]["rsvp"] != "accepted" || guests[1]["rsvp"] != "declined" {
		t.Errorf("an answer was lost: %v", guests)
	}
}

// --- invitation notification -------------------------------------------------

func addUserPreferencesCollection(t *testing.T, app core.App) {
	t.Helper()
	prefs := core.NewBaseCollection("user_preferences")
	prefs.Fields.Add(
		&core.TextField{Name: "user"},
		&core.TextField{Name: "app"},
		&core.TextField{Name: "key"},
		&core.JSONField{Name: "value"},
	)
	if err := app.Save(prefs); err != nil {
		t.Fatal(err)
	}
}

func waitForNotifications(t *testing.T, app core.App, want int) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		if countNotifications(t, app, "calendar_event_invite") >= want {
			return
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatalf("calendar_event_invite notifications = %d, want %d",
		countNotifications(t, app, "calendar_event_invite"), want)
}

// Each user added to the guest list is told once; an address with no user and
// the organizer are not; a later save that adds nobody sends nothing more.
func TestGuestInvite_NotifiesAddedUsers(t *testing.T) {
	env := setupGuestApp(t)
	addNotificationsCollection(t, env.app)
	registerGuestInviteNotification(env.app)

	event := env.seedGuestEvent(t, "default",
		guestEntry("ics-outsider@test.local", "pending"),
		guestEntry("nobody@example.com", "pending"),
		guestEntry("ics-owner@test.local", "pending"),
	)
	waitForNotifications(t, env.app, 1)

	event.Set("guests", append(eventGuests(event), guestEntry("ICS-Viewer@test.local", "pending")))
	if err := env.app.Save(event); err != nil {
		t.Fatal(err)
	}
	waitForNotifications(t, env.app, 2)

	event.Set("title", "Renamed")
	if err := env.app.Save(event); err != nil {
		t.Fatal(err)
	}
	time.Sleep(200 * time.Millisecond)

	rows, err := env.app.FindRecordsByFilter("notifications", "type = 'calendar_event_invite'", "", 0, 0, nil)
	if err != nil {
		t.Fatal(err)
	}
	got := map[string]int{}
	for _, r := range rows {
		got[r.GetString("user")]++
	}
	if len(rows) != 2 || got[env.outsider.Id] != 1 || got[env.viewer.Id] != 1 {
		t.Errorf("notified = %v, want the outsider and the viewer once each", got)
	}
}

// A user who muted the type gets no row.
func TestGuestInvite_RespectsMutedType(t *testing.T) {
	env := setupGuestApp(t)
	addNotificationsCollection(t, env.app)
	addUserPreferencesCollection(t, env.app)
	prefs, _ := env.app.FindCollectionByNameOrId("user_preferences")
	pref := core.NewRecord(prefs)
	pref.Set("user", env.outsider.Id)
	pref.Set("app", "notifications")
	pref.Set("key", "preferences")
	pref.Set("value", map[string]any{"calendar_event_invite": false})
	if err := env.app.Save(pref); err != nil {
		t.Fatal(err)
	}

	event := env.seedGuestEvent(t, "default", guestEntry("ics-outsider@test.local", "pending"))
	notifyAddedGuests(env.app, event, []string{"ics-outsider@test.local"})
	if n := countNotifications(t, env.app, "calendar_event_invite"); n != 0 {
		t.Errorf("a muted user got %d invitation(s)", n)
	}
}

// --- guest reach: search, reminders ------------------------------------------

func indexForSearch(t *testing.T, app core.App, event *core.Record) {
	t.Helper()
	if _, err := app.DB().NewQuery(`
		INSERT INTO fts_calendar_events (record_id, title, description, location)
		VALUES ({:id}, {:t}, '', {:l})
	`).Bind(map[string]any{"id": event.Id, "t": event.GetString("title"), "l": event.GetString("location")}).
		Execute(); err != nil {
		t.Fatal(err)
	}
}

// An invited non-member finds the event in search, private or not; an
// uninvited non-member does not.
func TestGuestReach_SearchFindsInvitedEvent(t *testing.T) {
	env := setupGuestApp(t)
	stranger := calGuestUser(t, env.app, "ics-stranger@test.local", "member")
	event := env.seedGuestEvent(t, "private", guestEntry("ICS-Outsider@test.local", "pending"))
	indexForSearch(t, env.app, event)

	query := search.Query{Include: []string{"GUEST"}, Limit: 25}
	result, err := searchEvents(env.app, env.outsider.Id, query)
	if err != nil {
		t.Fatal(err)
	}
	if len(result.Rows) != 1 || result.Rows[0].ID != event.Id || result.Total != 1 {
		t.Errorf("guest search = %+v, want the invited event", result)
	}
	result, err = searchEvents(env.app, stranger.Id, query)
	if err != nil {
		t.Fatal(err)
	}
	if len(result.Rows) != 0 {
		t.Errorf("an uninvited non-member found the event: %+v", result.Rows)
	}
}

// A guest who is a user gets the server reminder; an address with no user does
// not make a recipient; a member who cannot see a private event's details
// still gets none.
func TestGuestReach_RemindersIncludeInvitedUsers(t *testing.T) {
	env := setupGuestApp(t)
	event := env.seedGuestEvent(t, "private",
		guestEntry("ICS-Outsider@test.local", "pending"),
		guestEntry("nobody@example.com", "pending"),
		guestEntry("ics-editor@test.local", "pending"),
	)
	got := map[string]int{}
	for _, id := range reminderRecipients(env.app, event) {
		got[id]++
	}
	want := map[string]int{env.owner.Id: 1, env.editor.Id: 1, env.outsider.Id: 1}
	if len(got) != len(want) || got[env.owner.Id] != 1 || got[env.editor.Id] != 1 || got[env.outsider.Id] != 1 {
		t.Errorf("recipients = %v, want owner, editor and the invited outsider once each", got)
	}
}

// An invited non-member sees the event over CalDAV, in the read-only
// Invitations calendar.
func TestGuestReach_CalDAVInvitationsCalendar(t *testing.T) {
	env := setupGuestApp(t)
	event := env.seedGuestEvent(t, "private", guestEntry("ICS-Outsider@test.local", "pending"))
	handler, _ := caldav.HandlerFor(env.app, []caldav.Source{calDAVSource}, caldav.HostBindings{})

	serve := func(method, path string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, path, nil)
		req.Header.Set("Depth", "1")
		req.SetBasicAuth(env.outsider.GetString("username"), "Password123!")
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		return rec
	}

	home := serve("PROPFIND", calDAVSource.Prefix+"/u/cal/")
	if !strings.Contains(home.Body.String(), calDAVSource.Prefix+"/u/cal/invitations/") ||
		!strings.Contains(home.Body.String(), "Invitations") {
		t.Fatalf("calendar home = %d %s", home.Code, home.Body.String())
	}

	path := calDAVSource.Prefix + "/u/cal/invitations/" + event.GetString("ical_uid") + ".ics"
	rec := serve(http.MethodGet, path)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "GUEST-EVENT-TITLE") {
		t.Errorf("GET %s = %d %s", path, rec.Code, rec.Body.String())
	}
	if rec := serve(http.MethodDelete, path); rec.Code != http.StatusForbidden {
		t.Errorf("DELETE on Invitations = %d, want 403", rec.Code)
	}
}

// A guest's personal rules fire on an event they are invited to, private or
// not; an address with no user adds nobody, and nobody is listed twice.
func TestGuestReach_RuleOwnersIncludeInvitedUsers(t *testing.T) {
	env := setupGuestApp(t)
	event := env.seedGuestEvent(t, "private",
		guestEntry("ICS-Outsider@test.local", "pending"),
		guestEntry("nobody@example.com", "pending"),
		guestEntry("ics-owner@test.local", "pending"),
	)
	got := map[string]int{}
	for _, id := range eventOwnerResolver(env.app, event) {
		got[id]++
	}
	if got[env.outsider.Id] != 1 || got[env.owner.Id] != 1 || got[env.editor.Id] != 1 || got[env.viewer.Id] != 0 || len(got) != 3 {
		t.Errorf("rule owners = %v, want owner, editor and the invited outsider once each", got)
	}
}

// An event a subscription imported belongs to the feed: the next sync would
// overwrite the answer, and the organizer never sees it. Refuse it.
func TestRSVP_SubscriptionEventIsRefused(t *testing.T) {
	env := setupGuestApp(t)
	event := env.seedGuestEvent(t, "default", guestEntry("ics-outsider@test.local", "pending"))
	event.Set("from_subscription", true)
	if err := env.app.Save(event); err != nil {
		t.Fatal(err)
	}
	rec := env.rsvp(t, env.outsiderToken, event.Id, "yes")
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("rsvp on a subscribed event = %d %s, want 400", rec.Code, rec.Body.String())
	}
	stored, _ := env.app.FindRecordById("calendar_events", event.Id)
	if eventGuests(stored)[0]["rsvp"] != "pending" {
		t.Error("the refused answer was stored")
	}
}
