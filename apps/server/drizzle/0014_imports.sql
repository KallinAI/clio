CREATE TABLE "import_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"batch_id" uuid NOT NULL,
	"owner_id" text NOT NULL,
	"source" text NOT NULL,
	"type" text NOT NULL,
	"source_id" text NOT NULL,
	"record" jsonb,
	"target_id" uuid NOT NULL,
	"made" boolean NOT NULL,
	CONSTRAINT "import_records_type_check" CHECK ("import_records"."type" in ('thing', 'entry', 'list', 'item'))
);
--> statement-breakpoint
ALTER TABLE "import_batches" ALTER COLUMN "counts" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "import_batches" ADD COLUMN "undone_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "list_items" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "import_records" ADD CONSTRAINT "import_records_batch_id_import_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."import_batches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_records" ADD CONSTRAINT "import_records_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "import_records_identity_idx" ON "import_records" USING btree ("owner_id","source","type","source_id");--> statement-breakpoint
CREATE INDEX "import_records_batch_idx" ON "import_records" USING btree ("batch_id");--> statement-breakpoint
-- What was imported before this was kept. What the file said then is not known.
INSERT INTO "import_records" ("batch_id", "owner_id", "source", "type", "source_id", "target_id", "made")
SELECT "import_batch_id", "owner_id", "source", 'thing', "source_id", "id", true FROM "things" WHERE "import_batch_id" IS NOT NULL AND "source_id" IS NOT NULL
UNION ALL
SELECT "import_batch_id", "owner_id", "source", 'entry', "source_id", "id", true FROM "entries" WHERE "import_batch_id" IS NOT NULL AND "source_id" IS NOT NULL;--> statement-breakpoint
UPDATE "import_batches" SET "counts" = jsonb_build_object(
	'inserted', jsonb_build_object('things', coalesce("counts" -> 'thingsInserted', '0'), 'entries', coalesce("counts" -> 'entriesInserted', '0'), 'lists', 0, 'items', 0),
	'skipped', jsonb_build_object('things', coalesce("counts" -> 'thingsSkipped', '0'), 'entries', coalesce("counts" -> 'entriesSkipped', '0'), 'lists', 0, 'items', 0),
	'matched', jsonb_build_object('things', coalesce("counts" -> 'thingsMatched', '0')));
