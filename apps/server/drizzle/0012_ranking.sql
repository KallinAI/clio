CREATE TABLE "comparisons" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"list_id" uuid NOT NULL,
	"winner_id" uuid NOT NULL,
	"loser_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "comparisons_two_check" CHECK ("comparisons"."winner_id" <> "comparisons"."loser_id")
);
--> statement-breakpoint
ALTER TABLE "list_items" ADD COLUMN "reaction" text;--> statement-breakpoint
ALTER TABLE "list_items" ADD COLUMN "provisional" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "list_items" ADD COLUMN "placed_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "lists" ADD COLUMN "leave_out" uuid[] DEFAULT '{}'::uuid[] NOT NULL;--> statement-breakpoint
ALTER TABLE "comparisons" ADD CONSTRAINT "comparisons_list_id_lists_id_fk" FOREIGN KEY ("list_id") REFERENCES "public"."lists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comparisons" ADD CONSTRAINT "comparisons_winner_id_things_id_fk" FOREIGN KEY ("winner_id") REFERENCES "public"."things"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comparisons" ADD CONSTRAINT "comparisons_loser_id_things_id_fk" FOREIGN KEY ("loser_id") REFERENCES "public"."things"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "comparisons_pair_idx" ON "comparisons" USING btree ("list_id",least("winner_id", "loser_id"),greatest("winner_id", "loser_id"));--> statement-breakpoint
ALTER TABLE "list_items" ADD CONSTRAINT "list_items_reaction_check" CHECK ("list_items"."reaction" in ('loved', 'liked', 'fine', 'disliked'));