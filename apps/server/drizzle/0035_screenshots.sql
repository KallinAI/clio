ALTER TABLE "entry_photos" DROP CONSTRAINT "entry_photos_kind_check";--> statement-breakpoint
ALTER TABLE "media" ADD COLUMN "is_screenshot" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "entry_photos" ADD CONSTRAINT "entry_photos_kind_check" CHECK ("entry_photos"."kind" in ('photo', 'video', 'screenshot'));