package calendar

import (
	"os"
	"path/filepath"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"tinycld.org/core/rlstest"
)

// Migration 1830000013 takes the extra day off all-day events a subscription
// imported before the codec converted DTEND. The fixture has already applied
// it (to no rows), so the test seeds rows and runs a copy under a new name.
func TestAllDaySubscriptionEndMigration(t *testing.T) {
	app := calMigrated.NewApp(t)
	cal := calAuthzCalendar(t, app, "Feed")
	owner := calGuestUser(t, app, "feed-owner@test.local", "member")

	col, err := app.FindCollectionByNameOrId("calendar_events")
	if err != nil {
		t.Fatal(err)
	}
	seed := func(uid, start, end string, allDay, fromFeed bool) *core.Record {
		r := core.NewRecord(col)
		r.Set("calendar", cal.Id)
		r.Set("created_by", owner.Id)
		r.Set("title", uid)
		r.Set("ical_uid", uid)
		r.Set("start", start)
		r.Set("end", end)
		r.Set("all_day", allDay)
		r.Set("from_subscription", fromFeed)
		r.Set("busy_status", "busy")
		r.Set("visibility", "default")
		if err := app.Save(r); err != nil {
			t.Fatal(err)
		}
		return r
	}
	feedOneDay := seed("feed-1", "2026-07-26 00:00:00.000Z", "2026-07-27 00:00:00.000Z", true, true)
	feedSameDay := seed("feed-2", "2026-07-26 00:00:00.000Z", "2026-07-26 00:00:00.000Z", true, true)
	feedTimed := seed("feed-3", "2026-07-26 09:00:00.000Z", "2026-07-26 10:00:00.000Z", false, true)
	webAllDay := seed("web-1", "2026-07-26 00:00:00.000Z", "2026-07-27 00:00:00.000Z", true, false)

	dir := t.TempDir()
	src, err := os.ReadFile("../pb-migrations/1830000013_all_day_subscription_end_inclusive.js")
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "1830000013_rerun.js"), src, 0o644); err != nil {
		t.Fatal(err)
	}
	rlstest.Apply(t, app, dir)

	for _, c := range []struct {
		record  *core.Record
		wantEnd string
	}{
		{feedOneDay, "2026-07-26 00:00:00.000Z"},
		{feedSameDay, "2026-07-26 00:00:00.000Z"},
		{feedTimed, "2026-07-26 10:00:00.000Z"},
		{webAllDay, "2026-07-27 00:00:00.000Z"},
	} {
		got, err := app.FindRecordById("calendar_events", c.record.Id)
		if err != nil {
			t.Fatal(err)
		}
		if end := got.GetString("end"); end != c.wantEnd {
			t.Errorf("%s end = %q, want %q", got.GetString("title"), end, c.wantEnd)
		}
	}
}
