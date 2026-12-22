CREATE TABLE "entry_events" (
	"entry_id" uuid NOT NULL,
	"event_id" text NOT NULL,
	"title" text NOT NULL,
	"starts_at" timestamp with time zone,
	CONSTRAINT "entry_events_entry_id_event_id_pk" PRIMARY KEY("entry_id","event_id")
);
--> statement-breakpoint
ALTER TABLE "connector_accounts" DROP CONSTRAINT "connector_accounts_connector_check";--> statement-breakpoint
ALTER TABLE "entry_events" ADD CONSTRAINT "entry_events_entry_id_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."entries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "entry_events_event_idx" ON "entry_events" USING btree ("event_id");--> statement-breakpoint
ALTER TABLE "connector_accounts" ADD CONSTRAINT "connector_accounts_connector_check" CHECK ("connector_accounts"."connector" in ('immich', 'calendar'));