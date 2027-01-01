-- ferrobase migration, format 1
-- up
CREATE TABLE "calendar_calendars" (
    "id" TEXT PRIMARY KEY NOT NULL,
    "color" TEXT,
    "description" TEXT,
    "is_deleting" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_calendar_calendars_is_deleting" CHECK ("is_deleting" IN (0, 1)),
    "is_subscribed" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_calendar_calendars_is_subscribed" CHECK ("is_subscribed" IN (0, 1)),
    "name" TEXT NOT NULL,
    "owner" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
    "personal_for" TEXT REFERENCES "users"("id") ON DELETE SET NULL,
    "sort" INTEGER CONSTRAINT "ck_calendar_calendars_sort" CHECK ("sort" BETWEEN -9007199254740991 AND 9007199254740991),
    "timezone" TEXT,
    "_version" INTEGER NOT NULL DEFAULT 1,
    "_seq" INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX "ix_calendar_calendars:owner" ON "calendar_calendars" ("owner");
CREATE UNIQUE INDEX "ix_calendar_calendars:personal_for" ON "calendar_calendars" ("personal_for");
CREATE INDEX "ix_calendar_calendars:_seq" ON "calendar_calendars" ("_seq");
CREATE TABLE "calendar_event_reminders" (
    "id" TEXT PRIMARY KEY NOT NULL,
    "at" INTEGER NOT NULL CONSTRAINT "ck_calendar_event_reminders_at" CHECK ("at" BETWEEN -8640000000000000 AND 8640000000000000),
    "event" TEXT NOT NULL REFERENCES "calendar_events"("id") ON DELETE CASCADE,
    "occurrence" INTEGER NOT NULL CONSTRAINT "ck_calendar_event_reminders_occurrence" CHECK ("occurrence" BETWEEN -8640000000000000 AND 8640000000000000),
    "tried" INTEGER CONSTRAINT "ck_calendar_event_reminders_tried" CHECK ("tried" BETWEEN -8640000000000000 AND 8640000000000000),
    "_version" INTEGER NOT NULL DEFAULT 1,
    "_seq" INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE UNIQUE INDEX "ix_calendar_event_reminders:event" ON "calendar_event_reminders" ("event");
CREATE INDEX "ix_calendar_event_reminders:at" ON "calendar_event_reminders" ("at");
CREATE INDEX "ix_calendar_event_reminders:_seq" ON "calendar_event_reminders" ("_seq");
CREATE TABLE "calendar_events" (
    "id" TEXT NOT NULL UNIQUE,
    "all_day" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_calendar_events_all_day" CHECK ("all_day" IN (0, 1)),
    "busy_for" TEXT REFERENCES "calendar_events"("id") ON DELETE CASCADE,
    "busy_status" TEXT,
    "calendar" TEXT NOT NULL REFERENCES "calendar_calendars"("id") ON DELETE CASCADE,
    "created_by" TEXT REFERENCES "users"("id") ON DELETE SET NULL,
    "dav_name" TEXT,
    "description" TEXT,
    "ends" INTEGER NOT NULL CONSTRAINT "ck_calendar_events_ends" CHECK ("ends" BETWEEN -8640000000000000 AND 8640000000000000),
    "ical_uid" TEXT NOT NULL,
    "ics" TEXT CONSTRAINT "ck_calendar_events_ics" CHECK (octet_length("ics") <= 10485760),
    "ics_mark" TEXT,
    "is_busy_copy" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_calendar_events_is_busy_copy" CHECK ("is_busy_copy" IN (0, 1)),
    "kind" TEXT NOT NULL DEFAULT 'VEVENT' CONSTRAINT "ck_calendar_events_kind" CHECK ("kind" IN ('VEVENT')),
    "location" TEXT,
    "organizer_email" TEXT,
    "recurrence" TEXT,
    "recurrence_end" INTEGER CONSTRAINT "ck_calendar_events_recurrence_end" CHECK ("recurrence_end" BETWEEN -8640000000000000 AND 8640000000000000),
    "reminder_minutes" INTEGER CONSTRAINT "ck_calendar_events_reminder_minutes" CHECK ("reminder_minutes" BETWEEN -9007199254740991 AND 9007199254740991),
    "start" INTEGER NOT NULL CONSTRAINT "ck_calendar_events_start" CHECK ("start" BETWEEN -8640000000000000 AND 8640000000000000),
    "status" TEXT,
    "timezone" TEXT,
    "title" TEXT,
    "updated" INTEGER CONSTRAINT "ck_calendar_events_updated" CHECK ("updated" BETWEEN -8640000000000000 AND 8640000000000000),
    "visibility" TEXT NOT NULL DEFAULT 'default' CONSTRAINT "ck_calendar_events_visibility" CHECK ("visibility" IN ('default', 'public', 'private')),
    "_version" INTEGER NOT NULL DEFAULT 1,
    "_seq" INTEGER NOT NULL DEFAULT 0,
    "_doc" INTEGER PRIMARY KEY
) STRICT;
CREATE INDEX "ix_calendar_events:calendar,start" ON "calendar_events" ("calendar", "start");
CREATE INDEX "ix_calendar_events:calendar,recurrence_end" ON "calendar_events" ("calendar", "recurrence_end");
CREATE UNIQUE INDEX "ix_calendar_events:calendar,dav_name" ON "calendar_events" ("calendar", "dav_name");
CREATE UNIQUE INDEX "ix_calendar_events:calendar,ical_uid" ON "calendar_events" ("calendar", "ical_uid");
CREATE UNIQUE INDEX "ix_calendar_events:busy_for" ON "calendar_events" ("busy_for");
CREATE INDEX "ix_calendar_events:_seq" ON "calendar_events" ("_seq");
CREATE VIRTUAL TABLE "_calendar_events:fts" USING fts5(
    "title", "description", "location",
    content='calendar_events', content_rowid='_doc',
    tokenize='unicode61 remove_diacritics 2', prefix='2 3'
);
CREATE TRIGGER "_calendar_events:fts_ai" AFTER INSERT ON "calendar_events" BEGIN
    INSERT INTO "_calendar_events:fts"(rowid, "title", "description", "location") VALUES (new."_doc", new."title", new."description", new."location");
END;
CREATE TRIGGER "_calendar_events:fts_ad" AFTER DELETE ON "calendar_events" BEGIN
    INSERT INTO "_calendar_events:fts"("_calendar_events:fts", rowid, "title", "description", "location") VALUES ('delete', old."_doc", old."title", old."description", old."location");
END;
CREATE TRIGGER "_calendar_events:fts_au" AFTER UPDATE OF "title", "description", "location", "_doc" ON "calendar_events"
WHEN old."title" IS NOT new."title" OR old."description" IS NOT new."description" OR old."location" IS NOT new."location" OR old."_doc" IS NOT new."_doc" BEGIN
    INSERT INTO "_calendar_events:fts"("_calendar_events:fts", rowid, "title", "description", "location") VALUES ('delete', old."_doc", old."title", old."description", old."location");
    INSERT INTO "_calendar_events:fts"(rowid, "title", "description", "location") VALUES (new."_doc", new."title", new."description", new."location");
END;
CREATE TABLE "calendar_feeds" (
    "id" TEXT PRIMARY KEY NOT NULL,
    "calendar" TEXT NOT NULL REFERENCES "calendar_calendars"("id") ON DELETE CASCADE,
    "etag" TEXT,
    "last_error" TEXT,
    "last_sync" INTEGER CONSTRAINT "ck_calendar_feeds_last_sync" CHECK ("last_sync" BETWEEN -8640000000000000 AND 8640000000000000),
    "url" TEXT NOT NULL,
    "_version" INTEGER NOT NULL DEFAULT 1,
    "_seq" INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE UNIQUE INDEX "ix_calendar_feeds:calendar" ON "calendar_feeds" ("calendar");
CREATE INDEX "ix_calendar_feeds:_seq" ON "calendar_feeds" ("_seq");
CREATE TABLE "calendar_guests" (
    "id" TEXT PRIMARY KEY NOT NULL,
    "added_at" INTEGER CONSTRAINT "ck_calendar_guests_added_at" CHECK ("added_at" BETWEEN -8640000000000000 AND 8640000000000000),
    "answer" TEXT NOT NULL DEFAULT 'pending' CONSTRAINT "ck_calendar_guests_answer" CHECK ("answer" IN ('pending', 'accepted', 'declined', 'tentative')),
    "calendar" TEXT NOT NULL REFERENCES "calendar_calendars"("id") ON DELETE CASCADE,
    "email" TEXT NOT NULL,
    "event" TEXT NOT NULL REFERENCES "calendar_events"("id") ON DELETE CASCADE,
    "is_private" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "ck_calendar_guests_is_private" CHECK ("is_private" IN (0, 1)),
    "name" TEXT,
    "role" TEXT NOT NULL DEFAULT 'attendee' CONSTRAINT "ck_calendar_guests_role" CHECK ("role" IN ('organizer', 'attendee')),
    "user" TEXT REFERENCES "users"("id") ON DELETE SET NULL,
    "_version" INTEGER NOT NULL DEFAULT 1,
    "_seq" INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE UNIQUE INDEX "ix_calendar_guests:event,email" ON "calendar_guests" ("event", "email");
CREATE INDEX "ix_calendar_guests:user" ON "calendar_guests" ("user");
CREATE INDEX "ix_calendar_guests:email" ON "calendar_guests" ("email");
CREATE INDEX "ix_calendar_guests:calendar" ON "calendar_guests" ("calendar");
CREATE INDEX "ix_calendar_guests:_seq" ON "calendar_guests" ("_seq");
CREATE TABLE "calendar_members" (
    "id" TEXT PRIMARY KEY NOT NULL,
    "added_at" INTEGER CONSTRAINT "ck_calendar_members_added_at" CHECK ("added_at" BETWEEN -8640000000000000 AND 8640000000000000),
    "calendar" TEXT NOT NULL REFERENCES "calendar_calendars"("id") ON DELETE CASCADE,
    "color" TEXT,
    "role" TEXT NOT NULL CONSTRAINT "ck_calendar_members_role" CHECK ("role" IN ('manager', 'editor', 'viewer')),
    "user" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
    "_version" INTEGER NOT NULL DEFAULT 1,
    "_seq" INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE UNIQUE INDEX "ix_calendar_members:calendar,user" ON "calendar_members" ("calendar", "user");
CREATE INDEX "ix_calendar_members:user" ON "calendar_members" ("user");
CREATE INDEX "ix_calendar_members:_seq" ON "calendar_members" ("_seq");
-- down
-- This step loses the data of: calendar_calendars, calendar_event_reminders, calendar_events, calendar_feeds, calendar_guests, calendar_members
DROP TABLE "calendar_calendars";
DROP TABLE "calendar_event_reminders";
DROP TRIGGER "_calendar_events:fts_ad";
DROP TRIGGER "_calendar_events:fts_ai";
DROP TRIGGER "_calendar_events:fts_au";
DROP TABLE "_calendar_events:fts";
DROP TABLE "calendar_events";
DROP TABLE "calendar_feeds";
DROP TABLE "calendar_guests";
DROP TABLE "calendar_members";
