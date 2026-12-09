package calendar

import (
	"net/url"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
	"tinycld.org/core/approutes"
)

// The app links calendar's notifications open. App screens live under
// approutes.Prefix (/a); a bare /calendar is the CalDAV alias, not a screen.

// eventURL opens one event: the calendar's day view on the date at, with the
// event's detail open (the `event` query param; the web app opens its
// popover, where a guest can answer). at is the start of the event, or of the
// occurrence a reminder is for. The date is taken in UTC, the server's only
// zone; the detail opens by id whatever day the viewer's zone puts it on.
func eventURL(eventID string, at time.Time) string {
	q := url.Values{}
	q.Set("view", "day")
	q.Set("date", at.UTC().Format("2006-01-02"))
	q.Set("event", eventID)
	return approutes.Href("calendar") + "?" + q.Encode()
}

// eventStartURL is eventURL at the event's stored start; an unparseable start
// opens the event on today.
func eventStartURL(eventID, start string) string {
	at, err := types.ParseDateTime(start)
	if err != nil || at.IsZero() {
		return eventURL(eventID, time.Now())
	}
	return eventURL(eventID, at.Time())
}

// calendarURL opens the calendar screen.
func calendarURL() string {
	return approutes.Href("calendar")
}

// calendarSettingsURL opens one calendar's settings & sharing screen. That
// screen does not show a subscription's URL or last error; the calendar's
// sidebar menu and the calendar list do (CalendarMenu.tsx, CalendarList.tsx).
func calendarSettingsURL(calendarID string) string {
	return approutes.Href("calendar/settings/" + url.PathEscape(calendarID))
}
