ALTER TABLE "media" ADD COLUMN "transcript_state" text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "media" ADD COLUMN "transcript" text;--> statement-breakpoint
ALTER TABLE "media" ADD COLUMN "transcript_attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "media" ADD COLUMN "transcript_next_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "media" ADD COLUMN "transcript_error" text;--> statement-breakpoint
ALTER TABLE "media" ADD COLUMN "transcript_model" text;--> statement-breakpoint
ALTER TABLE "media" ADD COLUMN "transcribed_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "media_transcript_waiting_idx" ON "media" USING btree ("transcript_next_at") WHERE "media"."transcript_state" = 'waiting';--> statement-breakpoint
ALTER TABLE "notes" DROP COLUMN "transcript";--> statement-breakpoint
ALTER TABLE "media" ADD CONSTRAINT "media_transcript_state_check" CHECK ("media"."transcript_state" in ('none', 'waiting', 'done', 'failed'));--> statement-breakpoint
-- Recordings stored before this change get in line too.
UPDATE "media" SET "transcript_state" = 'waiting' WHERE "kind" = 'audio' AND "stored_at" IS NOT NULL;
