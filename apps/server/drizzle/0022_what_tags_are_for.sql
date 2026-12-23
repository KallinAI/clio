ALTER TABLE "tags" ADD COLUMN "about" text;--> statement-breakpoint
ALTER TABLE "tags" ADD COLUMN "by_hand" boolean DEFAULT false NOT NULL;