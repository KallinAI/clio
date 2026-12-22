ALTER TABLE "import_records" DROP CONSTRAINT "import_records_type_check";--> statement-breakpoint
ALTER TABLE "days" ADD COLUMN "id" uuid DEFAULT gen_random_uuid() NOT NULL;--> statement-breakpoint
ALTER TABLE "days" ADD CONSTRAINT "days_id_unique" UNIQUE("id");--> statement-breakpoint
ALTER TABLE "import_records" ADD CONSTRAINT "import_records_type_check" CHECK ("import_records"."type" in ('thing', 'entry', 'list', 'item', 'day'));