package cli

import (
	"fmt"
	"net/url"
	"slices"
	"strings"
	"time"

	"github.com/spf13/cobra"

	"tinycld.org/cli/client"
	"tinycld.org/cli/output"
	"tinycld.org/cli/ui"
)

// validRecurrence is the stored vocabulary (types.ts `Recurrence`). Checked
// here so a typo fails naming the accepted values, rather than as a server
// error about a field the user never typed.
var validRecurrence = []string{"daily", "weekly", "monthly", "yearly"}

func newAddCmd(c *client.Client) *cobra.Command {
	var (
		calendarRef string
		title       string
		start       string
		end         string
		allDay      bool
		location    string
		description string
		guests      []string
		recurrence  string
		reminder    int
		busy        string
	)
	cmd := &cobra.Command{
		Use:     "add",
		Short:   "Add an event",
		Args:    cobra.NoArgs,
		Aliases: []string{"new", "create"},
		Long: "Add an event.\n\n" +
			"Times accept 2026-08-20, \"2026-08-20 14:30\", or an RFC3339 timestamp.\n" +
			"Without --end an event lasts an hour, or the whole day with --all-day.\n\n" +
			"You must be an owner or editor of the calendar — see the ROLE column\n" +
			"in `tinycld calendar list`.",
		Example: "  tinycld calendar add --calendar Work --title Standup --start \"2026-08-20 09:30\"\n" +
			"  tinycld calendar add --calendar Work --title Offsite --start 2026-09-01 --all-day \\\n" +
			"      --guest ada@example.com --guest grace@example.com",
		RunE: func(cmd *cobra.Command, _ []string) error {
			o, _, err := output.FromCommand(cmd)
			if err != nil {
				return err
			}
			ctx := cmd.Context()

			if title == "" {
				return fmt.Errorf("--title is required")
			}
			if start == "" {
				return fmt.Errorf("--start is required")
			}
			if calendarRef == "" {
				return fmt.Errorf("--calendar is required (a calendar id or name; see `tinycld calendar list`)")
			}
			if recurrence != "" && !slices.Contains(validRecurrence, recurrence) {
				return fmt.Errorf("--recurrence must be one of %s", strings.Join(validRecurrence, ", "))
			}
			if busy != "busy" && busy != "free" {
				return fmt.Errorf("--busy must be busy or free")
			}

			cal, err := resolveCalendar(ctx, c, calendarRef)
			if err != nil {
				return err
			}

			startAt, err := parseWhen(start)
			if err != nil {
				return err
			}
			endAt, err := resolveEnd(end, startAt, allDay)
			if err != nil {
				return err
			}

			body := map[string]any{
				"calendar":    cal.ID,
				"title":       title,
				"start":       startAt.UTC().Format(pbTimeLayout),
				"end":         endAt.UTC().Format(pbTimeLayout),
				"all_day":     allDay,
				"location":    location,
				"description": description,
				"recurrence":  recurrence,
				"reminder":    reminder,
				// Required selects with no schema default — omitting either is
				// rejected as "cannot be blank".
				"busy_status": busy,
				"visibility":  "default",
			}
			// created_by is set explicitly: it is a required relation, and the
			// events create rule reaches through the calendar rather than
			// defaulting this.
			userID, err := c.UserID(ctx)
			if err != nil {
				return err
			}
			body["created_by"] = userID
			if len(guests) > 0 {
				body["guests"] = buildGuests(guests)
			}

			created, err := client.CreateRecord[event](ctx, c, eventsCollection, body)
			if err != nil {
				return err
			}
			o.Info(cmd.ErrOrStderr(), "added %q to %s", created.Title, cal.Name)
			return o.Write(cmd.OutOrStdout(),
				[]string{"WHEN", "EVENT", "ID"},
				[][]string{{formatWhen(created), created.Title, created.ID}},
				created)
		},
	}
	fl := cmd.Flags()
	fl.StringVar(&calendarRef, "calendar", "", "calendar to add to (id or name)")
	fl.StringVar(&title, "title", "", "event title")
	fl.StringVar(&start, "start", "", "when it starts")
	fl.StringVar(&end, "end", "", "when it ends (default: one hour after start)")
	fl.BoolVar(&allDay, "all-day", false, "an all-day event")
	fl.StringVar(&location, "location", "", "where it is")
	fl.StringVar(&description, "description", "", "longer notes")
	fl.StringArrayVar(&guests, "guest", nil, "invite an email address (repeatable)")
	fl.StringVar(&recurrence, "recurrence", "", "daily|weekly|monthly|yearly")
	fl.IntVar(&reminder, "reminder", 0, "minutes before the start to remind")
	fl.StringVar(&busy, "busy", "busy", "busy|free — how the time shows to others")
	return cmd
}

