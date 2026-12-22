-- So that "cafe" finds "Café". Comes with Postgres, and the owner of a database may switch it on.
CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA public;--> statement-breakpoint
-- The words of a text: in all their forms, so that "hiked" finds "hiking", and as they are written.
CREATE FUNCTION log_words(said text) RETURNS tsvector LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT to_tsvector('pg_catalog.english', public.unaccent('public.unaccent', coalesce(said, '')))
      || to_tsvector('pg_catalog.simple', public.unaccent('public.unaccent', coalesce(said, '')))
$$;--> statement-breakpoint
CREATE INDEX "days_words_idx" ON "days" USING gin (log_words("journal"));--> statement-breakpoint
CREATE INDEX "entries_words_idx" ON "entries" USING gin (log_words(coalesce("title", '') || ' ' || coalesce("body", '')));--> statement-breakpoint
CREATE INDEX "media_words_idx" ON "media" USING gin (log_words("transcript"));--> statement-breakpoint
CREATE INDEX "notes_words_idx" ON "notes" USING gin (log_words("text"));