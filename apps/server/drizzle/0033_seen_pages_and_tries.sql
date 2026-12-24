ALTER TABLE "days" ADD COLUMN "look_tries" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "days" ADD COLUMN "look_next_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "shares" ADD COLUMN "seen" text;