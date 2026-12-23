import { z } from "zod";
import type { ThingSummary } from "./api.ts";

/**
 * The years of photos in Immich, looked through for who you were with and
 * where. You say which people and towns count, and what the photos show about
 * them comes in like any other import.
 */

/** The source of what comes in this way. */
export const PHOTOS_SOURCE = "immich";

/** What you want from your photos. */
export const photoChoices = z.strictObject({
  /** Nothing from before this year. */
  from: z.number().int().min(1).max(9999),
  /** People, by their id in Immich. */
  people: z.array(z.uuid().toLowerCase()).max(5000),
  /** Towns, by their key. */
  towns: z.array(z.string().min(1).max(300)).max(5000),
  /** Places in your log. */
  places: z.array(z.uuid().toLowerCase()).max(5000),
});
export type PhotoChoices = z.infer<typeof photoChoices>;

export const photoHistoryStart = z.strictObject({
  /** Reads them all again, also when that was done a moment ago. */
  again: z.boolean().default(false),
});

/** On how many days something is in your photos that your log does not know about yet. */
export interface SeenOnDays {
  days: number;
  first: string;
  last: string;
  /** On so many days that each would be an entry of little worth. */
  often: boolean;
}

export interface SeenPerson extends SeenOnDays {
  immichId: string;
  /** Their name in Immich, or in your log when it knows them. */
  name: string;
  person: ThingSummary | null;
}

export interface SeenTown extends SeenOnDays {
  key: string;
  /** "Chicago, Illinois". */
  name: string;
}

export interface SeenPlace extends SeenOnDays {
  place: ThingSummary;
}

export interface FoundInPhotos {
  /** How many photos a camera of yours took that say who or where, from the year it starts with. */
  photos: number;
  /** The day your log begins. The photos from then on are on the page of their day. Null when it has not begun. */
  logSince: string | null;
  /** The years there are photos from. */
  years: number[];
  from: number;
  /** Where you lived, going by the photos. Days in or around there say nothing about where you were. */
  homes: { name: string; from: number; to: number }[];
  /** Whoever and whatever is on most days first. */
  people: SeenPerson[];
  towns: SeenTown[];
  places: SeenPlace[];
}

export interface PhotoHistoryDTO {
  /**
   * off: this server knows no Immich. unconnected: you have not connected yours.
   * idle: your photos have not been looked through, or that was a while ago.
   */
  state: "off" | "unconnected" | "idle" | "reading" | "ready" | "problem";
  /** What went wrong, in plain words. */
  problem: string | null;
  /** Photos read so far. */
  read: number;
  found: FoundInPhotos | null;
}
