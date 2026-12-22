ALTER TABLE "entries" DROP CONSTRAINT "entries_precision_check";--> statement-breakpoint
DROP INDEX "entries_owner_day_idx";--> statement-breakpoint
ALTER TABLE "entries" ALTER COLUMN "day" DROP NOT NULL;--> statement-breakpoint
CREATE INDEX "entries_owner_day_idx" ON "entries" USING btree ("owner_id","day" DESC NULLS LAST);--> statement-breakpoint
ALTER TABLE "entries" ADD CONSTRAINT "entries_day_check" CHECK (("entries"."day" is null) = ("entries"."date_precision" = 'unknown'));--> statement-breakpoint
ALTER TABLE "entries" ADD CONSTRAINT "entries_precision_check" CHECK ("entries"."date_precision" in ('day', 'month', 'year', 'unknown'));--> statement-breakpoint
-- Books that came from Goodreads as read, without a date, went on a list, because an entry had to say when. Now each of
-- them becomes an entry as well, with what is on that list about it, as part of the same import. The list stays.
-- What the file said for it is left open, so the same file coming in again is no conflict.
WITH "books" AS (
	SELECT DISTINCT ON (i."id") gen_random_uuid() AS "entry_id", r."batch_id", r."owner_id", r."source",
		'read:' || split_part(r."source_id"::jsonb ->> 1, ':', 2) AS "source_id", t."id" AS "thing_id", t."name", i."note", i."reaction"
	FROM "import_records" r
	JOIN "list_items" i ON i."id" = r."target_id"
	JOIN "things" t ON t."id" = i."thing_id"
	WHERE r."type" = 'item' AND r."source" = 'goodreads' AND r."source_id" LIKE '["shelf:read",%'
		AND NOT EXISTS (
			SELECT 1 FROM "entry_links" l JOIN "entries" e ON e."id" = l."entry_id"
			WHERE l."thing_id" = t."id" AND l."role" = 'read' AND e."status" = 'confirmed' AND coalesce(l."detail" ->> 'progress', '') NOT IN ('started', 'continued')
		)
	ORDER BY i."id", r."made" DESC, r."source_id"
), "made" AS (
	INSERT INTO "entries" ("id", "owner_id", "day", "date_precision", "title", "body", "source", "source_id", "import_batch_id")
	SELECT "entry_id", "owner_id", NULL, 'unknown', 'Read ' || "name", nullif("note", ''), "source", "source_id", "batch_id" FROM "books"
), "linked" AS (
	INSERT INTO "entry_links" ("entry_id", "thing_id", "role", "detail", "position")
	SELECT "entry_id", "thing_id", 'read', jsonb_strip_nulls(jsonb_build_object('progress', 'finished', 'reaction', "reaction")), 0 FROM "books"
), "kept" AS (
	INSERT INTO "import_records" ("batch_id", "owner_id", "source", "type", "source_id", "target_id", "made")
	SELECT "batch_id", "owner_id", "source", 'entry', "source_id", "entry_id", true FROM "books"
)
UPDATE "import_batches" b SET "counts" = jsonb_set(b."counts", '{inserted,entries}', to_jsonb((b."counts" #>> '{inserted,entries}')::int + its."count"))
FROM (SELECT "batch_id", count(*)::int AS "count" FROM "books" GROUP BY "batch_id") its
WHERE its."batch_id" = b."id";
