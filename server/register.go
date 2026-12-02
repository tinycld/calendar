package calendar

import (
	"context"
	"fmt"
	"net/http"
	"regexp"
	"strings"

	"ganigeorgiev.com/pocketbase/pocketbase"
	"ganigeorgiev.com/pocketbase/pocketbase/apis"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/emersion/go-webdav"
	"github.com/getsentry/sentry-go"
	"tinycld.org/core/audit"
	"tinycld.org/core/background"
	"tinycld.org/core/caldav"
	"tinycld.org/core/coreserver"
	"tinycld.org/core/logging"
	"tinycld.org/core/notify"
	"tinycld.org/core/oauth"
	"tinycld.org/core/offboard"
	"tinycld.org/core/readonly"
)

var log = logging.ForPackage("calendar")

// calDAVSource maps the calendar collections onto core's CalDAV server.
//
// This literal mirrors the manifest's `caldav` block, which is what a hosting
// tenant serves: the router materializes the manifest block into the tenant's
// runtime config and core mounts CalDAV from it, so the mount below is
// host-only (see Register vs RegisterTenant). Keep the two in sync.
//
// There are no permission callbacks here on purpose. Authorization comes from
// the calendar_calendars / calendar_events access rules the migrations ship,
// which core evaluates with app.CanAccessRecord — one definition, shared by the
// REST API, the web UI, and this protocol path.
var calDAVSource = caldav.Source{
	Slug: "calendar",
	// /calendar, not /caldav: this is the path someone types when adding the
	// account by hand, and clients that auto-discover reach it through
	// /.well-known/caldav either way. It shadows the SPA catch-all here — a
	// literal route wins — which is safe because the app's own route is
	// /a/calendar.
	Prefix:             "/calendar",
	CalendarCollection: "calendar_calendars",
	EventCollection:    "calendar_events",
	Calendar: caldav.CalendarMap{
		Name:        "name",
		Description: "description",
		Color:       "color",
	},
	// A calendar's colour is per-member: each person picks their own for a
	// shared calendar, and the calendar's own colour is only the fallback for
	// someone who has not. Core maps fields on the calendar row and cannot
	// name calendar_members, so the write lands here.
	UpdateCalendar: updateCalendarProps,
	Event: caldav.EventMap{
		Calendar:    "calendar",
		UID:         "ical_uid",
		Owner:       "created_by",
		Title:       "title",
		Description: "description",
		Location:    "location",
		Start:       "start",
		End:         "end",
		AllDay:      "all_day",
		Recurrence:  "recurrence",
		Guests:      "guests",
		Reminder:    "reminder",
		BusyStatus:  "busy_status",
		Visibility:  "visibility",
		Updated:     "updated",
		Created:     "created",
		// busy_status and visibility are required selects with no schema
		// default, and a minimal VEVENT carries neither TRANSP nor CLASS — so
		// without these a client PUT is rejected with "cannot be blank".
		Defaults: map[string]any{
			"busy_status": "busy",
			"visibility":  "default",
		},
	},
	// go-webdav turns a backend error into an http.Error and returns nil, so
	// the error never reaches the router's Sentry middleware — which sees only
	// the response status. This is the one seam where the real error and its
	// stack survive. Not-found (which every unauthorized probe resolves to) is
	// filtered by core before it gets here.
	OnError: func(ctx context.Context, op string, err error) {
		hub := logging.HubFromContext(ctx)
		hub.WithScope(func(scope *sentry.Scope) {
			scope.SetTag("caldav.op", op)
			hub.CaptureException(err)
		})
	},
}

