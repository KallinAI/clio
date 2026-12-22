CREATE TABLE "list_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"list_id" uuid NOT NULL,
	"thing_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"note" text,
	"suggested_by" uuid,
	"done_on" date,
	"done_precision" text,
	"done_entry_id" uuid,
	"not_by" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "list_items_done_check" CHECK (("list_items"."done_on" is null) = ("list_items"."done_precision" is null) and ("list_items"."done_entry_id" is null or "list_items"."done_on" is not null)),
	CONSTRAINT "list_items_precision_check" CHECK ("list_items"."done_precision" in ('day', 'month', 'year'))
);
--> statement-breakpoint
CREATE TABLE "lists" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"ranked" boolean DEFAULT false NOT NULL,
	"ticks_off" boolean DEFAULT false NOT NULL,
	"suggests" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "list_items" ADD CONSTRAINT "list_items_list_id_lists_id_fk" FOREIGN KEY ("list_id") REFERENCES "public"."lists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "list_items" ADD CONSTRAINT "list_items_thing_id_things_id_fk" FOREIGN KEY ("thing_id") REFERENCES "public"."things"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "list_items" ADD CONSTRAINT "list_items_suggested_by_things_id_fk" FOREIGN KEY ("suggested_by") REFERENCES "public"."things"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "list_items" ADD CONSTRAINT "list_items_done_entry_id_entries_id_fk" FOREIGN KEY ("done_entry_id") REFERENCES "public"."entries"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lists" ADD CONSTRAINT "lists_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "list_items_once_idx" ON "list_items" USING btree ("list_id","thing_id");--> statement-breakpoint
CREATE INDEX "list_items_thing_idx" ON "list_items" USING btree ("thing_id");--> statement-breakpoint
CREATE INDEX "list_items_done_entry_idx" ON "list_items" USING btree ("done_entry_id");--> statement-breakpoint
CREATE UNIQUE INDEX "lists_owner_name_idx" ON "lists" USING btree ("owner_id",lower("name"));