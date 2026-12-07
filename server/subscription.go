package calendar

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/emersion/go-ical"
	"github.com/teambition/rrule-go"
	"tinycld.org/core/caldav"
	"tinycld.org/core/notify"
	"tinycld.org/core/readonly"
)

const (
	syncInterval     = 15 * time.Minute
	fetchTimeout     = 30 * time.Second
	maxResponseBytes = 10 * 1024 * 1024 // 10 MB
	staleErrorDays   = 7

	// An UNTIL further out than this is rrule-go's "no UNTIL" filler rather
	// than a date any real feed carries. 100 years clears every plausible
	// genuine bound while staying far below the ~292-year filler.
	unboundedRuleYears = 100
)

// startSubscriptionSync syncs every subscribed calendar shortly after boot
// and then every syncInterval, until ctx ends (the app's terminate).
func startSubscriptionSync(ctx context.Context, app core.App) {
	select {
	case <-ctx.Done():
		return
	case <-time.After(10 * time.Second):
	}
	syncAllSubscriptions(ctx, app)

	ticker := time.NewTicker(syncInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			syncAllSubscriptions(ctx, app)
		}
	}
}

// errSyncSkippedReadOnly reports a sync that wrote nothing because the server
// was read-only when it came to write: rows written now are lost if the next
// build rolls back. It is not a feed failure, so it is never stored on the
// calendar.
var errSyncSkippedReadOnly = errors.New("calendar subscription sync skipped: the server is read-only")

// syncAllSubscriptions skips its run while the server is read-only, as core's
// cron guard skips a due cron job, rather than wait like an immediate sync: no
// request is waiting on it, and the next run re-syncs every calendar, so a
// skipped run loses nothing.
func syncAllSubscriptions(ctx context.Context, app core.App) {
	if readonly.Active(app) {
		return
	}
	now := time.Now().UTC()
	staleCutoff := now.AddDate(0, 0, -staleErrorDays).Format(pbTimeFormat)

	records, err := app.FindRecordsByFilter(
		"calendar_calendars",
		`subscription_url != "" && (subscription_error = "" || (subscription_error !~ "^HTTP (401|403|404|410)" && subscription_last_sync > {:staleCutoff}))`,
		"",
		0,
		0,
		map[string]any{"staleCutoff": staleCutoff},
	)
	if err != nil {
		app.Logger().Warn("subscription: failed to query subscriptions", "error", err)
		return
	}

	for _, record := range records {
		if ctx.Err() != nil || readonly.Active(app) {
			return
		}
		if err := syncAndRecord(ctx, app, record); errors.Is(err, errSyncSkippedReadOnly) {
			return
		}
	}
}

// syncAndRecord syncs one subscription and stores a failure on the calendar.
// It returns errSyncSkippedReadOnly when the server was read-only at the
// write, and nil otherwise: the caller decides whether a skip is a drop.
func syncAndRecord(ctx context.Context, app core.App, calRecord *core.Record) error {
	err := syncSubscription(ctx, app, calRecord)
	if err == nil || errors.Is(err, errSyncSkippedReadOnly) {
		return err
	}
	return recordSyncFailure(ctx, app, calRecord, err)
}

// recordSyncFailure stores a failed sync on the calendar and tells its owner.
// A sync cut off by the app's terminate is not the feed's fault, so it is
// not recorded. Nor is one that failed while the server is read-only: the
// write is refused, and errSyncSkippedReadOnly says so.
func recordSyncFailure(ctx context.Context, app core.App, calRecord *core.Record, err error) error {
	if ctx.Err() != nil {
		return nil
	}
	if readonly.Active(app) {
		return errSyncSkippedReadOnly
	}
	app.Logger().Warn("subscription: sync failed",
		"calendar", calRecord.Id,
		"url", calRecord.GetString("subscription_url"),
		"error", err,
	)
	errMsg := err.Error()
	if len(errMsg) > 500 {
		errMsg = errMsg[:500]
	}
	calRecord.Set("subscription_error", errMsg)
	calRecord.Set("subscription_last_sync", time.Now().UTC().Format(pbTimeFormat))
	_ = app.Save(calRecord)

	notifySubscriptionError(app, calRecord, errMsg)
	return nil
}

