package calendar

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/apis"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/subscriptions"
)

// privacy_filters_test.go pins that a client filter or sort cannot read a
// private event's hidden details (privacy_filters.go). The fixture is
// setupGuestApp: shipped migrations; owner, editor, viewer and outsider; the
// private-event masking (enrich hook and filter masks) and the guest mirror
// bound.

type filterEnv struct {
	*guestEnv
	secretA *core.Record // private, title "AAA-SECRET-TITLE"
	secretZ *core.Record // private, title "ZZZ-SECRET-TITLE", outsider invited
	public  *core.Record // default visibility, title "MMM-PUBLIC-TITLE"
}

func setupFilterApp(t *testing.T) *filterEnv {
	t.Helper()
	// setupGuestApp binds registerPrivateEventMasking, which declares the
	// filter masks too.
	env := &filterEnv{guestEnv: setupGuestApp(t)}
	env.secretA = env.seedTitled(t, "private", "AAA-SECRET-TITLE")
	env.secretZ = env.seedTitled(t, "private", "ZZZ-SECRET-TITLE", guestEntry("ics-outsider@test.local", "pending"))
	env.public = env.seedTitled(t, "default", "MMM-PUBLIC-TITLE")
	return env
}

func (env *filterEnv) seedTitled(t *testing.T, visibility, title string, guests ...map[string]any) *core.Record {
	t.Helper()
	r := env.seedGuestEvent(t, visibility, guests...)
	r.Set("title", title)
	r.Set("description", title+"-DESC")
	r.Set("location", title+"-ROOM")
	if err := env.app.Save(r); err != nil {
		t.Fatal(err)
	}
	return r
}

