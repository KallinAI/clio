import { z } from "zod";
import type { ListSave, ListSuggests } from "./lists.ts";
import { type LinkDetail, type LinkRole, linkRole, PROGRESS, REACTIONS } from "./links.ts";
import { THING_KINDS, type ThingKind, thingKind, WORK_MEDIA } from "./things.ts";

/** The most a narration can hold. Far more than anyone types about one day. */
export const MAX_JOURNAL_LENGTH = 100_000;

// ---------------------------------------------------------------------------
// What a model sends back. Kept loose on purpose (no length or number limits):
// the limits are applied afterwards, so one over-long title does not throw the
// whole reply away, and so the shape is one every provider can be held to.
// ---------------------------------------------------------------------------

/** How you were with someone, as far as a model may say. Not said is null, never a guess. */
export const SAID_MEDIA = ["in_person", "call", "video", "message"] as const;

export const extractedLink = z.object({
  role: linkRole,
  /** The name as the log has it, or as it was said when it is new. */
  name: z.string(),
  /** Only for "mentioned": what kind of thing it is. */
  kind: thingKind.nullable(),
  /** Only for a film, show, book, album and the like: which of those it is. */
  workMedium: z.enum(WORK_MEDIA).nullable(),
  /** Only for "with". Null when it was not said. */
  medium: z.enum(SAID_MEDIA).nullable(),
  reaction: z.enum(REACTIONS).nullable(),
  progress: z.enum(PROGRESS).nullable(),
  season: z.number().nullable(),
  episodes: z.string().nullable(),
});
export type ExtractedLink = z.infer<typeof extractedLink>;

export const extractedEntry = z.object({
  title: z.string(),
  body: z.string().nullable(),
  tags: z.array(z.string()),
  /** The numbers of the quick notes it draws on, as they were numbered for the model. */
  notes: z.array(z.number()),
  /** The numbers of the photo groups that show it, as they were numbered for the model. */
  photos: z.array(z.number()),
  links: z.array(extractedLink),
});
export type ExtractedEntry = z.infer<typeof extractedEntry>;

export const extractedQuestion = z.object({
  text: z.string(),
  /** The entry it is about, counted from 1 in the reply's own list. Null when it is about the day. */
  entry: z.number().nullable(),
  /** A few answers to pick from. Empty when it needs words. */
  choices: z.array(z.string()),
});

/** A model's whole reply about one day. */
export const extraction = z.object({
  /** What happened, a short line each. Written first, so that a small model does not stop halfway through the day. */
  outline: z.array(z.string()),
  entries: z.array(extractedEntry),
  questions: z.array(extractedQuestion),
});
export type Extraction = z.infer<typeof extraction>;

/** Something they want on one of their lists, as a model picks it out of a sentence. */
export const extractedWish = z.object({
  /** The number of the line it is in. */
  line: z.number(),
  name: z.string(),
  /** One of their lists, as it is called. Null when none fits. */
  list: z.string().nullable(),
  /** "other" for plain words: something to buy, to pack or to give. */
  kind: z.enum([...THING_KINDS, "other"]),
  workMedium: z.enum(WORK_MEDIA).nullable(),
  /** Who told them about it. */
  suggestedBy: z.string().nullable(),
});
export type ExtractedWish = z.infer<typeof extractedWish>;

/** A model's whole reply about the sentences of a day that ask for something on a list. */
export const wishExtraction = z.object({ items: z.array(extractedWish) });

/** What a list holds, in the words a model picks from. */
export const LIST_HOLDS = ["films_and_shows", "books", "music", "podcasts", "games", "restaurants", "places", "food_and_drink", "people", "something_else"] as const;

/** A new list someone asks for, as a model picks it out of what they said. */
export const extractedList = z.object({
  name: z.string(),
  items: z.array(z.string()),
  /** Last, once the items are written down. */
  holds: z.enum(LIST_HOLDS),
});
export type ExtractedList = z.infer<typeof extractedList>;

/** A wish after the server has checked it. */
export interface CheckedWish extends Omit<ExtractedWish, "line"> {
  /** The numbers of the quick notes it is from. */
  notes: number[];
  /** What they call the list, when there is none like it: "Shopping list". */
  called?: string;
}