func syncSubscription(ctx context.Context, app core.App, calRecord *core.Record) error {
	url := calRecord.GetString("subscription_url")
	if url == "" {
		return fmt.Errorf("no subscription URL")
	}

	body, err := fetchICS(ctx, url)
	if err != nil {
		return fmt.Errorf("fetch: %w", err)
	}
	defer body.Close()

	decoder := ical.NewDecoder(body)
	var allEvents []ical.Event

	for {
		cal, err := decoder.Decode()
		if err == io.EOF {
			break
		}
		if err != nil {
			app.Logger().Warn("subscription: parse error, using events collected so far",
				"calendar", calRecord.Id,
				"eventsCollected", len(allEvents),
				"error", err)
			break
		}
		allEvents = append(allEvents, cal.Events()...)
	}

	// Filter to reasonable time window: past 1 year to future 2 years
	now := time.Now().UTC()
	windowStart := now.AddDate(-1, 0, 0)
	windowEnd := now.AddDate(2, 0, 0)

	filteredEvents := filterEventsByWindow(allEvents, windowStart, windowEnd)

	app.Logger().Info("subscription: parsed events",
		"calendar", calRecord.Id,
		"total", len(allEvents),
		"inWindow", len(filteredEvents),
	)

	return applyFeed(app, calRecord, filteredEvents)
}

// applyFeed upserts the feed's events into the calendar and prunes
// sync-managed events that left the feed. Split from syncSubscription so
// tests can drive it with parsed feeds — fetchICS rejects loopback by design.
//
// The whole feed is applied in ONE transaction. Every event write here fires
// the calendar_events create/update hook, which is what dispatches automation
// rules — so without a transaction a 200-event feed would dispatch 200 rule
// runs mid-sync, each racing the writes still to come (and the
// calendar_calendars save at the end, which is its own trigger collection).
// PocketBase delays the after-success hooks until commit and skips them on
// rollback, so rules instead see a settled calendar, once. See
// tinycld/docs/automation.md, "Your ingress must finish before it fires a
// trigger".
//
// The network fetch deliberately stays outside (syncSubscription): holding a
// write transaction open across an HTTP round-trip would serialize every
// other writer behind a slow feed.
//
// The read-only check is here, at the write, not at the start of the sync:
// the fetch can take up to fetchTimeout, and the mode can begin during it.
func applyFeed(app core.App, calRecord *core.Record, filteredEvents []ical.Event) error {
	if readonly.Active(app) {
		return errSyncSkippedReadOnly
	}
	return app.RunInTransaction(func(txApp core.App) error {
		return applyFeedTx(txApp, calRecord, filteredEvents)
	})
}

