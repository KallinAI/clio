CREATE TABLE "asked" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"note_id" uuid NOT NULL,
	"entry_id" uuid,
	"kind" text NOT NULL,
	"text" text NOT NULL,
	"choices" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"about" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"state" text DEFAULT 'open' NOT NULL,
	"answer" text,
	"made" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "asked_kind_check" CHECK ("asked"."kind" in ('which', 'medium', 'who', 'where', 'list', 'reaction')),
	CONSTRAINT "asked_state_check" CHECK ("asked"."state" in ('open', 'answered', 'skipped'))
);
--> statement-breakpoint
ALTER TABLE "entries" ADD COLUMN "clio_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN "read_state" text DEFAULT 'off' NOT NULL;--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN "read_attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN "read_next_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN "read_error" text;--> statement-breakpoint
ALTER TABLE "asked" ADD CONSTRAINT "asked_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asked" ADD CONSTRAINT "asked_note_id_notes_id_fk" FOREIGN KEY ("note_id") REFERENCES "public"."notes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "asked" ADD CONSTRAINT "asked_entry_id_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."entries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "asked_open_idx" ON "asked" USING btree ("owner_id") WHERE "asked"."state" = 'open';--> statement-breakpoint
CREATE INDEX "asked_note_idx" ON "asked" USING btree ("note_id");--> statement-breakpoint
CREATE INDEX "asked_entry_idx" ON "asked" USING btree ("entry_id");--> statement-breakpoint
CREATE INDEX "notes_waiting_idx" ON "notes" USING btree ("read_next_at") WHERE "notes"."read_state" = 'waiting';--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_read_state_check" CHECK ("notes"."read_state" in ('waiting', 'done', 'failed', 'off'));