CREATE TABLE "day_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"day" date NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"provider" text NOT NULL,
	"model" text,
	"compact" boolean DEFAULT false NOT NULL,
	"journal" text DEFAULT '' NOT NULL,
	"note_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"extraction" jsonb,
	"questions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"resolutions" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"enough" boolean DEFAULT false NOT NULL,
	"transcript" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"error" text,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "day_sessions_status_check" CHECK ("day_sessions"."status" in ('running', 'done', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "proposals" (
	"id" uuid PRIMARY KEY NOT NULL,
	"session_id" uuid NOT NULL,
	"owner_id" text NOT NULL,
	"position" integer NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "proposals_status_check" CHECK ("proposals"."status" in ('open', 'accepted', 'rejected'))
);
--> statement-breakpoint
ALTER TABLE "days" ADD COLUMN "journal" text;--> statement-breakpoint
ALTER TABLE "day_sessions" ADD CONSTRAINT "day_sessions_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_session_id_day_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."day_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "day_sessions_owner_day_idx" ON "day_sessions" USING btree ("owner_id","day","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "proposals_session_position_idx" ON "proposals" USING btree ("session_id","position");