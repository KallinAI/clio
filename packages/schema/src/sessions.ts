import { z } from "zod";
import type { EventRef, PhotoRef } from "./connections.ts";
import type { ListSave } from "./lists.ts";
import { type LinkDetail, type LinkRole, linkRole, PROGRESS, REACTIONS } from "./links.ts";
import { type ThingKind, thingKind, WORK_MEDIA } from "./things.ts";

/**
 * The assisted session: you tell the day in your own words, a model proposes
 * entries from it, and a few questions fill the gaps. Nothing a model proposes
 * is part of the log until you accept it.
 */

const id = z.uuid().toLowerCase();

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
  kind: thingKind,
  workMedium: z.enum(WORK_MEDIA).nullable(),
  /** Who told them about it. */
  suggestedBy: z.string().nullable(),
});
export type ExtractedWish = z.infer<typeof extractedWish>;

/** A model's whole reply about the sentences of a day that ask for something on a list. */
export const wishExtraction = z.object({ items: z.array(extractedWish) });

/** A wish after the server has checked it. */
export interface CheckedWish extends Omit<ExtractedWish, "line"> {
  /** The numbers of the quick notes it is from. */
  notes: number[];
}

/** A reply after the server has checked it and added what the photos and the calendar show. This is what is kept. */
export interface CheckedLink extends ExtractedLink {
  /** You did not say it: the photos did. */
  fromPhotos?: true;
  /** You did not say it: the calendar did. */
  fromCalendar?: true;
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

export const suggestStart = z.strictObject({
  /** What is in the narration box right now, saved in the same step. */
  journal: z.string().max(MAX_JOURNAL_LENGTH).optional(),
  /** Catching up on an older day: fewer questions. */
  compact: z.boolean().optional(),
});
export type SuggestStart = z.infer<typeof suggestStart>;

export const questionAnswer = z.union([
  z.strictObject({ questionId: id, answer: z.string().trim().min(1).max(5000) }),
  z.strictObject({ questionId: id, skip: z.literal(true) }),
  /** "That's enough": no more questions about this day. */
  z.strictObject({ enough: z.literal(true) }),
]);
export type QuestionAnswer = z.infer<typeof questionAnswer>;

/** Turning a suggestion down, or putting it back. Accepting is saving the entry. */
export const proposalChange = z.strictObject({ status: z.enum(["open", "rejected"]) });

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

/** An entry a model proposes. Its id becomes the entry's id when you accept it. */
export interface ProposalDTO {
  id: string;
  status: ProposalStatus;
  title: string | null;
  body: string | null;
  tags: string[];
  /** The quick notes it draws on. */
  noteIds: string[];
  /** The photos it draws on. */
  photos: PhotoRef[];
  /** The calendar event it is about. */
  events: EventRef[];
  links: ProposalLinkDTO[];
  /** Open questions that should be answered before this can be saved correctly. */
  waitingOn: string[];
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

export interface QuestionDTO {
  id: string;
  kind: QuestionKind;
  text: string;
  /** The suggestion it is about, when it is about one. */
  proposalId: string | null;
  /** Answers to pick from. Empty when the answer is typed. */
  choices: { value: string; label: string }[];
  state: "open" | "answered" | "skipped";
  /** The choice picked or the words typed. */
  answer: string | null;
  /** True when the answer only shows in the suggestions after they are worked out again. */
  needsUpdate: boolean;
}

export interface SessionDTO {
  id: string;
  status: SessionStatus;
  /** Why it failed, in plain words. */
  error: string | null;
  startedAt: string;
  /** The narration the suggestions were made from. */
  journal: string;
  proposals: ProposalDTO[];
  /** What you said you want on a list. */
  wishes: WishDTO[];
  /** Only the questions that still apply. */
  questions: QuestionDTO[];
}

/** The days that still need looking at. */
export interface OpenDaysDTO {
  /** The first day the log was used. Null when it has not been used yet. */
  since: string | null;
  /** Days from then until today that are open or reopened, newest first. */
  days: string[];
  count: number;
}