func applyFeedTx(app core.App, calRecord *core.Record, filteredEvents []ical.Event) error {
	now := time.Now().UTC()

	owner, err := findSubscriptionOwner(app, calRecord.Id)
	if err != nil {
		return fmt.Errorf("find owner: %w", err)
	}

	// Track UIDs we've seen for cleanup
	seenUIDs := make(map[string]bool, len(filteredEvents))

	eventsCollection, err := app.FindCollectionByNameOrId("calendar_events")
	if err != nil {
		return fmt.Errorf("find events collection: %w", err)
	}

	// Batch-fetch all existing events for this calendar to avoid N+1 queries
	existingEvents, _ := app.FindRecordsByFilter(
		"calendar_events",
		"calendar = {:calId} && ical_uid != \"\"",
		"",
		0,
		0,
		map[string]any{"calId": calRecord.Id},
	)
	existingByUID := make(map[string]*core.Record, len(existingEvents))
	for _, evt := range existingEvents {
		existingByUID[evt.GetString("ical_uid")] = evt
	}

	lastSync := calRecord.GetString("subscription_last_sync")
	var lastSyncTime time.Time
	if lastSync != "" {
		lastSyncTime, _ = time.Parse(pbTimeFormat, lastSync)
	}

	// A failed write must not read as a successful sync — that swallow is how
	// a second calendar on a shared feed stayed empty while reporting success.
	// Failures are logged individually and surfaced in aggregate, so the
	// caller records subscription_error and notifies the owner.
	var failures int
	var firstErr error
	noteFailure := func(uid string, err error) {
		failures++
		if firstErr == nil {
			firstErr = err
		}
		app.Logger().Error("subscription: event write failed",
			"calendar", calRecord.Id, "uid", uid, "error", err)
	}

	for _, event := range filteredEvents {
		uid, uidErr := event.Props.Text(ical.PropUID)
		if uidErr != nil || uid == "" {
			continue
		}
		seenUIDs[uid] = true

		// Wrap the VEVENT in a VCALENDAR: the codec takes a calendar, since
		// that is what a CalDAV PUT carries.
		cal := ical.NewCalendar()
		cal.Children = append(cal.Children, event.Component)

		if existing, ok := existingByUID[uid]; ok {
			// Skip the codec when the event hasn't changed since last sync.
			unchanged := false
			if !lastSyncTime.IsZero() {
				if dtstamp := event.Props.Get(ical.PropDateTimeStamp); dtstamp != nil {
					if stampTime, err := dtstamp.DateTime(time.UTC); err == nil && stampTime.Before(lastSyncTime) {
						unchanged = true
					}
				}
			}
			if unchanged && existing.GetBool("from_subscription") {
				continue
			}
			if !unchanged {
				if err := caldav.ApplyVEvent(cal, existing, calDAVSource.Event); err != nil {
					noteFailure(uid, err)
					continue
				}
			}
			// Marking every matched event as sync-managed converges rows that
			// predate the from_subscription field, so pruning covers them too.
			existing.Set("from_subscription", true)
			if err := app.SaveNoValidate(existing); err != nil {
				noteFailure(uid, err)
			}
		} else {
			record := core.NewRecord(eventsCollection)
			record.Set("calendar", calRecord.Id)
			record.Set("created_by", owner)
			record.Set("ical_uid", uid)
			record.Set("guests", []any{})
			record.Set("from_subscription", true)
			// Schema-required fields iCalendar may omit (busy_status,
			// visibility), before the codec so anything the VEVENT does carry
			// overrides them — the same order the CalDAV create path uses.
			// Without them SaveNoValidate persists "" values that a later
			// VALIDATED save (a user editing the event) rejects.
			for field, value := range calDAVSource.Event.Defaults {
				record.Set(field, value)
			}
			if err := caldav.ApplyVEvent(cal, record, calDAVSource.Event); err != nil {
				noteFailure(uid, err)
				continue
			}
			if err := app.SaveNoValidate(record); err != nil {
				noteFailure(uid, err)
			}
		}
	}

	// Prune events that left the feed — but ONLY events the sync itself
	// manages. UI-created events all carry generated ical_uids, so pruning by
	// uid alone deleted a calendar's entire local contents the moment it
	// gained a subscription_url.
	for uid, evt := range existingByUID {
		if !seenUIDs[uid] && evt.GetBool("from_subscription") {
			if err := app.Delete(evt); err != nil {
				noteFailure(uid, err)
			}
		}
	}

	if failures > 0 {
		return fmt.Errorf("%d event write(s) failed; first: %w", failures, firstErr)
	}

	// Mark success
	calRecord.Set("subscription_last_sync", now.Format(pbTimeFormat))
	calRecord.Set("subscription_error", "")
	return app.Save(calRecord)
}

func filterEventsByWindow(events []ical.Event, start, end time.Time) []ical.Event {
	var filtered []ical.Event
	for _, event := range events {
		// Include recurring events unless they ended more than a year ago
		if rruleProp := event.Props.Get(ical.PropRecurrenceRule); rruleProp != nil {
			until := parseRRuleUntil(rruleProp.Value)
			if until.IsZero() || until.After(start) {
				filtered = append(filtered, event)
			}
			continue
		}

		// Always include recurrence exceptions — they modify a recurring series
		if event.Props.Get(ical.PropRecurrenceID) != nil {
			filtered = append(filtered, event)
			continue
		}

		dtStart := event.Props.Get(ical.PropDateTimeStart)
		if dtStart == nil {
			filtered = append(filtered, event)
			continue
		}
		t, err := dtStart.DateTime(time.UTC)
		if err != nil {
			filtered = append(filtered, event)
			continue
		}
		if t.After(start) && t.Before(end) {
			filtered = append(filtered, event)
		}
	}
	return filtered
}