// Register composes the calendar server — the package's single entry point,
// called by the generator's package_extensions.go in BOTH the single-org app
// and a hosting tenant. The CalDAV mount runs in both: a per-org tenant
// build links exactly the org's features, so the artifact is the gate.
// Registered outside OnServe because caldav.Register binds its own OnServe
// handler, and the caldavHook TS binding must exist before jsvm runs the hook
// files (jsvm executes them synchronously, so a later registration dies at
// boot with "caldavHook is not defined").
func Register(app *pocketbase.PocketBase) {
	registerShared(app)
	// A rejected prefix leaves CalDAV unmounted rather than shadowing the REST
	// API or panicking the ServeMux; the rest of the package still works, so
	// log it instead of taking the process down.
	if _, err := caldav.Register(app, []caldav.Source{calDAVSource}, coreserver.CalDAVHostBindings(app)); err != nil {
		app.Logger().Error("calendar: CalDAV registration failed", "error", err)
	}
}

// registerShared is the single source of truth for what BOTH compositions run:
// record hooks, request-scoped authorization, endpoints, audit/quota/notify
// registrations, and the per-org background schedulers.
func registerShared(app *pocketbase.PocketBase) {
	// Work the hooks and the schedulers move off the request goroutine; the
	// app's terminate waits for it.
	jobs := background.For(app, "calendar")

	// What an OAuth token may reach in this package. Core knows nothing about
	// it until this runs; see oauth.Package for the shape.
	oauth.RegisterPackage(oauthPackage())

	// Reassignable authorship FKs surfaced to core's account-offboarding
	// transaction. Without this, deleting a user who created calendar_events
	// fails: the required FK blocks the users delete.
	offboard.RegisterReassignable(offboard.ReassignableRef{Collection: "calendar_events", Field: "created_by"})

	// A calendar whose only owner leaves must get a new owner, and a direct
	// users delete must not strip one away. See offboard.go.
	offboard.RegisterHandler("calendar", handOverSoleOwnedCalendars)
	registerSoleOwnerDeleteGuard(app)

	// Personal automation rules on calendar events resolve their owner through
	// calendar_members (created_by alone would scope a shared calendar's rules
	// to whoever created each event), and create-event needs a Go handler for
	// its date math.
	registerAutomation()

	// Audit logging for calendar collections. Single-org: audit rows carry no
	// org, so only the display label is customized.
	audit.RegisterCollection(app, "calendar_calendars", &audit.CollectionConfig{
		ExtractLabel: audit.LabelFromField("name"),
	})
	audit.RegisterCollection(app, "calendar_events", &audit.CollectionConfig{
		ExtractLabel: audit.LabelFromField("title"),
	})
	audit.RegisterCollection(app, "calendar_members", &audit.CollectionConfig{})

	// Auto-create a personal calendar for every new user. Single-org: the
	// deployment IS the org, so this binds to users rather than the former
	// user_org junction. The teardown side is core's (offboard.OffboardUser).
	app.OnRecordAfterCreateSuccess("users").BindFunc(func(e *core.RecordEvent) error {
		handleUserCreated(app, e.Record)
		return e.Next()
	})

	// Normalize webcal:// URLs on create/update
	app.OnRecordCreate("calendar_calendars").BindFunc(func(e *core.RecordEvent) error {
		if url := e.Record.GetString("subscription_url"); url != "" {
			e.Record.Set("subscription_url", normalizeSubscriptionURL(url))
		}
		return e.Next()
	})

	app.OnRecordUpdate("calendar_calendars").BindFunc(func(e *core.RecordEvent) error {
		if url := e.Record.GetString("subscription_url"); url != "" {
			e.Record.Set("subscription_url", normalizeSubscriptionURL(url))
		}
		return e.Next()
	})

	// Trigger immediate sync when subscription_url changes or a refresh is requested
	// (refresh clears subscription_last_sync to signal the hook)
	app.OnRecordAfterUpdateSuccess("calendar_calendars").BindFunc(func(e *core.RecordEvent) error {
		newURL := e.Record.GetString("subscription_url")
		if newURL == "" {
			return e.Next()
		}
		oldURL := e.Record.Original().GetString("subscription_url")
		oldSync := e.Record.Original().GetString("subscription_last_sync")
		newSync := e.Record.GetString("subscription_last_sync")
		urlChanged := newURL != oldURL
		refreshRequested := oldSync != "" && newSync == ""
		if urlChanged || refreshRequested {
			syncSubscriptionNow(jobs, app, e.Record.Id)
		}
		return e.Next()
	})

	// Trigger immediate sync when a new subscription is created
	app.OnRecordAfterCreateSuccess("calendar_calendars").BindFunc(func(e *core.RecordEvent) error {
		if url := e.Record.GetString("subscription_url"); url != "" {
			syncSubscriptionNow(jobs, app, e.Record.Id)
		}
		return e.Next()
	})

	app.OnServe().BindFunc(func(e *core.ServeEvent) error {
		jobs.Run("calendar subscription sync", func(ctx context.Context) {
			startSubscriptionSync(ctx, app)
		})
		jobs.Run("calendar reminder scheduler", func(ctx context.Context) {
			startReminderScheduler(ctx, app)
		})
		return e.Next()
	})

	registerOwnerMembershipBootstrap(app)

	registerInviteNotification(app)

	registerCalendarMemberCreateAuthz(app)

	registerCalendarMemberAuthz(app)

	bindICalUIDHook(app)

	// The iCalendar file endpoints backing the CLI's export/import. Raw routes,
	// so they carry their own authorization — see ics_endpoints.go.
	registerICSEndpoints(app)

	registerRecurrenceUntilHooks(app)

	// FTS index-sync plus calendar's contribution to the federated
	// /api/search. In registerShared so a hosted tenant indexes and searches
	// identically to the single-org app.
	registerSearch(app)
}

