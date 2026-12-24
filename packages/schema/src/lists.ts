import { z } from "zod";
import type { ThingSummary } from "./api.ts";
import { partialDate } from "./dates.ts";
import { newThing } from "./days.ts";
import { REACTIONS, type Reaction } from "./links.ts";
import type { ThingHit } from "./log.ts";
import type { TagPageDTO } from "./tags.ts";
import { PLACE_CATEGORIES, type PlaceData, thingDataByKind, type ThingKind, thingKind, WORK_MEDIA, type WorkData, type WorkMedium } from "./things.ts";

/**
 * Lists: named collections of things, such as "Favorite books" or "Restaurants
 * to try". Two switches say how one behaves. A ranked list has an order. One
 * that ticks off holds things still to do. A thing needs no entry to be on a list.
 */

const id = z.uuid().toLowerCase();

/** What a list is mostly for. Adding looks for that first, and never refuses anything else. */
export const listSuggests = z
  .strictObject({
    kind: thingKind,
    medium: z.enum(WORK_MEDIA).optional(),
    category: z.enum(PLACE_CATEGORIES).optional(),
    /** Only what has this tag, or this word in its name: "ramen" for a list of the best ramen. */
    tag: z.string().trim().min(1).max(60).optional(),
  })
  .superRefine((suggests, ctx) => {
    if (suggests.medium !== undefined && suggests.kind !== "work") ctx.addIssue({ code: "custom", path: ["medium"], message: "Only for books, films and shows" });
    if (suggests.category !== undefined && suggests.kind !== "place") ctx.addIssue({ code: "custom", path: ["category"], message: "Only for places" });
  });
export type ListSuggests = z.infer<typeof listSuggests>;

/** What goes together: someone who watches films watches shows, and an album is listened to like a song. */
const TOGETHER: readonly (readonly WorkMedium[])[] = [["movie", "tv"], ["book"], ["album", "song", "podcast"], ["game"]];

/** The kinds of work most likely meant where this one is, itself first. */
export function likelyWith(medium: WorkMedium | undefined): WorkMedium[] {
  const group = TOGETHER.find((media) => medium !== undefined && media.includes(medium));
  return group && medium ? [medium, ...group.filter((other) => other !== medium)] : [];
}

/** Whether something is what a list is mostly for. A place that nobody said the kind of may be. */
export function belongsOn(suggests: ListSuggests | null, thing: { kind: ThingKind; name: string; data: Record<string, unknown>; tags: readonly string[] }): boolean {
  if (!suggests) return true;
  const { kind, medium, category, tag } = suggests;
  if (kind !== thing.kind) return false;
  if (medium && !likelyWith(medium).includes((thing.data as Partial<WorkData>).medium ?? "other")) return false;
  const { category: its } = thing.data as PlaceData;
  if (category && its && its !== category) return false;
  const wanted = tag?.toLowerCase();
  return !wanted || thing.name.toLowerCase().includes(wanted) || thing.tags.some((one) => one.toLowerCase() === wanted);
}

/**
 * Whether a day asks about new things for a ranked list that is mostly for
 * this. One for anything, or for any place or dish, would ask about all there
 * is, and nobody says how a person was.
 */
export function asksAboutNew(suggests: ListSuggests | null): suggests is ListSuggests {
  return suggests !== null && suggests.kind !== "person" && Boolean(suggests.medium ?? suggests.category ?? suggests.tag);
}

/** A list as it should be after saving. The app makes up its id, so the same save can be sent again. */
export const listSave = z.strictObject({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(1000).nullish(),
  ranked: z.boolean().default(false),
  ticksOff: z.boolean().default(false),
  suggests: listSuggests.nullish(),
  /**
   * The list fills itself with whatever has this tag. Such a list has no order
   * of its own and nothing to tick off. Left out, a list stays the way it is.
   */
  tag: z.string().trim().min(1).max(60).optional(),
});
export type ListSave = z.input<typeof listSave>;

const done = z.strictObject({
  /** The entry that did it. If it has a date, that is used, whatever `date` says. */
  entryId: id.optional(),
  date: partialDate,
});

