CREATE TABLE "tag_details" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tag_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"position" integer NOT NULL,
	CONSTRAINT "tag_details_kind_check" CHECK ("tag_details"."kind" in ('words', 'person', 'place', 'work', 'dish'))
);
--> statement-breakpoint
CREATE TABLE "tagging_values" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tag_id" uuid NOT NULL,
	"target_type" text NOT NULL,
	"target_id" uuid NOT NULL,
	"detail_id" uuid NOT NULL,
	"thing_id" uuid,
	"words" text,
	"position" integer NOT NULL,
	CONSTRAINT "tagging_values_what_check" CHECK (("tagging_values"."thing_id" is null) <> ("tagging_values"."words" is null))
);
--> statement-breakpoint
DROP INDEX "tags_owner_name_idx";--> statement-breakpoint
ALTER TABLE "lists" ADD COLUMN "tag_id" uuid;--> statement-breakpoint
ALTER TABLE "tag_details" ADD CONSTRAINT "tag_details_tag_id_tags_id_fk" FOREIGN KEY ("tag_id") REFERENCES "public"."tags"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tagging_values" ADD CONSTRAINT "tagging_values_detail_id_tag_details_id_fk" FOREIGN KEY ("detail_id") REFERENCES "public"."tag_details"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tagging_values" ADD CONSTRAINT "tagging_values_thing_id_things_id_fk" FOREIGN KEY ("thing_id") REFERENCES "public"."things"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tagging_values" ADD CONSTRAINT "tagging_values_tagging_fk" FOREIGN KEY ("tag_id","target_type","target_id") REFERENCES "public"."taggings"("tag_id","target_type","target_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "tag_details_name_idx" ON "tag_details" USING btree ("tag_id",lower("name"));--> statement-breakpoint
CREATE INDEX "tagging_values_target_idx" ON "tagging_values" USING btree ("target_type","target_id");--> statement-breakpoint
CREATE INDEX "tagging_values_thing_idx" ON "tagging_values" USING btree ("thing_id");--> statement-breakpoint
ALTER TABLE "lists" ADD CONSTRAINT "lists_tag_id_tags_id_fk" FOREIGN KEY ("tag_id") REFERENCES "public"."tags"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- "Gift" and "gift" are one tag from now on. The one used most keeps its spelling.
WITH "same" AS (
	SELECT t."id", first_value(t."id") OVER (PARTITION BY t."owner_id", lower(t."name") ORDER BY (SELECT count(*) FROM "taggings" AS g WHERE g."tag_id" = t."id") DESC, t."id") AS "keep"
	FROM "tags" AS t
), "moved" AS (
	INSERT INTO "taggings" ("tag_id", "target_type", "target_id")
	SELECT s."keep", g."target_type", g."target_id" FROM "taggings" AS g JOIN "same" AS s ON s."id" = g."tag_id" WHERE s."id" <> s."keep"
	ON CONFLICT DO NOTHING
)
DELETE FROM "tags" AS t USING "same" AS s WHERE t."id" = s."id" AND s."id" <> s."keep";--> statement-breakpoint
CREATE UNIQUE INDEX "tags_owner_name_idx" ON "tags" USING btree ("owner_id",lower("name"));--> statement-breakpoint
-- Tags that are there already get the details a new one starts with.
INSERT INTO "tag_details" ("tag_id", "name", "kind", "position")
SELECT t."id", d."name", d."kind", d."position" FROM "tags" AS t JOIN (VALUES
	('gift', 'What it is', 'words', 0),
	('gift', 'From', 'person', 1),
	('gift', 'To', 'person', 2),
	('gift', 'Occasion', 'words', 3),
	('car', 'What was done', 'words', 0),
	('car', 'Cost', 'words', 1),
	('concert', 'Who played', 'words', 0),
	('concert', 'Seats', 'words', 1)
) AS d("tag", "name", "kind", "position") ON lower(t."name") = d."tag";--> statement-breakpoint
ALTER TABLE "lists" ADD CONSTRAINT "lists_tag_check" CHECK ("lists"."tag_id" is null or not ("lists"."ranked" or "lists"."ticks_off"));