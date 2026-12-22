import { z } from "zod";
import type { ThingSummary } from "./api.ts";
import { partialDate } from "./dates.ts";
import { newThing } from "./days.ts";
import type { ThingHit } from "./log.ts";
import { PLACE_CATEGORIES, thingDataByKind, type ThingKind, thingKind, WORK_MEDIA } from "./things.ts";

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
  })
  .superRefine((suggests, ctx) => {
    if (suggests.medium !== undefined && suggests.kind !== "work") ctx.addIssue({ code: "custom", path: ["medium"], message: "Only for books, films and shows" });
    if (suggests.category !== undefined && suggests.kind !== "place") ctx.addIssue({ code: "custom", path: ["category"], message: "Only for places" });
  });
export type ListSuggests = z.infer<typeof listSuggests>;

/** A list as it should be after saving. The app makes up its id, so the same save can be sent again. */
export const listSave = z.strictObject({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(1000).nullish(),
  ranked: z.boolean().default(false),
  ticksOff: z.boolean().default(false),
  suggests: listSuggests.nullish(),
});
export type ListSave = z.input<typeof listSave>;

const done = z.strictObject({
  /** The entry that did it. Its date is used, whatever `date` says. */
  entryId: id.optional(),
  date: partialDate,
});

/** Puts something on a list. The app makes up the item's id, so the same request can be sent again. */
export const listItemAdd = z.strictObject({
  thingId: id,
  /** Whatever this needs that is not in the log yet: the thing itself, the place a new dish belongs to, whoever suggested it. */
  newThings: z.array(newThing).max(3).default([]),
  note: z.string().trim().max(2000).nullish(),
  suggestedBy: id.nullish(),
  done: done.nullish(),
});
export type ListItemAdd = z.input<typeof listItemAdd>;

/** Changes only what is mentioned. */
export const listItemChange = z.strictObject({
  note: z.string().trim().max(2000).nullable().optional(),
  suggestedBy: id.nullable().optional(),
  newThings: z.array(newThing).max(1).default([]),
  /** Ticks it off, or with null puts it back. */
  done: done.nullable().optional(),
  /** An entry that did not finish it: "not yet". It is not asked about again because of that one. */
  notBy: id.optional(),
  /** Moves it to just before this other item, or with null to the end. */
  before: id.nullable().optional(),
});
export type ListItemChange = z.input<typeof listItemChange>;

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
  /** How many things are on it. On a list that ticks off: how many are left. */
  count: number;
  /** On a list that ticks off: how many are done. */
  done: number;
}

export interface ListItemDTO {
  id: string;
  /** With the last time it came up, as in a search. */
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
}

export interface ListPageDTO extends ListDTO {
  /** In the list's order. */
  items: ListItemDTO[];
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
}

/** Something on a list that an entry may have finished. */
export interface TickOfferDTO {
  list: { id: string; name: string };
  itemId: string;
  thing: ThingSummary;
  entryId: string;
}
