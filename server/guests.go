package calendar

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"sync"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"tinycld.org/core/background"
	"tinycld.org/core/notify"
	"tinycld.org/core/readonly"
)

// Event guests.
//
// A guest is an entry on an event's `guests` JSON list, keyed by address. A
// guest who is a user of this server may read the event (migration
// 1830000012), answer it through POST /api/calendar/events/{id}/rsvp
// (rsvp.go), and is told when they are added.
//
// The rules cannot match one entry of a JSON array exactly, so the addresses
// are mirrored into calendar_event_guests, one row per (event, address). This
// file keeps that table in step with `guests`, inside the transaction that
// writes the event, so a reader never sees one without the other.

const guestsCollection = "calendar_event_guests"

// guestKey is the form an address is matched in: trimmed, ASCII lower case.
//
// ASCII only, on purpose: the event rules lower the caller's address with
// SQLite's LOWER, which changes only A-Z. A Unicode lowering here would store
// a key the rule can never produce.
func guestKey(email string) string {
	b := []byte(strings.TrimSpace(email))
	for i, c := range b {
		if c >= 'A' && c <= 'Z' {
			b[i] = c + ('a' - 'A')
		}
	}
	return string(b)
}

// eventGuests decodes an event's guest list. Entries keep every key they
// carry, so a write that changes one entry does not drop what a CalDAV client
// or another writer stored beside it.
func eventGuests(event *core.Record) []map[string]any {
	raw, err := json.Marshal(event.Get("guests"))
	if err != nil {
		return nil
	}
	var guests []map[string]any
	if err := json.Unmarshal(raw, &guests); err != nil {
		return nil
	}
	return guests
}

func guestEmail(guest map[string]any) string {
	s, _ := guest["email"].(string)
	return s
}

// guestKeys returns the distinct, non-empty matching keys of an event's
// guests.
func guestKeys(event *core.Record) map[string]bool {
	out := map[string]bool{}
	for _, g := range eventGuests(event) {
		if key := guestKey(guestEmail(g)); key != "" {
			out[key] = true
		}
	}
	return out
}

// isEventGuest reports whether email is on the event's guest list.
func isEventGuest(event *core.Record, email string) bool {
	key := guestKey(email)
	return key != "" && guestKeys(event)[key]
}

// addedGuests carries, from the write to its after-commit hook, the guest keys
// a write added. Keyed by the record being saved; the after-success and
// after-error hooks remove the entry.
//
// The added keys come from the mirror rows in the database, not from
// Record.Original: a record that Go code saves more than once keeps the
// original it was loaded with, so a diff against it repeats old invitations.
var addedGuests sync.Map // *core.Record -> []string

// registerGuestSync keeps calendar_event_guests in step with each event's
// guest list. Takes core.App so a tests.TestApp can bind it directly.
func registerGuestSync(app core.App) {
	syncGuests := func(e *core.RecordEvent) error {
		original := e.App
		defer func() { e.App = original }()
		return original.RunInTransaction(func(tx core.App) error {
			e.App = tx
			if err := e.Next(); err != nil {
				return err
			}
			added, err := syncEventGuests(tx, e.Record)
			if err != nil {
				return err
			}
			if len(added) > 0 {
				addedGuests.Store(e.Record, added)
			}
			return nil
		})
	}
	forget := func(e *core.RecordErrorEvent) error {
		addedGuests.Delete(e.Record)
		return e.Next()
	}
	app.OnRecordCreateExecute("calendar_events").BindFunc(syncGuests)
	app.OnRecordUpdateExecute("calendar_events").BindFunc(syncGuests)
	app.OnRecordAfterCreateError("calendar_events").BindFunc(forget)
	app.OnRecordAfterUpdateError("calendar_events").BindFunc(forget)
}

// syncEventGuests makes the event's calendar_event_guests rows match its
// guest list, and returns the keys it added. Run on the transaction that
// wrote the event.
func syncEventGuests(tx core.App, event *core.Record) ([]string, error) {
	want := guestKeys(event)

	rows, err := tx.FindRecordsByFilter(guestsCollection, "event = {:event}", "", 0, 0,
		map[string]any{"event": event.Id})
	if err != nil {
		return nil, fmt.Errorf("calendar: read guests of %s: %w", event.Id, err)
	}
	for _, row := range rows {
		key := row.GetString("email")
		if want[key] {
			delete(want, key)
			continue
		}
		if err := tx.Delete(row); err != nil {
			return nil, fmt.Errorf("calendar: remove guest of %s: %w", event.Id, err)
		}
	}
	if len(want) == 0 {
		return nil, nil
	}

	collection, err := tx.FindCollectionByNameOrId(guestsCollection)
	if err != nil {
		return nil, fmt.Errorf("calendar: find %s: %w", guestsCollection, err)
	}
	added := make([]string, 0, len(want))
	for key := range want {
		row := core.NewRecord(collection)
		row.Set("event", event.Id)
		row.Set("email", key)
		if err := tx.Save(row); err != nil {
			return nil, fmt.Errorf("calendar: add guest of %s: %w", event.Id, err)
		}
		added = append(added, key)
	}
	return added, nil
}

