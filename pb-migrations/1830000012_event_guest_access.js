/// <reference path="../../tinycld/server/pb_data/types.d.ts" />
// Let an invited guest read the event they are invited to.
//
// A guest is an address on the event's `guests` JSON list. Before this, only
// members of the event's calendar could list or view it, so a guest who was a
// user of this server could not open their own invitation.
//
// WHY A SIDE TABLE. A rule cannot match one entry of a JSON array of objects
// exactly: `:each` works only on multi-value fields (select, relation, file),
// and `guests ~ @request.auth.email` is a substring match, so "bob@x.com"
// would admit "abob@x.com". calendar_event_guests holds one row per
// (event, lower-case address), kept in step with `guests` by the package's Go
// (server/guests.go) inside the same transaction as the event write. The
// event rules then match with `?=`, which is exact.
//
// Addresses are lowered with SQLite's LOWER (ASCII only) here and with the
// same ASCII-only lowering in Go, because the rule lowers the caller's address
// with SQLite's LOWER. Using a Unicode lowering on one side only would let an
// address with non-ASCII capitals fail to match.
//
// `@request.auth.email != ""` is required: PocketBase compares '' and NULL as
// equal, so without it a user with no address would match every event whose
// LEFT JOIN to this table finds no row.
//
// The side table's own rules: a signed-in user lists only their own rows (so a
// client can filter "events I am invited to" through the back-relation). No
// client may write it; only the server's Go does.
//
// Covered by server/guest_access_test.go, which reads the SHIPPED rules.
migrate(
    app => {
        const authed = '@request.auth.id != ""'
        const enabled = '@request.auth.disabled != true'
        const guard = `${authed} && ${enabled}`
        const hasEmail = '@request.auth.email != ""'
        const viaMember = 'calendar.calendar_members_via_calendar.user ?= @request.auth.id'
        const isGuest = 'calendar_event_guests_via_event.email ?= @request.auth.email:lower'

        const guests = new Collection({
            id: 'pbc_cal_event_guests_01',
            name: 'calendar_event_guests',
            type: 'base',
            system: false,
            listRule: `${guard} && ${hasEmail} && email = @request.auth.email:lower`,
            viewRule: `${guard} && ${hasEmail} && email = @request.auth.email:lower`,
            createRule: null,
            updateRule: null,
            deleteRule: null,
            fields: [
                {
                    id: 'cal_event_guests_event',
                    name: 'event',
                    type: 'relation',
                    required: true,
                    collectionId: 'pbc_cal_events_01',
                    cascadeDelete: true,
                    maxSelect: 1,
                },
                {
                    id: 'cal_event_guests_email',
                    name: 'email',
                    type: 'text',
                    required: true,
                    max: 320,
                },
                {
                    id: 'cal_event_guests_created',
                    name: 'created',
                    type: 'autodate',
                    onCreate: true,
                    onUpdate: false,
                },
                {
                    id: 'cal_event_guests_updated',
                    name: 'updated',
                    type: 'autodate',
                    onCreate: true,
                    onUpdate: true,
                },
            ],
            indexes: [
                'CREATE UNIQUE INDEX `idx_cal_event_guests_unique` ON `calendar_event_guests` (`event`, `email`)',
                'CREATE INDEX `idx_cal_event_guests_email` ON `calendar_event_guests` (`email`)',
            ],
        })
        app.save(guests)

        // Backfill from the guest lists already stored. Static SQL; every value
        // comes from the rows themselves.
        app.db()
            .newQuery(`
                INSERT OR IGNORE INTO calendar_event_guests (id, event, email, created, updated)
                SELECT
                    substr(lower(hex(randomblob(8))), 1, 15),
                    e.id,
                    lower(trim(json_extract(g.value, '$.email'))),
                    strftime('%Y-%m-%d %H:%M:%fZ', 'now'),
                    strftime('%Y-%m-%d %H:%M:%fZ', 'now')
                FROM calendar_events e, json_each(e.guests) g
                WHERE json_valid(e.guests)
                    AND json_type(g.value) = 'object'
                    AND trim(coalesce(json_extract(g.value, '$.email'), '')) != ''
            `)
            .execute()

        const events = app.findCollectionByNameOrId('calendar_events')
        events.listRule = `${guard} && (${viaMember} || (${hasEmail} && ${isGuest}))`
        events.viewRule = `${guard} && (${viaMember} || (${hasEmail} && ${isGuest}))`
        app.save(events)
    },
    app => {
        const guard = '@request.auth.id != "" && @request.auth.disabled != true'
        const viaMember = 'calendar.calendar_members_via_calendar.user ?= @request.auth.id'

        const events = app.findCollectionByNameOrId('calendar_events')
        events.listRule = `${guard} && ${viaMember}`
        events.viewRule = `${guard} && ${viaMember}`
        app.save(events)

        app.delete(app.findCollectionByNameOrId('calendar_event_guests'))
    }
)