// resolveEnd picks the end time. An all-day event's end is its LAST day, as
// the app stores one (a one-day event starts and ends on the same date), so
// it defaults to the start and --end may equal it. Anything else defaults to
// an hour and must end after it starts.
func resolveEnd(end string, startAt time.Time, allDay bool) (time.Time, error) {
	if end != "" {
		endAt, err := parseWhen(end)
		if err != nil {
			return time.Time{}, err
		}
		if allDay && endAt.Before(startAt) {
			return time.Time{}, fmt.Errorf("--end must not be before --start")
		}
		if !allDay && !endAt.After(startAt) {
			return time.Time{}, fmt.Errorf("--end must be after --start")
		}
		return endAt, nil
	}
	if allDay {
		return startAt, nil
	}
	return startAt.Add(time.Hour), nil
}

// buildGuests turns --guest flags into the stored guest shape. Everyone starts
// pending; the organizer is whoever created the event, which the record's
// created_by already records, so no guest is marked organizer here.
func buildGuests(emails []string) []guest {
	out := make([]guest, 0, len(emails))
	for _, email := range emails {
		email = strings.TrimSpace(email)
		if email == "" {
			continue
		}
		out = append(out, guest{Email: email, RSVP: "pending", Role: "attendee"})
	}
	return out
}

func newRmCmd(c *client.Client) *cobra.Command {
	cmd := &cobra.Command{
		Use:   "rm <id>",
		Short: "Delete an event",
		Long: "Delete an event.\n\n" +
			"Calendar events have no trash — this removes the record. You must be\n" +
			"an owner or editor of the event's calendar.",
		Args:    cobra.ExactArgs(1),
		Aliases: []string{"delete", "remove"},
		RunE: func(cmd *cobra.Command, args []string) error {
			o, yes, err := output.FromCommand(cmd)
			if err != nil {
				return err
			}
			ctx := cmd.Context()
			e, err := fetchEvent(ctx, c, args[0])
			if err != nil {
				return err
			}

			// Named and dated in the prompt: an id alone gives a person no way
			// to tell they are about to delete the wrong meeting. And there is
			// no trash to recover from.
			ok, err := ui.Confirm(o, yes, cmd.InOrStdin(), cmd.ErrOrStderr(),
				fmt.Sprintf("Delete %q on %s? This cannot be undone.", e.Title, formatWhen(e)))
			if err != nil {
				return err
			}
			if !ok {
				return nil
			}

			if err := client.DeleteRecord(ctx, c, eventsCollection, e.ID); err != nil {
				return err
			}
			o.Info(cmd.ErrOrStderr(), "deleted %q", e.Title)
			return nil
		},
	}
	return cmd
}

// rsvpAnswers maps what a person types to the answer the rsvp route takes.
// "maybe" is the word people use; "tentative" is what iCalendar and the app
// store, so both are accepted.
var rsvpAnswers = map[string]string{
	"yes":       "yes",
	"accepted":  "yes",
	"no":        "no",
	"declined":  "no",
	"maybe":     "maybe",
	"tentative": "maybe",
}

// newRSVPCmd answers an invitation through POST
// /api/calendar/events/{id}/rsvp.
//
// The server changes only the caller's own entry, in one transaction, so two
// guests answering at once both keep their answer. Rewriting the guest list
// from here could not promise that, and a guest who is not an editor of the
// calendar may not update the event at all. A caller who is not on the list
// is refused, not added.
func newRSVPCmd(c *client.Client) *cobra.Command {
	return &cobra.Command{
		Use:   "rsvp <id> yes|no|maybe",
		Short: "Answer an invitation",
		Args:  cobra.ExactArgs(2),
		Example: "  tinycld calendar rsvp evt123 yes\n" +
			"  tinycld calendar rsvp evt123 maybe",
		RunE: func(cmd *cobra.Command, args []string) error {
			o, _, err := output.FromCommand(cmd)
			if err != nil {
				return err
			}
			ctx := cmd.Context()

			answer, ok := rsvpAnswers[strings.ToLower(args[1])]
			if !ok {
				return fmt.Errorf("answer must be yes, no, or maybe (got %q)", args[1])
			}

			var guests []guest
			path := "/api/calendar/events/" + url.PathEscape(args[0]) + "/rsvp"
			if err := c.PostJSON(ctx, path, map[string]string{"answer": answer}, &guests); err != nil {
				return err
			}
			o.Info(cmd.ErrOrStderr(), "replied %s to %s", answer, args[0])
			return nil
		},
	}
}
