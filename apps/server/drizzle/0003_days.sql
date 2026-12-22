CREATE TABLE "days" (
	"owner_id" text NOT NULL,
	"day" date NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "days_owner_id_day_pk" PRIMARY KEY("owner_id","day"),
	CONSTRAINT "days_status_check" CHECK ("days"."status" in ('open', 'reviewed', 'skipped', 'reopened'))
);
--> statement-breakpoint
CREATE TABLE "entry_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entry_id" uuid NOT NULL,
	"note_id" uuid,
	"media_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "entry_sources_one_source" CHECK (num_nonnulls("entry_sources"."note_id", "entry_sources"."media_id") = 1)
);
--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN "day" date;--> statement-breakpoint
-- Notes that already exist get the date it was where they were captured.
-- A timezone name this database does not know falls back to UTC instead of stopping the upgrade.
DO $$
DECLARE
	n record;
BEGIN
	FOR n IN SELECT "id", "captured_at", "timezone" FROM "notes" LOOP
		BEGIN
			UPDATE "notes" SET "day" = (n."captured_at" AT TIME ZONE n."timezone")::date WHERE "id" = n."id";
		EXCEPTION WHEN OTHERS THEN
			UPDATE "notes" SET "day" = (n."captured_at" AT TIME ZONE 'UTC')::date WHERE "id" = n."id";
		END;
	END LOOP;
END $$;--> statement-breakpoint
ALTER TABLE "notes" ALTER COLUMN "day" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "days" ADD CONSTRAINT "days_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entry_sources" ADD CONSTRAINT "entry_sources_entry_id_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."entries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entry_sources" ADD CONSTRAINT "entry_sources_note_id_notes_id_fk" FOREIGN KEY ("note_id") REFERENCES "public"."notes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entry_sources" ADD CONSTRAINT "entry_sources_media_id_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "entry_sources_entry_note_idx" ON "entry_sources" USING btree ("entry_id","note_id") WHERE "entry_sources"."note_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "entry_sources_entry_media_idx" ON "entry_sources" USING btree ("entry_id","media_id") WHERE "entry_sources"."media_id" is not null;--> statement-breakpoint
CREATE INDEX "entry_sources_note_idx" ON "entry_sources" USING btree ("note_id");--> statement-breakpoint
CREATE INDEX "entry_sources_media_idx" ON "entry_sources" USING btree ("media_id");--> statement-breakpoint
CREATE INDEX "notes_owner_day_idx" ON "notes" USING btree ("owner_id","day");