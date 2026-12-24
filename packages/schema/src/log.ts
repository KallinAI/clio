import { z } from "zod";
import type { EntryDTO, ThingSummary } from "./api.ts";
import { fullDate } from "./dates.ts";
import type { Progress, Reaction } from "./links.ts";
import type { ListDTO } from "./lists.ts";
import { THING_KINDS, type ThingKind, type WorkMedium } from "./things.ts";

/** Looking through the log: what to search for and how to narrow it down. Everything left out is not asked for. */
export const logQuery = z.object({
  /** Words to look for. All of them have to be there; the last one may be half typed. */
  q: z.string().trim().max(200).optional(),
  /** Only entries with someone, somewhere, something eaten or drunk, or a film, book, show or game in them. */
  kind: z.enum(THING_KINDS).optional(),
  tag: z.string().trim().min(1).max(60).optional(),
  year: z.coerce.number().int().min(1).max(9999).optional(),
  /** Only what was on these days or between them. What is known only by its month or year counts when all of that is. */
  from: fullDate.optional(),
  to: fullDate.optional(),
  /** How many entries to skip, for the next page. */
  offset: z.coerce.number().int().min(0).max(100_000).optional(),
});
export type LogQuery = z.infer<typeof logQuery>;

/** The entries that name somebody without your having had to do with them that day: how many, and the last one. */
export interface MentionsDTO {
  times: number;
  /** At the precision it is known. Null when no entry says when it was. */
  last: { entryId: string; date: string } | null;
}

/** Someone or something in the log, with the last time that counts: seen in person, been there, eaten, watched. */
export interface ThingHit extends ThingSummary {
  /** For a dish: the place it belongs to. */
  place: ThingSummary | null;
  /** At the precision it is known. Null when there was no such time. */
  last: { entryId: string; date: string } | null;
  times: number;
  /** For a person who only comes up, like the author of a book. */
  mentioned?: MentionsDTO;
  /** How you last found it, when you said. */
  reaction: Reaction | null;
  /** For a work: how far you got the last time, when you said. */
  progress: Progress | null;
  /** For a work: the picture of its cover, see `coverRef`. */
  cover: string | null;
  medium: WorkMedium | null;
  /** The lists it is on. `done` when it is ticked off there. */
  lists: { id: string; name: string; done: boolean }[];
}

/** Words found in a quick note or in what you told about a day, when no entry of that day says them. */
export interface TextHit {
  /** The day to open. */
  date: string;
  from: "note" | "day";
  /** The part around them, cut where the words found start and end. */
  parts: { text: string; found: boolean }[];
}

export interface LogDTO {
  /** The names that fit. Without words to look for: everything of the kind asked for, the most recent first. */
  things: ThingHit[];
  /** Your lists that go by the words. */
  lists: ListDTO[];
  entries: EntryDTO[];
  /** Only when there are words to look for. */
  texts: TextHit[];
  /** There are more entries after these. */
  more: boolean;
}

/** How many entries can be picked, to put a tag on all of them or to share them. */
export const MOST_PICKED = 1000;

/** Every entry that fits, to pick all of them: also those the page has not loaded yet. */
export interface LogAllDTO {
  entries: Pick<EntryDTO, "id" | "date">[];
  /** There are more than can be picked. */
  more: boolean;
}

/** What the log can be narrowed down by. */
export interface LogFiltersDTO {
  /** How many there are of each. */
  kinds: Record<ThingKind, number>;
  /** The most used first. */
  tags: { name: string; count: number }[];
  /** The newest first. */
  years: number[];
  /** An assistant is set up, so questions in plain language can be asked. */
  asks: boolean;
}
