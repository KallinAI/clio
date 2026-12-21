CREATE TABLE "media" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"client_id" uuid NOT NULL,
	"note_id" uuid,
	"kind" text NOT NULL,
	"mime_type" text NOT NULL,
	"byte_size" bigint NOT NULL,
	"declared_sha256" text,
	"duration_ms" integer,
	"position" integer DEFAULT 0 NOT NULL,
	"sha256" text,
	"path" text,
	"stored_at" timestamp with time zone,
	"immich_asset_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "media_kind_check" CHECK ("media"."kind" in ('photo', 'video', 'audio')),
	CONSTRAINT "media_stored_check" CHECK (("media"."stored_at" is null and "media"."path" is null and "media"."sha256" is null) or ("media"."stored_at" is not null and "media"."path" is not null and "media"."sha256" is not null))
);
--> statement-breakpoint
CREATE TABLE "notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"client_id" uuid NOT NULL,
	"captured_at" timestamp with time zone NOT NULL,
	"timezone" text NOT NULL,
	"lat" double precision,
	"lng" double precision,
	"accuracy_m" double precision,
	"text" text,
	"transcript" text,
	"status" text DEFAULT 'inbox' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notes_status_check" CHECK ("notes"."status" in ('inbox', 'used', 'dismissed')),
	CONSTRAINT "notes_location_check" CHECK (("notes"."lat" is null) = ("notes"."lng" is null))
);
--> statement-breakpoint
ALTER TABLE "media" ADD CONSTRAINT "media_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media" ADD CONSTRAINT "media_note_id_notes_id_fk" FOREIGN KEY ("note_id") REFERENCES "public"."notes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "media_owner_client_idx" ON "media" USING btree ("owner_id","client_id");--> statement-breakpoint
CREATE INDEX "media_note_idx" ON "media" USING btree ("note_id");--> statement-breakpoint
CREATE UNIQUE INDEX "notes_owner_client_idx" ON "notes" USING btree ("owner_id","client_id");--> statement-breakpoint
CREATE INDEX "notes_owner_status_idx" ON "notes" USING btree ("owner_id","status","captured_at");