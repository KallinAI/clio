ALTER TABLE "asked" DROP CONSTRAINT "asked_kind_check";--> statement-breakpoint
ALTER TABLE "days" ADD COLUMN "gone_over_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN "read_version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "notes" ADD COLUMN "alone" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "asked" ADD CONSTRAINT "asked_kind_check" CHECK ("asked"."kind" in ('which', 'medium', 'who', 'where', 'list', 'reaction', 'same'));--> statement-breakpoint
-- Notes that were filled in already were read with the first version of the reading.
UPDATE "notes" SET "read_version" = 1 WHERE "read_state" = 'done';