CREATE TABLE "photo_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"state" text DEFAULT 'waiting' NOT NULL,
	"position" integer NOT NULL,
	"day" date NOT NULL,
	"starts_local" text NOT NULL,
	"ends_local" text NOT NULL,
	"set" text NOT NULL,
	"album" text,
	"town" jsonb,
	"spot" jsonb,
	"people" jsonb NOT NULL,
	"photos" jsonb NOT NULL,
	"lead" uuid NOT NULL,
	"photo_ids" uuid[] NOT NULL,
	"videos" integer DEFAULT 0 NOT NULL,
	"later_at" timestamp with time zone,
	"note_id" uuid,
	"shown" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "photo_groups_state_check" CHECK ("photo_groups"."state" in ('waiting', 'done', 'skipped'))
);
--> statement-breakpoint
ALTER TABLE "photo_groups" ADD CONSTRAINT "photo_groups_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "photo_groups" ADD CONSTRAINT "photo_groups_note_id_notes_id_fk" FOREIGN KEY ("note_id") REFERENCES "public"."notes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "photo_groups_waiting_idx" ON "photo_groups" USING btree ("owner_id","position") WHERE "photo_groups"."state" = 'waiting';--> statement-breakpoint
CREATE INDEX "photo_groups_owner_set_idx" ON "photo_groups" USING btree ("owner_id","set");--> statement-breakpoint
CREATE UNIQUE INDEX "photo_groups_note_idx" ON "photo_groups" USING btree ("note_id") WHERE "photo_groups"."note_id" is not null;