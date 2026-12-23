CREATE TABLE "shares" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" text NOT NULL,
	"of" jsonb NOT NULL,
	"choices" jsonb NOT NULL,
	"token" text,
	"published_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"entries" integer DEFAULT 0 NOT NULL,
	"photos" integer DEFAULT 0 NOT NULL,
	"left_out" integer DEFAULT 0 NOT NULL,
	"making_since" timestamp with time zone,
	"problem" text,
	"ended" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shares_ended_check" CHECK ("shares"."ended" in ('stopped', 'over', 'gone')),
	CONSTRAINT "shares_up_check" CHECK ("shares"."token" is null or ("shares"."published_at" is not null and "shares"."ended" is null))
);
--> statement-breakpoint
ALTER TABLE "shares" ADD CONSTRAINT "shares_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "shares_owner_idx" ON "shares" USING btree ("owner_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "shares_token_idx" ON "shares" USING btree ("token");