// registerOwnerMembershipBootstrap auto-creates the creator's owner membership
// when a calendar is created via the API. The calendar_members create rule
// (migration 1830000004) admits a membership only when the caller ALREADY owns
// the calendar — which the very first membership on a new calendar cannot
// satisfy — so something privileged has to write that first row. This hook is
// it, in the single-org app and in a tenant alike (calendar's Go links into
// tenants via RegisterTenant; the interim pb-hook that duplicated this while
// tenants ran no feature Go has been deleted). Without it a calendar comes out
// with zero members: owned by nobody, manageable by nobody.
//
// Split out from registerShared so tenant-shaped tests can bind it in
// isolation (same rationale as registerCalendarMemberAuthz). Takes core.App so
// a tests.TestApp can bind it directly.
//
// The calendar and its owner membership are saved in one transaction, so a
// calendar never exists without its owner: a failed membership save fails the
// create. In a batch e.App is already the batch's transaction and this joins
// it. Later operations of the same batch run inside e.Next(), before the
// membership exists, so a batch cannot create a calendar and also add members
// to it; the owner check refuses that batch.
func registerOwnerMembershipBootstrap(app core.App) {
	app.OnRecordCreateRequest("calendar_calendars").BindFunc(func(e *core.RecordRequestEvent) error {
		// A superuser is not a users record and cannot be a member; a
		// superuser caller (the seed) writes the memberships it wants itself.
		auth := e.Auth
		if auth == nil || auth.IsSuperuser() {
			return e.Next()
		}

		original := e.App
		defer func() { e.App = original }()
		return original.RunInTransaction(func(tx core.App) error {
			e.App = tx
			if err := e.Next(); err != nil {
				return err
			}
			memberCollection, err := tx.FindCollectionByNameOrId("calendar_members")
			if err != nil {
				return fmt.Errorf("calendar: find calendar_members: %w", err)
			}
			member := core.NewRecord(memberCollection)
			member.Set("calendar", e.Record.Id)
			member.Set("user", auth.Id)
			member.Set("role", "owner")
			if err := tx.Save(member); err != nil {
				return fmt.Errorf("calendar: create the owner membership of %s: %w", e.Record.Id, err)
			}
			return nil
		})
	})
}

