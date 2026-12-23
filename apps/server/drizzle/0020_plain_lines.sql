ALTER TABLE "list_items" ALTER COLUMN "thing_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "list_items" ADD COLUMN "line" text;--> statement-breakpoint
ALTER TABLE "lists" ADD COLUMN "note_id" uuid;--> statement-breakpoint
ALTER TABLE "lists" ADD CONSTRAINT "lists_note_id_notes_id_fk" FOREIGN KEY ("note_id") REFERENCES "public"."notes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "list_items_line_idx" ON "list_items" USING btree ("list_id",lower("line"));--> statement-breakpoint
ALTER TABLE "list_items" ADD CONSTRAINT "list_items_what_check" CHECK (("list_items"."thing_id" is null) <> ("list_items"."line" is null));