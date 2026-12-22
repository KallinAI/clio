CREATE TABLE "connector_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"connector" text NOT NULL,
	"secret" text NOT NULL,
	"name" text,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "connector_accounts_connector_check" CHECK ("connector_accounts"."connector" in ('immich'))
);
--> statement-breakpoint
CREATE TABLE "entry_photos" (
	"entry_id" uuid NOT NULL,
	"immich_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"taken_at" timestamp with time zone NOT NULL,
	"lat" double precision,
	"lng" double precision,
	CONSTRAINT "entry_photos_entry_id_immich_id_pk" PRIMARY KEY("entry_id","immich_id"),
	CONSTRAINT "entry_photos_kind_check" CHECK ("entry_photos"."kind" in ('photo', 'video')),
	CONSTRAINT "entry_photos_location_check" CHECK (("entry_photos"."lat" is null) = ("entry_photos"."lng" is null))
);
--> statement-breakpoint
ALTER TABLE "connector_accounts" ADD CONSTRAINT "connector_accounts_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entry_photos" ADD CONSTRAINT "entry_photos_entry_id_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."entries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "connector_accounts_one_immich_idx" ON "connector_accounts" USING btree ("owner_id") WHERE "connector_accounts"."connector" = 'immich';--> statement-breakpoint
CREATE INDEX "entry_photos_photo_idx" ON "entry_photos" USING btree ("immich_id");