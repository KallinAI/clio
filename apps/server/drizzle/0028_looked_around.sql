ALTER TABLE "asked" DROP CONSTRAINT "asked_kind_check";--> statement-breakpoint
ALTER TABLE "days" ADD COLUMN "looked_around_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "asked" ADD CONSTRAINT "asked_kind_check" CHECK ("asked"."kind" in ('which', 'medium', 'who', 'where', 'list', 'reaction', 'same', 'photos', 'event', 'face'));