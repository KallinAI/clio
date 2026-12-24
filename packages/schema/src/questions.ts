import { z } from "zod";
import type { EntryDTO } from "./api.ts";
import type { PhotoRef } from "./connections.ts";

/**
 * What the assistant was not sure about when it filled in an entry. The entry
 * is in the log either way: a question can wait for as long as you like, or for
 * good.
 *
 * which: a name that fits several people, places or things. medium: how you
 * were with someone. who and where: what a meal or an outing leaves out. list:
 * something you want on a list there is not. reaction: how something new was.
 * same: whether two entries of a day are about one thing. photos and event:
 * whether photos of that day, or something in your calendar, are of it. face:
 * who someone is that Immich recognizes in its photos. birthday: when
 * somebody's birthday is, or whose it is.
 */
export const ASKED_KINDS = ["which", "medium", "who", "where", "list", "reaction", "same", "photos", "event", "face", "birthday"] as const;
export type AskedKind = (typeof ASKED_KINDS)[number];

export const ASKED_STATES = ["open", "answered", "skipped"] as const;
export type AskedState = (typeof ASKED_STATES)[number];

export interface AskedDTO {
  id: string;
  kind: AskedKind;
  text: string;
  /** Answers to pick from. */
  choices: { value: string; label: string }[];
  /** It can be answered in your own words too, like "Dana and Sam". */
  typed: boolean;
  /** The day it is about. */
  date: string;
  /** Null when there is no entry it is about, as when the note only put something on a list. */
  entryId: string | null;
  noteId: string;
  /** The note it comes from, in your own words. */
  words: string;
  /** Photos in Immich it is about, to look at. */
  photos?: PhotoRef[];
}

/** Everything still open, the newest day first, with the entries it is about. */
export interface QuestionQueueDTO {
  questions: AskedDTO[];
  entries: EntryDTO[];
  /** Tags that may fit entries from before they were there, and how many: that is a yes or a no as well. Only once the assistant is through with looking. */
  older: { tag: string; entries: number }[];
}

export const askedAnswer = z.union([z.strictObject({ answer: z.string().trim().min(1).max(500) }), z.strictObject({ skip: z.literal(true) })]);
export type AskedAnswer = z.infer<typeof askedAnswer>;
