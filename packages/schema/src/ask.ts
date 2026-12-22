import { z } from "zod";
import type { EntryDTO, ThingSummary } from "./api.ts";
import { PROGRESS, type Reaction, REACTIONS } from "./links.ts";
import type { ThingHit } from "./log.ts";
import { THING_KINDS, WORK_MEDIA } from "./things.ts";

/**
 * Asking the log a question in plain language. A model reads the question and
 * says what to look for, in the shape below. The database finds the answer.
 */

/** When it last or first happened, how often, or what there was. */
export const WANTED = ["last", "first", "count", "list"] as const;
/** What the answer is made of: entries, or the people, places, dishes or works in them. */
export const SHOWN = ["entries", "people", "places", "dishes", "works"] as const;
/** What you did, as the question puts it. "had" is eaten or drunk. A small model fills in anything rather than nothing, so there is a word for that too. */
export const DEEDS = [
  "saw", "talked", "called", "video_called", "messaged", "had", "ate", "drank", "watched", "read", "listened", "played", "went", "anything",
] as const;
export type Deed = (typeof DEEDS)[number];

export const askedName = z.object({
  /** As the question has it. */
  name: z.string(),
  kind: z.enum(THING_KINDS),
});
export type AskedName = z.infer<typeof askedName>;

/** Every field is always there, null or empty when the question says nothing about it, because that is what the model services can hold a reply to. */
export const askedReading = z.object({
  want: z.enum(WANTED),
  show: z.enum(SHOWN),
  did: z.enum(DEEDS),
  names: z.array(askedName),
  workMedium: z.enum(WORK_MEDIA).nullable(),
  reaction: z.enum(REACTIONS).nullable(),
  progress: z.enum(PROGRESS).nullable(),
  /** The first and last day it asks about, as YYYY-MM-DD. */
  from: z.string().nullable(),
  to: z.string().nullable(),
  /** Anything else to look for in the words of an entry. */
  words: z.array(z.string()),
});
export type AskedReading = z.infer<typeof askedReading>;

export const askRequest = z.strictObject({
  question: z.string().trim().min(1).max(300),
  /** The date where you are, for "last week" and the like. */
  today: z.iso.date(),
});
export type AskRequest = z.infer<typeof askRequest>;

/** The answer in short. The entries and names that come with it are what it rests on. */
export type InShort =
  /** Nothing in the log fits. */
  | { type: "nothing" }
  /** When it last or first happened, at the precision it is known. */
  | { type: "when"; date: string }
  /** The last or first of a kind: whoever or whatever that entry has. */
  | { type: "which"; things: ThingSummary[]; date: string }
  | { type: "count"; count: number }
  /** How you last found it. Null when you never said. */
  | { type: "how"; reaction: Reaction | null }
  /** What was found is the answer. */
  | { type: "found" };

export interface AnswerDTO {
  inShort: InShort;
  /** How the question was understood, so that a wrong reading shows. */
  asked: Omit<AskedReading, "names" | "words"> & {
    /** The names in it with whoever or whatever in your log goes by them. With nobody, the entries were searched for its words. */
    names: { name: string; things: ThingSummary[] }[];
    /** Other words that were looked for. */
    words: string[];
    /** They asked for the best ones, so the ones you liked most come first. */
    best: boolean;
  };
  /** The entries that fit, as many as are worth showing: the most recent first, or for the first time the earliest first. */
  entries: EntryDTO[];
  /** How many fit in all. */
  total: number;
  /**
   * The people, places, dishes or works the question is about, each with its
   * last time among the entries that fit. For a question about entries: those
   * that share a name in it, when there are several.
   */
  things: ThingHit[];
  /** How many of those there are in all. */
  thingTotal: number;
}
