package calendar

import (
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// The links calendar's notifications open must be app routes (under /a), and
// an invitation or reminder must open the event itself, on its day, with its
// detail open: /a/calendar?view=day&date=YYYY-MM-DD&event=<id>.

func TestEventURL_OpensTheEventOnItsDay(t *testing.T) {
	got := eventURL("evt123", time.Date(2026, 4, 1, 9, 0, 0, 0, time.UTC))
	if want := "/a/calendar?date=2026-04-01&event=evt123&view=day"; got != want {
		t.Errorf("eventURL = %q, want %q", got, want)
	}
}

func notificationURL(t *testing.T, app core.App, notifType, userID string) string {
	t.Helper()
	rows, err := app.FindRecordsByFilter("notifications", "type = {:t} && user = {:u}", "", 0, 0,
		map[string]any{"t": notifType, "u": userID})
	if err != nil || len(rows) != 1 {
		t.Fatalf("%s notifications for %s = %d (%v), want 1", notifType, userID, len(rows), err)
	}
	return rows[0].GetString("url")
}

func TestNotificationURLs_AreAppRoutes(t *testing.T) {
	env := setupGuestApp(t)
	addNotificationsCollection(t, env.app)
	event := env.seedGuestEvent(t, "default", guestEntry("ics-outsider@test.local", "pending"))
	event.Set("reminder", 15)
	if err := env.app.Save(event); err != nil {
		t.Fatal(err)
	}

	notifyAddedGuests(env.app, event, []string{"ics-outsider@test.local"})
	if got, want := notificationURL(t, env.app, "calendar_event_invite", env.outsider.Id),
		"/a/calendar?date=2026-04-01&event="+event.Id+"&view=day"; got != want {
		t.Errorf("invitation url = %q, want %q", got, want)
	}

	// A reminder opens the occurrence it is for.
	occurrence := time.Date(2026, 4, 8, 9, 0, 0, 0, time.UTC)
	notifyReminderMembers(env.app, event, 15, occurrence)
	if got, want := notificationURL(t, env.app, "calendar_reminder", env.owner.Id),
		"/a/calendar?date=2026-04-08&event="+event.Id+"&view=day"; got != want {
		t.Errorf("reminder url = %q, want %q", got, want)
	}

	member, err := env.app.FindFirstRecordByFilter("calendar_members",
		"calendar = {:c} && user = {:u}", map[string]any{"c": env.calendar.Id, "u": env.viewer.Id})
	if err != nil {
		t.Fatal(err)
	}
	notifyCalendarInvite(env.app, member)
	if got, want := notificationURL(t, env.app, "calendar_invite", env.viewer.Id), "/a/calendar"; got != want {
		t.Errorf("calendar invite url = %q, want %q", got, want)
	}

	notifySubscriptionError(env.app, env.calendar, "HTTP 500")
	if got, want := notificationURL(t, env.app, "calendar_subscription_error", env.owner.Id),
		"/a/calendar/settings/"+env.calendar.Id; got != want {
		t.Errorf("subscription error url = %q, want %q", got, want)
	}
}