// listIDs lists a collection with the query and returns the item ids, in
// order.
func (env *filterEnv) listIDs(t *testing.T, token, collection string, query url.Values) []string {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, "/api/collections/"+collection+"/records?"+query.Encode(), nil)
	req.Header.Set("Authorization", token)
	rec := env.do(t, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET %s?%s = %d: %s", collection, query.Encode(), rec.Code, rec.Body.String())
	}
	var body struct {
		Items []struct {
			ID string `json:"id"`
		} `json:"items"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	ids := make([]string, 0, len(body.Items))
	for _, item := range body.Items {
		ids = append(ids, item.ID)
	}
	return ids
}

func TestPrivateEventFilter_ViewerCannotProbeHiddenDetails(t *testing.T) {
	env := setupFilterApp(t)
	for _, filter := range []string{
		`title ~ "SECRET"`,
		`title:lower ~ "secret"`,
		`title = "AAA-SECRET-TITLE"`,
		`description ~ "SECRET"`,
		`location ~ "SECRET"`,
		`guests ~ "ics-outsider"`,
		`reminder = 0 && title ~ "SECRET"`,
	} {
		ids := env.listIDs(t, env.viewerToken, "calendar_events", url.Values{"filter": {filter}})
		if len(ids) != 0 {
			t.Errorf("viewer, filter %s: matched %v; want no match on hidden text", filter, ids)
		}
	}

	// The viewer's filter reads what the viewer is shown.
	ids := env.listIDs(t, env.viewerToken, "calendar_events", url.Values{"filter": {`title = "` + privateEventTitle + `"`}})
	if len(ids) != 2 {
		t.Errorf("viewer, filter title = %q: got %v; want both private events", privateEventTitle, ids)
	}
	ids = env.listIDs(t, env.viewerToken, "calendar_events", url.Values{"filter": {`title ~ "PUBLIC"`}})
	if len(ids) != 1 || ids[0] != env.public.Id {
		t.Errorf("viewer, filter on a public event: got %v; want %s", ids, env.public.Id)
	}
}

func TestPrivateEventFilter_ReadersWhoSeeDetailsStillMatch(t *testing.T) {
	env := setupFilterApp(t)
	for name, token := range map[string]string{"owner": env.ownerToken, "editor": env.editorToken} {
		ids := env.listIDs(t, token, "calendar_events", url.Values{"filter": {`title ~ "SECRET"`}})
		if len(ids) != 2 {
			t.Errorf("%s: filter title ~ SECRET got %v; want both private events", name, ids)
		}
		ids = env.listIDs(t, token, "calendar_events", url.Values{"filter": {`location ~ "ZZZ-SECRET"`}})
		if len(ids) != 1 || ids[0] != env.secretZ.Id {
			t.Errorf("%s: filter on location got %v; want %s", name, ids, env.secretZ.Id)
		}
	}

	// The invited guest sees ZZZ's details, so their filter matches it.
	ids := env.listIDs(t, env.outsiderToken, "calendar_events", url.Values{"filter": {`title ~ "ZZZ-SECRET"`}})
	if len(ids) != 1 || ids[0] != env.secretZ.Id {
		t.Errorf("guest: filter on the invited event got %v; want %s", ids, env.secretZ.Id)
	}
}

func TestPrivateEventFilter_SortDoesNotOrderByHiddenText(t *testing.T) {
	env := setupFilterApp(t)

	// Real titles sort AAA, MMM, ZZZ. The viewer reads both private titles as
	// "Busy", which sorts before "MMM-PUBLIC-TITLE".
	ids := env.listIDs(t, env.viewerToken, "calendar_events", url.Values{"sort": {"-title"}})
	if len(ids) != 3 || ids[0] != env.public.Id {
		t.Errorf("viewer, sort -title: got %v; want %s first", ids, env.public.Id)
	}

	ids = env.listIDs(t, env.ownerToken, "calendar_events", url.Values{"sort": {"-title"}})
	want := []string{env.secretZ.Id, env.public.Id, env.secretA.Id}
	if len(ids) != 3 || ids[0] != want[0] || ids[1] != want[1] || ids[2] != want[2] {
		t.Errorf("owner, sort -title: got %v; want %v", ids, want)
	}
}

func TestPrivateEventFilter_BackRelationFromCalendar(t *testing.T) {
	env := setupFilterApp(t)
	filter := url.Values{"filter": {`calendar_events_via_calendar.title ?~ "SECRET"`}}

	if ids := env.listIDs(t, env.viewerToken, "calendar_calendars", filter); len(ids) != 0 {
		t.Errorf("viewer: the calendar matched hidden event text: %v", ids)
	}
	if ids := env.listIDs(t, env.ownerToken, "calendar_calendars", filter); len(ids) != 1 || ids[0] != env.calendar.Id {
		t.Errorf("owner: got %v; want %s", ids, env.calendar.Id)
	}
}

func TestPrivateEventFilter_RealtimeSubscriptionFilter(t *testing.T) {
	env := setupFilterApp(t)
	// Building the router binds the realtime record hooks.
	env.listIDs(t, env.viewerToken, "calendar_events", url.Values{})

	options, _ := json.Marshal(map[string]any{"query": map[string]string{"filter": `title ~ "SECRET"`}})
	topic := "calendar_events?options=" + url.QueryEscape(string(options))

	subscribe := func(auth *core.Record) *subscriptions.DefaultClient {
		client := subscriptions.NewDefaultClient()
		client.Set(apis.RealtimeClientAuthKey, auth)
		client.Subscribe(topic)
		env.app.SubscriptionsBroker().Register(client)
		t.Cleanup(func() { env.app.SubscriptionsBroker().Unregister(client.Id()) })
		return client
	}
	viewer := subscribe(env.viewer)
	editor := subscribe(env.editor)

	env.secretA.Set("location", "AAA-SECRET-TITLE-ROOM-2")
	if err := env.app.Save(env.secretA); err != nil {
		t.Fatal(err)
	}

	select {
	case <-editor.Channel():
	case <-time.After(5 * time.Second):
		t.Fatal("the editor's filtered subscription got no message")
	}
	select {
	case msg := <-viewer.Channel():
		t.Errorf("the viewer's filter matched hidden text: %s", msg.Data)
	case <-time.After(500 * time.Millisecond):
	}
}
