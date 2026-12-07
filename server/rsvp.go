package calendar

import (
	"net/http"
	"strings"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"tinycld.org/core/pkgaccess"
)

// POST /api/calendar/events/{id}/rsvp answers an invitation.
//
// It exists because a guest usually cannot update the event: the update rule
// admits only the calendar's owners and editors, and a guest may not be a
// member at all. It also must change one entry only. A client that read the
// guest list, changed its entry and wrote the list back would erase an answer
// another guest gave in between; here the read and the write happen in one
// transaction on the server, which PocketBase runs one at a time.
//
// Body: {"answer": "yes" | "no" | "maybe"}. Response: 200 with the event's
// updated guest list, a JSON array of the stored entries.

// rsvpAnswers maps the answers a caller sends to the values stored in a guest
// entry's `rsvp` (the same words the CLI and the web app use).
var rsvpAnswers = map[string]string{
	"yes":   "accepted",
	"no":    "declined",
	"maybe": "tentative",
}

func bindRSVPEndpoint(app core.App, e *core.ServeEvent) {
	e.Router.POST("/api/calendar/events/{id}/rsvp", func(re *core.RequestEvent) error {
		return handleRSVP(app, re)
	}).BindFunc(requireEnabledCalendarAuth)
}

func registerRSVPEndpoint(app core.App) {
	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		bindRSVPEndpoint(app, e)
		return e.Next()
	})
}

func handleRSVP(app core.App, re *core.RequestEvent) error {
	var body struct {
		Answer string `json:"answer"`
	}
	if err := re.BindBody(&body); err != nil {
		return re.BadRequestError("Invalid request body.", err)
	}
	stored, ok := rsvpAnswers[strings.ToLower(strings.TrimSpace(body.Answer))]
	if !ok {
		return re.BadRequestError(`answer must be "yes", "no" or "maybe".`, nil)
	}
	// A raw route is not covered by core's write guard on the records API.
	if err := pkgaccess.WriteError(app, re.Auth, "calendar"); err != nil {
		return err
	}

	eventID := re.Request.PathValue("id")
	email := re.Auth.Email()

	var guests []map[string]any
	err := app.RunInTransaction(func(tx core.App) error {
		event, err := tx.FindRecordById(calDAVSource.EventCollection, eventID)
		if err != nil {
			return re.NotFoundError("Event not found.", nil)
		}
		if !isEventGuest(event, email) {
			// Someone who cannot read the event gets the same answer as for a
			// missing one; someone who can is told why.
			if !canViewEvent(tx, re, event) {
				return re.NotFoundError("Event not found.", nil)
			}
			return re.ForbiddenError("You are not on this event's guest list.", nil)
		}
		// A subscribed feed owns its events: the next sync would overwrite
		// the answer, and the organizer, who is outside this server, would
		// never see it.
		if event.GetBool("from_subscription") {
			return re.BadRequestError("This event comes from a subscribed calendar. Answer the invitation where it was sent to you.", nil)
		}

		guests = eventGuests(event)
		key := guestKey(email)
		for _, g := range guests {
			if guestKey(guestEmail(g)) == key {
				g["rsvp"] = stored
			}
		}
		event.Set("guests", guests)
		return tx.Save(event)
	})
	if err != nil {
		return err
	}
	return re.JSON(http.StatusOK, guests)
}

// canViewEvent evaluates the event's view rule for the caller. An
// unevaluable rule denies.
func canViewEvent(app core.App, re *core.RequestEvent, event *core.Record) bool {
	info := &core.RequestInfo{
		Auth:    re.Auth,
		Method:  http.MethodGet,
		Context: core.RequestInfoContextDefault,
	}
	ok, err := app.CanAccessRecord(event, info, event.Collection().ViewRule)
	return err == nil && ok
}
