DROP INDEX "days_words_idx";--> statement-breakpoint
DROP INDEX "entries_words_idx";--> statement-breakpoint
DROP INDEX "media_words_idx";--> statement-breakpoint
DROP INDEX "notes_words_idx";--> statement-breakpoint
CREATE INDEX "days_words_idx" ON "days" USING gin (log_words("journal")) WITH (fastupdate=false);--> statement-breakpoint
CREATE INDEX "entries_words_idx" ON "entries" USING gin (log_words(coalesce("title", '') || ' ' || coalesce("body", ''))) WITH (fastupdate=false);--> statement-breakpoint
CREATE INDEX "media_words_idx" ON "media" USING gin (log_words("transcript")) WITH (fastupdate=false);--> statement-breakpoint
CREATE INDEX "notes_words_idx" ON "notes" USING gin (log_words("text")) WITH (fastupdate=false);--> statement-breakpoint
-- A new index comes without the statistics Postgres plans by. Without them a search for a rare word goes through every row.
ANALYZE "entries", "notes", "media", "days";