// parseRRuleUntil extracts the UNTIL value from an RRULE string using rrule-go.
// Returns zero time if no UNTIL is present or parsing fails (unbounded).
func parseRRuleUntil(rule string) time.Time {
	if !strings.HasPrefix(rule, "RRULE:") {
		rule = "RRULE:" + rule
	}
	r, err := rrule.StrToRRule(rule)
	if err != nil {
		return time.Time{}
	}
	until := r.GetUntil()
	// An unbounded rule has no UNTIL, but rrule-go still reports one: it fills
	// the field with `time.Now() + math.MaxInt64` nanoseconds, i.e. ~292 years
	// out (year 2318 today), NOT the 9999 sentinel an earlier version used. A
	// fixed year threshold therefore never matches and every unbounded rule
	// looks bounded. Detect it by distance from now instead, which is stable
	// across both representations.
	if until.IsZero() || until.After(time.Now().AddDate(unboundedRuleYears, 0, 0)) {
		return time.Time{}
	}
	return until
}

// pbTimeFormat is PocketBase's stored datetime layout, used for every
// subscription_last_sync write and comparison so filter binds and time.Parse
// agree. (core/caldav carries its own copy for the iCalendar codec; this one is
// the scheduler's.)
const pbTimeFormat = "2006-01-02 15:04:05.000Z"

func findSubscriptionOwner(app core.App, calendarId string) (string, error) {
	member, err := app.FindFirstRecordByFilter(
		"calendar_members",
		"calendar = {:calId} && role = 'owner'",
		map[string]any{"calId": calendarId},
	)
	if err != nil {
		return "", fmt.Errorf("no owner membership for calendar %s: %w", calendarId, err)
	}
	return member.GetString("user"), nil
}

// dialTimeout bounds each TCP connect inside the hardened dialer; the
// overall request is still capped by fetchTimeout on the client.
const dialTimeout = 10 * time.Second

// fetchICS retrieves a subscription feed with SSRF protections:
//   - only http/https URLs; the host is parsed with net/url, which handles
//     IPv6 literals and userinfo that a hand-rolled split would mangle;
//   - the host is rejected when ANY resolved address is private, loopback,
//     link-local, ULA, CGNAT, or otherwise non-public;
//   - the transport re-resolves at dial time, re-verifies every address, and
//     dials the verified IP itself, so a DNS rebind between the pre-check and
//     the connect cannot reach an internal address;
//   - every redirect hop is re-validated through the same host check.
func fetchICS(ctx context.Context, rawURL string) (io.ReadCloser, error) {
	parsed, err := url.Parse(rawURL)
	if err != nil {
		return nil, fmt.Errorf("invalid URL: %w", err)
	}
	if err := validateICSURL(parsed); err != nil {
		return nil, err
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return nil, fmt.Errorf("invalid URL: %w", err)
	}
	req.Header.Set("User-Agent", "TinyCld/1.0 ICS Sync")

	client := &http.Client{
		Timeout:   fetchTimeout,
		Transport: newPinnedTransport(),
		CheckRedirect: func(redirect *http.Request, via []*http.Request) error {
			if len(via) >= 10 {
				return fmt.Errorf("too many redirects")
			}
			return validateICSURL(redirect.URL)
		},
	}
	resp, err := client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("HTTP request failed: %w", err)
	}

	if resp.StatusCode != http.StatusOK {
		resp.Body.Close()
		code := resp.StatusCode
		return nil, fmt.Errorf("HTTP %d", code)
	}

	return http.MaxBytesReader(nil, resp.Body, maxResponseBytes), nil
}

// validateICSURL rejects URLs whose scheme isn't http(s) or whose host
// resolves to any non-public address. Resolution failures fail closed —
// the old check let unresolvable hosts through.
func validateICSURL(u *url.URL) error {
	if u.Scheme != "http" && u.Scheme != "https" {
		return fmt.Errorf("unsupported URL scheme")
	}
	host := u.Hostname()
	if host == "" {
		return fmt.Errorf("invalid host")
	}
	ips, err := net.LookupIP(host)
	if err != nil || len(ips) == 0 {
		return fmt.Errorf("cannot resolve host")
	}
	for _, ip := range ips {
		if isDisallowedIP(ip) {
			return fmt.Errorf("private/internal hosts are not allowed")
		}
	}
	return nil
}

