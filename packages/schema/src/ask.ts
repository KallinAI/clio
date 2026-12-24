import { z } from "zod";
import type { EntryDTO, ThingSummary } from "./api.ts";
import { PROGRESS, type Reaction, REACTIONS } from "./links.ts";
import type { ListDTO, ListItemDTO } from "./lists.ts";
import type { ThingHit } from "./log.ts";
import type { TagDetailDTO, TaggedDTO } from "./tags.ts";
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

/** Something on one of your lists that a question is about. */
export interface FoundOnList {
  listId: string;
  /** Its place on a ranked list, counted from one. */
  rank: number | null;
  item: ListItemDTO;
}

/** The answer to a question about your lists. */
export interface FromLists {
  /**
   * What it wants to know: what is on them, whether something is, which of them
   * it is on, when it got there or was ticked off, or who suggested it.
   */
  after: "what" | "whether" | "where" | "when" | "who";
  /** The lists that were looked through. */
  lists: ListDTO[];
  /** What the question calls a list that there is none of. */
  missing: string | null;
  /** It is about what somebody suggested. */
  by: boolean;
  /** Only what is done, or only what is left. Null when it does not say. */
  done: boolean | null;
  /** Only the first so many. */
  top: number | null;
  /** Words in the question that nothing on these lists says. What was found is without them. */
  unsaid: string[];
  /**
   * What fits, list by list, each in its own order. A question about when things
   * were added or ticked off has the latest first. As many as are worth showing.
   */
  found: FoundOnList[];
  /** How many fit in all. */
  total: number;
}

/** The answer to a question about what a tag says more about, such as who a gift is from. */
export interface FromTag {
  tag: string;
  /** What entries say for a detail, when that was, whether it was, how often, or all of them. */
  after: "what" | "when" | "whether" | "count" | "all";
  /** The detail that is the answer, for "what". */
  wanted: string | null;
  /** Only the latest one was asked for, or the first. */
  only: "last" | "first" | null;
  /** The details the tag has, in their order. */
  details: TagDetailDTO[];
  /** What the question says for them, and "me" or "us" for whoever asks. */
  known: { detail: string; said: string }[];
  /** What else was looked for, which no detail is for: where it was, or a word in it. */
  besides: string[];
  /** Words in the question that no entry with the tag says. What was found is without them. */
  unsaid: string[];
  /** The entries that fit, newest first. As many as are worth showing. */
  found: TaggedDTO[];
  /** How many fit in all. */
  total: number;
  /** How many things those tell of. An entry can be about several presents, and each has what goes with it. */
  lines: number;
}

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
  /** Set for a question about your lists. The answer rests on these then, and not on entries. `things` has them too, for an app that does not know this. */
  fromLists?: FromLists;
  /** Set for a question about the details of a tag. `entries` has the same ones, for an app that does not know this. */
  fromTag?: FromTag;
}