// registerCalendarMemberCreateAuthz authorizes calendar_members create at the
// Go layer. An owner-check PB rule has to traverse the calendar_members
// back-relation, which PocketBase evaluated inconsistently for non-superuser
// creates (always 400, even when the auth user IS an owner) — that is why
// migration 1715400000 relaxed the rule to a bare authenticated check. This
// hook is the real gate: only owners of the calendar can add members.
//
// Split out so a test can bind it alone. Takes core.App so a tests.TestApp can
// bind it directly.
func registerCalendarMemberCreateAuthz(app core.App) {
	app.OnRecordCreateRequest("calendar_members").BindFunc(func(e *core.RecordRequestEvent) error {
		auth := e.Auth
		if auth == nil {
			return apis.NewUnauthorizedError("Authentication required.", nil)
		}
		// Superusers bypass: the seed script and admin tooling create
		// memberships without going through the calendar-owner flow.
		if auth.Collection().Name == core.CollectionNameSuperusers {
			return e.Next()
		}
		calendarID := e.Record.GetString("calendar")
		if calendarID == "" {
			return apis.NewBadRequestError("calendar is required.", nil)
		}
		// e.App, not app: in a batch e.App is the batch's transaction, and
		// only it sees a membership the batch already removed or added.
		isOwner, err := userIsOwner(e.App, calendarID, auth.Id)
		if err != nil {
			return err
		}
		if !isOwner {
			return apis.NewForbiddenError("Only calendar owners can add members.", nil)
		}
		return e.Next()
	})
}

// registerCalendarMemberAuthz binds the request-scoped authorization guards for
// calendar_members: the last-owner protection (delete + demotion) and the
// field-scoped role/calendar guard that blocks privilege escalation on a
// self-update. It's split out from Register so it can be exercised in isolation
// by unit tests without also binding the audit/notify/scheduler hooks. Takes
// core.App so a tests.TestApp can bind it directly.
func registerCalendarMemberAuthz(app core.App) {
	// Refuse to remove the last owner of a calendar — otherwise no one can
	// manage members or change subscriptions, and the calendar becomes
	// orphaned. Catches both delete and demotion (role-update away from
	// "owner") on the same membership.
	app.OnRecordDeleteRequest("calendar_members").BindFunc(func(e *core.RecordRequestEvent) error {
		if e.Record.GetString("role") == "owner" {
			calId := e.Record.GetString("calendar")
			// e.App, not app: two owner removals in one batch must each see
			// the other, and only the batch's transaction does.
			if err := guardLastOwner(e.App, calId, e.Record.Id); err != nil {
				return err
			}
		}
		return e.Next()
	})

	app.OnRecordUpdateRequest("calendar_members").BindFunc(func(e *core.RecordRequestEvent) error {
		original := e.Record.Original()

		// Block demotion away from owner when it would leave zero owners.
		if original.GetString("role") == "owner" && e.Record.GetString("role") != "owner" {
			calId := original.GetString("calendar")
			if err := guardLastOwner(e.App, calId, e.Record.Id); err != nil {
				return err
			}
		}

		// The PB update rule lets members PATCH their own row so they can pick
		// a personal color, but PB rules are not field-scoped — without this
		// guard a viewer/editor could self-promote via {"role":"owner"} or
		// repoint the membership at another calendar. Restrict role and
		// calendar changes to calendar owners (superusers bypass, matching the
		// create hook above).
		roleChanged := e.Record.GetString("role") != original.GetString("role")
		calendarChanged := e.Record.GetString("calendar") != original.GetString("calendar")
		if roleChanged || calendarChanged {
			auth := e.Auth
			if auth == nil {
				return apis.NewUnauthorizedError("Authentication required.", nil)
			}
			if auth.Collection().Name != core.CollectionNameSuperusers {
				isOwner, err := userIsOwner(e.App, original.GetString("calendar"), auth.Id)
				if err != nil {
					return err
				}
				if !isOwner {
					return apis.NewForbiddenError("Only calendar owners can change member roles or calendars.", nil)
				}
				if calendarChanged {
					ownsTarget, err := userIsOwner(e.App, e.Record.GetString("calendar"), auth.Id)
					if err != nil {
						return err
					}
					if !ownsTarget {
						return apis.NewForbiddenError("Only calendar owners can change member roles or calendars.", nil)
					}
				}
			}
		}

		return e.Next()
	})
}