// newPinnedTransport returns a transport whose dialer re-resolves the
// hostname, verifies every returned address is public, and connects to a
// verified IP itself. Verifying and dialing the same resolution closes the
// DNS-rebinding window that a standalone pre-check leaves open. TLS still
// handshakes against the original hostname (the transport wraps the conn
// returned here), so certificate verification is unaffected.
func newPinnedTransport() *http.Transport {
	return &http.Transport{
		DisableKeepAlives:   true,
		TLSHandshakeTimeout: dialTimeout,
		DialContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
			host, port, err := net.SplitHostPort(addr)
			if err != nil {
				return nil, err
			}
			ips, err := net.DefaultResolver.LookupIP(ctx, "ip", host)
			if err != nil || len(ips) == 0 {
				return nil, fmt.Errorf("cannot resolve host")
			}
			for _, ip := range ips {
				if isDisallowedIP(ip) {
					return nil, fmt.Errorf("private/internal hosts are not allowed")
				}
			}
			dialer := &net.Dialer{Timeout: dialTimeout}
			var lastErr error
			for _, ip := range ips {
				conn, err := dialer.DialContext(ctx, network, net.JoinHostPort(ip.String(), port))
				if err == nil {
					return conn, nil
				}
				lastErr = err
			}
			return nil, lastErr
		},
	}
}

// isDisallowedIP reports whether the address must never be fetched from:
// loopback, RFC 1918 private, IPv6 ULA (fc00::/7), link-local (IPv4
// 169.254.0.0/16 — incl. cloud metadata — and IPv6 fe80::/10), CGNAT
// (100.64.0.0/10), 0.0.0.0/8, multicast, broadcast, or unspecified.
// IPv4-mapped IPv6 forms are unwrapped first so ::ffff:127.0.0.1 can't
// slip through.
func isDisallowedIP(ip net.IP) bool {
	if v4 := ip.To4(); v4 != nil {
		ip = v4
	}
	if ip.IsLoopback() ||
		ip.IsPrivate() ||
		ip.IsLinkLocalUnicast() ||
		ip.IsLinkLocalMulticast() ||
		ip.IsInterfaceLocalMulticast() ||
		ip.IsMulticast() ||
		ip.IsUnspecified() {
		return true
	}
	if v4 := ip.To4(); v4 != nil {
		if v4[0] == 100 && v4[1]&0xc0 == 64 { // CGNAT 100.64.0.0/10
			return true
		}
		if v4[0] == 0 { // "this network" 0.0.0.0/8 routes to localhost on Linux
			return true
		}
		if v4.Equal(net.IPv4bcast) {
			return true
		}
	}
	return false
}

// normalizeSubscriptionURL converts various calendar URL formats to a direct ICS feed URL.
// Handles webcal:// scheme and Google Calendar sharing links.
func normalizeSubscriptionURL(rawURL string) string {
	if strings.HasPrefix(rawURL, "webcal://") {
		rawURL = "https://" + strings.TrimPrefix(rawURL, "webcal://")
	}

	// Google Calendar sharing link: https://calendar.google.com/calendar/u/0?cid=BASE64
	parsed, err := url.Parse(rawURL)
	if err == nil && strings.HasSuffix(parsed.Host, "calendar.google.com") && parsed.Query().Get("cid") != "" {
		cid := parsed.Query().Get("cid")
		// cid is base64-encoded calendar ID (email or hash)
		decoded, err := base64.RawStdEncoding.DecodeString(cid)
		if err != nil {
			decoded, err = base64.StdEncoding.DecodeString(cid)
		}
		if err == nil && len(decoded) > 0 {
			calID := url.PathEscape(string(decoded))
			rawURL = "https://calendar.google.com/calendar/ical/" + calID + "/public/basic.ics"
		}
	}

	return rawURL
}

// notifySubscriptionError sends a notification to the calendar owner when a subscription sync fails.
func notifySubscriptionError(app core.App, calRecord *core.Record, errMsg string) {
	calendarName := calRecord.GetString("name")

	ownerUserID, err := findSubscriptionOwner(app, calRecord.Id)
	if err != nil || ownerUserID == "" {
		return
	}

	notify.NotifyUser(app, notify.NotifyParams{
		UserID:  ownerUserID,
		Type:    "calendar_subscription_error",
		Package: "calendar",
		Title:   fmt.Sprintf("Calendar sync failed: %s", calendarName),
		Body:    errMsg,
		URL:     calendarSettingsURL(calRecord.Id),
	})
}
