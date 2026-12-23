CREATE TABLE "tag_looks" (
	"tag_id" uuid NOT NULL,
	"entry_id" uuid NOT NULL,
	"owner_id" text NOT NULL,
	"state" text DEFAULT 'waiting' NOT NULL,
	"says" jsonb DEFAULT '[]'::jsonb NOT NULL,
	CONSTRAINT "tag_looks_tag_id_entry_id_pk" PRIMARY KEY("tag_id","entry_id"),
	CONSTRAINT "tag_looks_state_check" CHECK ("tag_looks"."state" in ('waiting', 'fits', 'yes', 'no'))
);
--> statement-breakpoint
ALTER TABLE "tags" ADD COLUMN "look_of" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "tags" ADD COLUMN "looked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tag_looks" ADD CONSTRAINT "tag_looks_tag_id_tags_id_fk" FOREIGN KEY ("tag_id") REFERENCES "public"."tags"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tag_looks" ADD CONSTRAINT "tag_looks_entry_id_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."entries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tag_looks" ADD CONSTRAINT "tag_looks_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tag_looks_entry_idx" ON "tag_looks" USING btree ("entry_id");--> statement-breakpoint
CREATE INDEX "tag_looks_waiting_idx" ON "tag_looks" USING btree ("entry_id") WHERE "tag_looks"."state" = 'waiting';