// eventAudience lists the users an event belongs to, for the server paths that
// act for a user without a request (reminders, personal rules): the members
// of its calendar who may read its details, then the invited guests who are
// users here (a guest always sees the details). Each user once.
func eventAudience(app core.App, event *core.Record) []string {
	out := usersWhoSeeEventDetails(app, event, calendarMemberIDs(app, event.GetString("calendar")))
	seen := map[string]bool{}
	for _, id := range out {
		seen[id] = true
	}
	for _, id := range guestUserIDs(app, event) {
		if !seen[id] {
			seen[id] = true
			out = append(out, id)
		}
	}
	return out
}

// guestUserIDs returns the users whose address is on the event's guest list.
// An address with no user is someone outside this server.
func guestUserIDs(app core.App, event *core.Record) []string {
	var out []string
	for key := range guestKeys(event) {
		if user := userByGuestKey(app, key); user != nil {
			out = append(out, user.Id)
		}
	}
	return out
}

// userByGuestKey finds the user whose address matches a guest key, or nil.
// LOWER is ASCII-only in SQLite, the same lowering guestKey applies.
func userByGuestKey(app core.App, key string) *core.Record {
	users, err := app.FindRecordsByFilter("users", "email:lower = {:email}", "", 1, 0,
		map[string]any{"email": key})
	if err != nil || len(users) == 0 {
		return nil
	}
	return users[0]
}

const guestInviteNotifyDroppedMsg = "calendar guest invitation dropped: the server stayed read-only past the wait"

// registerGuestInviteNotification tells each user who was just added to an
// event's guest list. It needs registerGuestSync, which records who was added.
//
// Like the calendar invite, it runs as a background job so a slow push cannot
// delay the event write. It goes through notify.NotifyUser, which skips a type
// the user turned off; the switch for calendar_event_invite comes from the
// manifest's notificationTypes. Takes core.App so a tests.TestApp can bind it
// directly.
func registerGuestInviteNotification(app core.App) {
	jobs := background.For(app, "calendar")
	notifyAdded := func(e *core.RecordEvent) error {
		value, ok := addedGuests.LoadAndDelete(e.Record)
		if !ok {
			return e.Next()
		}
		// A subscribed feed imports other people's invitations; its attendees
		// were not invited by anyone here.
		if e.Record.GetBool("from_subscription") {
			return e.Next()
		}
		added := value.([]string)
		event := e.Record.Fresh()
		jobs.Run("calendar guest invitation", func(ctx context.Context) {
			waitCtx, cancel := context.WithTimeout(ctx, readonly.TailWait)
			defer cancel()
			err := readonly.WhenWritable(waitCtx, app, func() error {
				notifyAddedGuests(app, event, added)
				return nil
			})
			if err != nil {
				log.Warn(guestInviteNotifyDroppedMsg, "eventID", event.Id, "err", err)
			}
		})
		return e.Next()
	}
	app.OnRecordAfterCreateSuccess("calendar_events").BindFunc(notifyAdded)
	app.OnRecordAfterUpdateSuccess("calendar_events").BindFunc(notifyAdded)
}

// notifyAddedGuests notifies the users whose address is among keys. An
// address with no user is someone outside this server; there is nobody to
// tell in the app. The organizer is not told about their own event.
func notifyAddedGuests(app core.App, event *core.Record, keys []string) {
	for _, key := range keys {
		user := userByGuestKey(app, key)
		if user == nil {
			continue
		}
		if user.Id == event.GetString("created_by") {
			continue
		}
		notify.NotifyUser(app, notify.NotifyParams{
			UserID:  user.Id,
			Type:    "calendar_event_invite",
			Package: "calendar",
			Title:   fmt.Sprintf("Invitation: %s", event.GetString("title")),
			Body:    "You were added as a guest. Open the event to answer.",
			URL:     eventStartURL(event.Id, event.GetString("start")),
		})
	}
}
