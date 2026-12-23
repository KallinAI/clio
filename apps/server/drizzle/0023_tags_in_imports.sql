ALTER TABLE "import_records" DROP CONSTRAINT "import_records_type_check";--> statement-breakpoint
ALTER TABLE "tags" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "tags" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "import_records" ADD CONSTRAINT "import_records_type_check" CHECK ("import_records"."type" in ('thing', 'entry', 'list', 'item', 'day', 'tag'));