// registerInviteNotification tells a user they were added to a calendar. The
// notification runs as a background job: a push dispatch can stall, and it
// must not delay the membership write's response. Takes core.App so a
// tests.TestApp can bind it directly.
func registerInviteNotification(app core.App) {
	jobs := background.For(app, "calendar")
	app.OnRecordAfterCreateSuccess("calendar_members").BindFunc(func(e *core.RecordEvent) error {
		member := e.Record
		jobs.Run("calendar invite notification", func(ctx context.Context) {
			notifyCalendarInviteWhenWritable(ctx, app, member)
		})
		return e.Next()
	})
}

const inviteNotifyDroppedMsg = "calendar invite notification dropped: the server stayed read-only past the wait"

// notifyCalendarInviteWhenWritable notifies for a membership whose row a
// request already wrote, possibly just before the server went read-only. The
// notification is a write, so it waits for the mode to end, bounded by
// readonly.TailWait and by ctx, which ends when the app terminates.
func notifyCalendarInviteWhenWritable(ctx context.Context, app core.App, member *core.Record) {
	waitCtx, cancel := context.WithTimeout(ctx, readonly.TailWait)
	defer cancel()
	err := readonly.WhenWritable(waitCtx, app, func() error {
		notifyCalendarInvite(app, member)
		return nil
	})
	if err != nil {
		log.Warn(inviteNotifyDroppedMsg, "memberID", member.Id, "err", err)
	}
}

func notifyCalendarInvite(app core.App, memberRecord *core.Record) {
	role := memberRecord.GetString("role")

	// Skip notifications for owner memberships (auto-created)
	if role == "owner" {
		return
	}

	userID := memberRecord.GetString("user")
	if userID == "" {
		return
	}

	calendar, err := app.FindRecordById("calendar_calendars", memberRecord.GetString("calendar"))
	if err != nil {
		return
	}

	notify.NotifyUser(app, notify.NotifyParams{
		UserID:  userID,
		Type:    "calendar_invite",
		Package: "calendar",
		Title:   fmt.Sprintf("You were added to calendar: %s", calendar.GetString("name")),
		Body:    fmt.Sprintf("You now have %s access", role),
		URL:     "/calendar",
	})
}

// syncSubscriptionNow syncs one subscribed calendar in a background job,
// outside the ticker, after its URL changed or a refresh was asked for. A
// failure is stored on the calendar and its owner is told.
func syncSubscriptionNow(jobs *background.Jobs, app core.App, calID string) {
	jobs.Run("calendar subscription immediate sync", func(ctx context.Context) {
		syncSubscriptionNowWhenWritable(ctx, app, calID)
	})
}

const immediateSyncDroppedMsg = "calendar subscription sync dropped: the server is read-only"

// syncSubscriptionNowWhenWritable follows a request already accepted, so,
// unlike the ticker, it waits for read-only mode to end rather than skip:
// the person who changed the URL or asked for a refresh expects the sync.
// The wait is bounded by readonly.TailWait and by ctx, which ends when the
// app terminates. A sync dropped here is picked up by the next tick.
func syncSubscriptionNowWhenWritable(ctx context.Context, app core.App, calID string) {
	waitCtx, cancel := context.WithTimeout(ctx, readonly.TailWait)
	defer cancel()
	err := readonly.WhenWritable(waitCtx, app, func() error {
		rec, err := app.FindRecordById("calendar_calendars", calID)
		if err != nil {
			return nil
		}
		return syncAndRecord(ctx, app, rec)
	})
	if err != nil {
		log.Warn(immediateSyncDroppedMsg, "calendar", calID, "err", err)
	}
}

