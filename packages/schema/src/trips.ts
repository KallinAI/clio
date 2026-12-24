import { z } from "zod";
import type { PhotoRef } from "./connections.ts";
import { fullDate } from "./dates.ts";
import { MOST_PICKED } from "./log.ts";
import { tagName } from "./tags.ts";

/** Trips that were found: some days away from home, one after the other. Each is offered with a tag to put on what belongs to it. */

export interface TripEntryDTO {
  id: string;
  date: string;
  /** How it starts, or who and where when it has no words. */
  says: string;
}

export interface TripDTO {
  /** What it could be called: "Duluth 2018". */
  name: string;
  from: string;
  to: string;
  /** Where you were, the most days first. */
  towns: string[];
  /** What is in the log of these days, but for what was at home. In the order it happened. */
  entries: TripEntryDTO[];
  /** A few photos of those days. */
  photos: PhotoRef[];
}

/** Which trips to look for. `today` is the date where you are: one that is still going on is not offered. */
export const tripsAsked = z.object({
  today: fullDate,
  /** Only those that ended on this day or after it. */
  since: fullDate.optional(),
});
export type TripsAsked = z.input<typeof tripsAsked>;

const LONGEST_DAYS = 1000;

/**
 * What you say about one of them: a tag for the entries that belong to it, or
 * that it was no trip. Either way it is not offered again.
 */
export const tripAnswer = z
  .strictObject({
    from: fullDate,
    to: fullDate,
    /** Left out when it was none. */
    tag: tagName.optional(),
    entries: z.array(z.uuid().toLowerCase()).min(1).max(MOST_PICKED).optional(),
    /** False takes it all back: the tag comes off these entries, and the trip is offered again. */
    on: z.boolean(),
  })
  .superRefine(({ from, to, tag, entries }, ctx) => {
    const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
    if (!(days >= 0 && days <= LONGEST_DAYS)) ctx.addIssue({ code: "custom", path: ["to"], message: "Expected a day after the first one, and not years later" });
    if ((tag === undefined) !== (entries === undefined)) ctx.addIssue({ code: "custom", path: ["entries"], message: "A tag needs entries, and entries need a tag" });
  });
export type TripAnswer = z.input<typeof tripAnswer>;

/** About one of them, or about many in one go. */
export const tripAnswers = z.strictObject({ answers: z.array(tripAnswer).min(1).max(500) });
export type TripAnswers = z.input<typeof tripAnswers>;

export interface TripAnsweredDTO {
  /** What the tag is called, which can be in other capitals than it was typed. Null when it was no trip. */
  tag: string | null;
  /** The entries that did not have it before. */
  changed: string[];
}

export interface TripsAnsweredDTO {
  /** In the order they were sent. Null where none of the entries is in the log any more, and nothing was kept. */
  answers: (TripAnsweredDTO | null)[];
}