/** A new list a note asks for, after the server has checked it. */
export interface AskedList {
  name: string;
  ranked: boolean;
  ticksOff: boolean;
  /** Null for one that holds plain words. */
  suggests: ListSuggests | null;
  /** In the order they were said. With `asWords` it is nothing for the log, whatever the list is for. */
  items: { name: string; asWords: boolean }[];
  /** They asked for it outright. "We should make a list" is only asked about. */
  outright: boolean;
  /** It is one of what is in the log already, and fills itself with whatever has this tag. */
  tag?: string;
}

/** A reply after the server has checked it and added what the photos and the calendar show. This is what is kept. */
export interface CheckedLink extends ExtractedLink {
  /** You did not say it: the photos did. */
  fromPhotos?: true;
  /** You did not say it: the calendar did. */
  fromCalendar?: true;
  /** A place that is a whole town. */
  isTown?: true;
  /** Somebody known to everybody, like the author of a book. */
  isPublic?: true;
  /** Who somebody is to you, where you said so. */
  relationship?: string;
}
export interface CheckedEntry extends ExtractedEntry {
  /** The number of the calendar event it is about, if there is one. Missing in a reply from before calendars were read. */
  events?: number[];
  links: CheckedLink[];
}
export interface CheckedReply {
  entries: CheckedEntry[];
  questions: Extraction["questions"];
  /** What they want on a list. Missing in a reply from before those were read. */
  wishes?: CheckedWish[];
}

// ---------------------------------------------------------------------------
// What the app sends
// ---------------------------------------------------------------------------

export const journalSave = z.strictObject({ text: z.string().max(MAX_JOURNAL_LENGTH) });

/** An app from before notes were entries sends off a whole day that was told in one go. */
export const suggestStart = z.strictObject({
  /** What is in its box right now. */
  journal: z.string().max(MAX_JOURNAL_LENGTH).optional(),
  /** Catching up on an older day: fewer questions. */
  compact: z.boolean().optional(),
});
export type SuggestStart = z.infer<typeof suggestStart>;

// ---------------------------------------------------------------------------
// What the app reads
// ---------------------------------------------------------------------------

export const SESSION_STATUSES = ["running", "done", "failed"] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];

export const PROPOSAL_STATUSES = ["open", "accepted", "rejected"] as const;
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number];

/**
 * which: a name that fits more than one thing in the log. medium: how you were
 * with someone. reaction: how something new was. choice and text: a gap the
 * model noticed, or the open prompt at the end.
 */
export const QUESTION_KINDS = ["which", "medium", "reaction", "choice", "text"] as const;
export type QuestionKind = (typeof QUESTION_KINDS)[number];

/** A person, place, dish or work on a suggestion. `fresh` marks one that is not in the log yet. */
export interface ProposalThing {
  id: string;
  kind: ThingKind;
  name: string;
  /** It is made when the suggestion is accepted, and not before. */
  fresh?: { data: Record<string, unknown>; allowSameName: boolean };
}

export interface ProposalLinkDTO {
  role: LinkRole;
  detail: LinkDetail;
  thing: ProposalThing;
  /** The name fits several things in the log and the question about it is still open. */
  unsure?: true;
  /** You did not say it: the photos it draws on did. */
  fromPhotos?: true;
  /** You did not say it: the calendar event it is about did. */
  fromCalendar?: true;
}

/** A thing on a wish. With `choices` the name may mean one of those in the log, so it is asked which, or whether it is new. */
export interface WishThing extends ProposalThing {
  /** Each with what tells it apart: "Dune (book, 1965)". Empty when it is clear. */
  choices: { id: string; label: string }[];
}

/** Something to put on a list, because you said so. Its id becomes the id of the item when you accept it. */
export interface WishDTO {
  id: string;
  /** Also accepted when it is on that list already, however it got there. */
  status: ProposalStatus;
  thing: WishThing;
  /**
   * Where it goes, or once accepted, where it is. `fresh` is a list that is made
   * when you accept. Null when you named one there is not, or took it off again.
   */
  list: { id: string; name: string; fresh?: ListSave } | null;
  suggestedBy: WishThing | null;
  /** The quick note that asks for it. */
  noteId: string | null;
}