/** Whether two lists are mostly for the same, apart from a tag. A list for shows is one for films and shows. */
export function sameSuggests(a: ListSuggests | null | undefined, b: ListSuggests | null | undefined): boolean {
  const media = (suggests: ListSuggests | null | undefined) => likelyWith(suggests?.medium).sort().join();
  return a?.kind === b?.kind && a?.category === b?.category && media(a) === media(b);
}

/** Lists most people start with. */
export const LIST_STARTERS: ListSave[] = [
  { name: "To watch", ticksOff: true, suggests: { kind: "work", medium: "movie" } },
  { name: "To read", ticksOff: true, suggests: { kind: "work", medium: "book" } },
  { name: "Restaurants to try", ticksOff: true, suggests: { kind: "place", category: "restaurant" } },
  { name: "Favorite restaurants", ranked: true, suggests: { kind: "place", category: "restaurant" } },
  { name: "Favorite films", ranked: true, suggests: { kind: "work", medium: "movie" } },
  { name: "Favorite books", ranked: true, suggests: { kind: "work", medium: "book" } },
  { name: "Gifts", tag: "gift" },
];

/** How you found something, which says roughly where it goes on a ranked list. */
const found = z.strictObject({
  reaction: z.enum(REACTIONS),
  /** The entry this is about. It says so too from then on. */
  entryId: id.optional(),
});

/** Plain words on a list, for something the log has no use for: "Passport", "Wool blanket for Mom". */
export const listLine = z.string().trim().min(1).max(300);

/** Puts something on a list. The app makes up the item's id, so the same request can be sent again. */
export const listItemAdd = z
  .strictObject({
    thingId: id.optional(),
    /** Plain words instead of a thing. */
    line: listLine.optional(),
    /** Whatever this needs that is not in the log yet: the thing itself, the place a new dish belongs to, whoever suggested it. */
    newThings: z.array(newThing).max(3).default([]),
    note: z.string().trim().max(2000).nullish(),
    suggestedBy: id.nullish(),
    done: done.nullish(),
    /** Gives it a place on a ranked list right away. Without this it goes to the end. */
    found: found.optional(),
    /** The quick note that asked for it. It counts as used from then on. */
    noteId: id.optional(),
  })
  .superRefine((item, ctx) => {
    if ((item.thingId === undefined) === (item.line === undefined)) ctx.addIssue({ code: "custom", path: ["thingId"], message: "Either something in the log or plain words" });
    if (item.line !== undefined && item.found) ctx.addIssue({ code: "custom", path: ["found"], message: "Only for something in the log" });
  });
export type ListItemAdd = z.input<typeof listItemAdd>;

/** Changes only what is mentioned. */
export const listItemChange = z.strictObject({
  /** The words of a plain line, put right. */
  line: listLine.optional(),
  note: z.string().trim().max(2000).nullable().optional(),
  suggestedBy: id.nullable().optional(),
  newThings: z.array(newThing).max(1).default([]),
  /** Ticks it off, or with null puts it back. */
  done: done.nullable().optional(),
  /** An entry that did not finish it: "not yet". It is not asked about again because of that one. */
  notBy: id.optional(),
  /** Moves it to just before this other item, or with null to the end. On a ranked list that settles its place. */
  before: id.nullable().optional(),
  /** How you found it. That moves it to where such things are on a ranked list. */
  found: found.optional(),
  /** Which was better, this or another item on the list. That moves it there, as far as is known. */
  compared: z.strictObject({ with: id, was: z.enum(["better", "worse", "same"]) }).optional(),
  /**
   * What was answered about its place before no longer counts. By itself this
   * makes its place provisional again. With `compared` it moves only past that
   * one, for something you think a little better or worse of than before.
   */
  afresh: z.literal(true).optional(),
  /** Its place is right as it is. */
  keep: z.literal(true).optional(),
  /** Not now. It is asked about again after the others. */
  later: z.literal(true).optional(),
});
export type ListItemChange = z.input<typeof listItemChange>;