// userIsOwner reports whether the given user holds an "owner" calendar_members
// row for the given calendar. Memberships point at users directly, so this is
// a single query.
func userIsOwner(app core.App, calendarID, userID string) (bool, error) {
	owners, err := app.FindRecordsByFilter(
		"calendar_members",
		"calendar = {:calId} && user = {:userId} && role = 'owner'",
		"", 1, 0,
		map[string]any{"calId": calendarID, "userId": userID},
	)
	if err != nil {
		return false, err
	}
	return len(owners) > 0, nil
}

// guardLastOwner returns an error if removing or demoting the membership
// identified by excludeMemberID would leave the calendar with zero owners.
// excludeMemberID is the row about to be deleted/demoted; it's excluded from
// the count so the caller's own record doesn't keep itself alive.
func guardLastOwner(app core.App, calendarID, excludeMemberID string) error {
	owners, err := app.FindRecordsByFilter(
		"calendar_members",
		"calendar = {:calId} && role = 'owner' && id != {:excludeId}",
		"", 0, 0,
		map[string]any{"calId": calendarID, "excludeId": excludeMemberID},
	)
	if err != nil {
		return err
	}
	if len(owners) == 0 {
		return apis.NewBadRequestError("A calendar must have at least one owner.", nil)
	}
	return nil
}

// updateCalendarProps writes the PROPPATCH properties core cannot place on the
// calendar row itself. Today that is the colour, which lives on the caller's
// own calendar_members row rather than the calendar: each member picks their
// own colour for a shared calendar, so writing the calendar's would recolour
// it for everybody it is shared with.
//
// Wired into calDAVSource.UpdateCalendar. Core has already resolved and
// authorized the calendar.
func updateCalendarProps(
	ctx context.Context,
	app core.App,
	user *core.Record,
	calendar *core.Record,
	update caldav.CalendarUpdate,
) error {
	if update.Color == nil {
		return nil
	}

	color, err := normalizeHexColor(*update.Color)
	if err != nil {
		return err
	}

	members, err := app.FindRecordsByFilter(
		"calendar_members",
		"calendar = {:calId} && user = {:userId}",
		"", 1, 0,
		map[string]any{"calId": calendar.Id, "userId": user.Id},
	)
	if err != nil {
		return err
	}
	if len(members) == 0 {
		// Reachable only if a rule granted access without a membership; there
		// is nowhere to store a personal colour, so say so rather than
		// reporting a write that did not happen.
		return fmt.Errorf("no membership to carry a colour")
	}

	members[0].Set("color", color)
	return app.Save(members[0])
}

// normalizeHexColor accepts what a CalDAV client sends for calendar-color and
// returns what the schema stores. macOS Calendar sends #RRGGBBAA; the alpha has
// nowhere to live, so it is dropped rather than stored and silently ignored.
func normalizeHexColor(raw string) (string, error) {
	v := strings.TrimSpace(raw)
	if v == "" {
		// An empty value is a removal: fall back to the calendar's colour.
		return "", nil
	}
	if len(v) == 9 {
		v = v[:7]
	}
	if !hexColorRe.MatchString(v) {
		return "", webdav.NewHTTPError(http.StatusConflict,
			fmt.Errorf("calendar-color must be #RRGGBB or #RRGGBBAA"))
	}
	return strings.ToLower(v), nil
}

var hexColorRe = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

// defaultCalendarColor is the colour a new calendar starts with. It must match
// DEFAULT_CALENDAR_COLOR in components/calendar-colors.ts and the default in
// migration 1830000011, so a server-made calendar looks like a client-made one.
const defaultCalendarColor = "#3b82f6"
