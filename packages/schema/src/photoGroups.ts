import { z } from "zod";
import type { PhotoRef, StopPersonDTO } from "./connections.ts";

/**
 * Old photos to write a few words about, a group at a time: a day of an album
 * or a trip, an evening with people. What you write or say is a note for that
 * day like any other, and its entry gets the photos, who is in them and where
 * that was.
 */

const id = z.uuid().toLowerCase();

/** What you said about a group next to your words. Sent along with the note. */
export const aboutPhotos = z.strictObject({
  group: id,
  /** Who of those in the photos goes on the entry, by their id in Immich. */
  people: z.array(id).max(200).default([]),
  /** Those of them who are new to your log. */
  newPeople: z.array(id).max(50).default([]),
  /** Where it was, by the keys the group has for that. */
  where: z.array(z.string().min(1).max(300)).max(10).default([]),
  /** Put on next to what the assistant puts on, such as the name of the album. */
  tags: z.array(z.string().trim().min(1).max(60)).max(10).default([]),
});
export type AboutPhotos = z.input<typeof aboutPhotos>;

export const photoGroupChange = z.strictObject({
  /** skipped: never again. later: not today. waiting: takes either back. */
  state: z.enum(["skipped", "later", "waiting"]),
  /** All that is still to come of the same album or trip, too. */
  all: z.boolean().default(false),
});
export type PhotoGroupChange = z.input<typeof photoGroupChange>;

/** Somewhere the photos may have been taken. */
export interface PhotoGroupWhere {
  key: string;
  /** "Tokyo, Japan", or a place in your log. */
  name: string;
  /** Goes on the entry unless you take it off. When it could be one of several places, none is until you pick. */
  on: boolean;
}

export interface PhotoGroupDTO {
  id: string;
  date: string;
  /** When the first and the last were taken, as the clock read there: "2024-04-03T18:04:11". */
  from: string;
  to: string;
  /** The album it is from, or that is about the trip it is part of. */
  album: string | null;
  /** Which part this is of the album or trip, when it has several. */
  part: { at: number; of: number } | null;
  /** The name of the album as a tag. `on` when you put it on the part before. */
  tag: { name: string; on: boolean } | null;
  where: PhotoGroupWhere[];
  people: StopPersonDTO[];
  /** Some of them, in order. */
  photos: PhotoRef[];
  /** The one to look at first. */
  lead: string;
  /** How many there are in all. */
  count: { photos: number; videos: number };
  /** You put it off a while ago. It comes after everything else. */
  later: boolean;
  /** What your log has in words about that day already. */
  logged: { id: string; title: string }[];
}

export interface PhotoQueueDTO {
  /**
   * off: this server knows no Immich. unconnected: you have not connected yours.
   * idle: your photos have not been looked through yet. ready: that was done, and
   * without any groups there is nothing left to write about.
   */
  state: "off" | "unconnected" | "idle" | "reading" | "ready" | "problem";
  /** What went wrong, in plain words. */
  problem: string | null;
  /** Photos read so far. */
  read: number;
  /** The next few. The first is the one to write about now. */
  groups: PhotoGroupDTO[];
  /** How many there are, these included. */
  left: number;
  /** False when the key does not let the app see your albums. */
  albums: boolean;
}