/** Something you do not want on a list, so that it is not offered again. */
export const listLeaveOut = z.strictObject({ thingId: id });

/** What is known about a person, place, dish or work, changed by hand. All of it is replaced. */
export const thingChange = z.strictObject({
  name: z.string().trim().min(1).max(200),
  aliases: z.array(z.string().trim().min(1).max(200)).max(20).default([]),
  data: z.record(z.string(), z.unknown()).default({}),
  tags: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  /** Set when you have said that two things of this name are right. */
  allowSameName: z.boolean().optional(),
});
export type ThingChange = z.input<typeof thingChange>;

/** The problems with a thing's facts, for a kind only known once it is looked up. Empty means they fit. */
export function thingDataProblems(kind: ThingKind, data: Record<string, unknown>): string[] {
  const result = thingDataByKind[kind].safeParse(data);
  return result.success ? [] : result.error.issues.map((issue) => [issue.path.join("."), issue.message].filter(Boolean).join(": "));
}

export interface ListDTO {
  id: string;
  name: string;
  description: string | null;
  ranked: boolean;
  ticksOff: boolean;
  suggests: ListSuggests | null;
  /** The tag it fills itself from. Null for a list that things are put on. */
  tag: string | null;
  /** How many things are on it. On a list that ticks off: how many are left. */
  count: number;
  /** On a list that ticks off: how many are done. */
  done: number;
}

export interface ListItemDTO {
  id: string;
  /** Set when it is only plain words. Nothing in the log stands behind it then. */
  line: string | null;
  /**
   * With the last time it came up, as in a search. For plain words this stands
   * in with the words as its name and the item's id, for an app that does not
   * know `line`. It has no page of its own.
   */
  thing: ThingHit;
  /** The facts about it, to narrow the list down by. */
  data: Record<string, unknown>;
  tags: string[];
  note: string | null;
  suggestedBy: ThingSummary | null;
  addedAt: string;
  /** The entry is null when it was ticked off by hand, or the entry is gone. */
  done: { date: string; entryId: string | null } | null;
  /** An entry since it was put on the list that may have done it, to ask about. */
  maybeDone: { date: string; entryId: string } | null;
  /** How you last found it, in an entry or when asked for this list. */
  reaction: Reaction | null;
  /**
   * On a ranked list, the items to compare it with, the most telling first, as
   * long as its place is provisional. Empty once that is settled.
   */
  against: string[];
}

export interface ListPageDTO extends ListDTO {
  /** In the list's order. Empty for one that fills itself. */
  items: ListItemDTO[];
  /** What is on a list that fills itself from a tag. */
  tagged: TagPageDTO | null;
}

/** A list that something is on. */
export interface OnListDTO {
  id: string;
  name: string;
  itemId: string;
  ticksOff: boolean;
  /** When it was ticked off, on a list that does that. */
  done: string | null;
  /** Its place on a ranked list, counted from one. */
  rank: number | null;
  /** That place is a guess, from what was answered so far. */
  provisional: boolean;
}

/** A line of plain words that names someone, such as "Blanket for Mom", or a whole list that is called after them. */
export interface NamedOnListDTO {
  list: { id: string; name: string };
  /** Null when it is the list's own name that says it. */
  line: string | null;
  /** When it was ticked off, on a list that does that. */
  done: string | null;
}

/** Something on a list that an entry may have finished. */
export interface TickOfferDTO {
  list: { id: string; name: string };
  itemId: string;
  thing: ThingSummary;
  entryId: string;
}

/** A question about the place of something on a ranked list. */
export interface RankOfferDTO {
  list: { id: string; name: string };
  thing: ThingSummary;
  /**
   * new: an entry of this day has it, it fits the list, and it is not on it.
   * again: it is on the list, and you did it again since it got its place.
   * settle: its place is provisional, and one more question would help.
   */
  why: "new" | "again" | "settle";
  /** Null when it is not on the list. */
  itemId: string | null;
  /** The entry of this day that has it. Null for one that is only to be settled. */
  entryId: string | null;
  /** How you found it, when an entry says. */
  reaction: Reaction | null;
}
