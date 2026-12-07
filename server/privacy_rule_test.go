package calendar

import (
	"net/http"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// eventDetailsRule and userSeesEventDetails are two forms of one decision.
// This evaluates both for every kind of reader and fails on any difference.
func TestEventDetailsRule_AgreesWithGo(t *testing.T) {
	env := setupGuestApp(t)
	stranger := calGuestUser(t, env.app, "ics-stranger@test.local", "member")

	events := map[string]*core.Record{
		"private": env.seedGuestEvent(t, "private", guestEntry("ICS-Outsider@test.local", "pending")),
		"default": env.seedGuestEvent(t, "default", guestEntry("ics-outsider@test.local", "pending")),
	}
	readers := map[string]*core.Record{
		"owner": env.owner, "editor": env.editor, "viewer": env.viewer,
		"guest": env.outsider, "stranger": stranger,
	}
	want := map[string]map[string]bool{
		"private": {"owner": true, "editor": true, "viewer": false, "guest": true, "stranger": false},
		"default": {"owner": true, "editor": true, "viewer": true, "guest": true, "stranger": true},
	}

	rule := eventDetailsRule
	for eventName, event := range events {
		for readerName, reader := range readers {
			info := &core.RequestInfo{Auth: reader, Method: http.MethodGet, Context: core.RequestInfoContextDefault}
			bySQL, err := env.app.CanAccessRecord(event, info, &rule)
			if err != nil {
				t.Fatalf("rule evaluation: %v", err)
			}
			byGo := userSeesEventDetails(env.app, reader.Id, reader.Email(), event)
			if bySQL != byGo || byGo != want[eventName][readerName] {
				t.Errorf("%s event, %s: rule=%v go=%v want=%v",
					eventName, readerName, bySQL, byGo, want[eventName][readerName])
			}
		}
	}
}
