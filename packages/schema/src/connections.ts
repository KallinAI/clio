import { z } from "zod";
import type { ThingSummary } from "./api.ts";

/**
 * Connections: outside services that know something about a day. Every one is
 * optional, and what they say is only ever a suggestion. Nothing from them is
 * part of the log until it is in an entry you saved.
 */
export const CONNECTORS = ["immich"] as const;
export type Connector = (typeof CONNECTORS)[number];

const id = z.uuid().toLowerCase();

/** What an Immich key has to allow, and all it should: reading photos, people and your own user. */
export const IMMICH_PERMISSIONS = ["asset.read", "asset.view", "person.read", "user.read"] as const;

export const immichConnect = z.strictObject({ key: z.string().trim().min(1).max(500) });

/** Who someone Immich recognizes is: a person in your log, or nobody to suggest (yourself, a stranger). */
export const photoPersonChange = z.union([z.strictObject({ personId: id }), z.strictObject({ leaveOut: z.literal(true) })]);
export type PhotoPersonChange = z.infer<typeof photoPersonChange>;

export const PHOTO_KINDS = ["photo", "video"] as const;
export type PhotoKind = (typeof PHOTO_KINDS)[number];

/**
 * A photo in Immich that an entry was built from. Only pointed at, never
 * copied. When and where it was taken are kept with it, so the entry still
 * knows them when Immich cannot be reached.
 */
export const photoRef = z
  .strictObject({
    /** Its id in Immich. */
    id,
    kind: z.enum(PHOTO_KINDS),
    takenAt: z.iso.datetime({ offset: true }),
    latitude: z.number().min(-90).max(90).nullable(),
    longitude: z.number().min(-180).max(180).nullable(),
  })
  .refine((photo) => (photo.latitude === null) === (photo.longitude === null), "A location needs both numbers");
export type PhotoRef = z.infer<typeof photoRef>;

/** Someone Immich recognized whom you just named as someone new: remembered when the entry that adds them is saved. */
export const photoPersonNamed = z.strictObject({ immichId: id, personId: id });

// ---------------------------------------------------------------------------
// What the app reads
// ---------------------------------------------------------------------------

/** Someone Immich recognized in a stop's photos. */
export interface StopPersonDTO {
  /** Their id in Immich. */
  immichId: string;
  /** Their name in Immich. */
  name: string;
  /** Who that is in your log. Null until you have said. */
  person: ThingSummary | null;
  /** People in your log who go by that name, to pick from while you have not said. */
  candidates: ThingSummary[];
}

/** Photos taken at one place around one time. */
export interface StopDTO {
  /** The id of its first photo. */
  id: string;
  /** When the first and the last were taken, as the clock read there: "2026-12-21T18:04:11". */
  from: string;
  to: string;
  /** The middle of where they were taken. Null when none of them says where. */
  latitude: number | null;
  longitude: number | null;
  /** The town, as Immich has it, like "Austin, Texas". */
  area: string | null;
  /** Places in your log that are right there, nearest first. */
  places: ThingSummary[];
  people: StopPersonDTO[];
  photos: PhotoRef[];
  /** Entries built from any of these photos. */
  usedIn: { id: string; title: string | null; date: string }[];
}

export interface DayPhotosDTO {
  /** off: Immich is not connected. problem: it is, but could not be read just now. */
  state: "off" | "ready" | "problem";
  /** What went wrong, in plain words. */
  problem: string | null;
  stops: StopDTO[];
}

export interface ConnectionsDTO {
  immich: {
    /** Whether this server knows where Immich is at all. */
    available: boolean;
    connected: boolean;
    /** Whose Immich account it is. */
    name: string | null;
    /** Who you said the people Immich recognizes are. A null person is someone you chose to leave out. */
    people: { immichId: string; person: ThingSummary | null }[];
  };
}
