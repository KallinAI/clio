import { z } from "zod";
import type { ThingSummary } from "./api.ts";

/**
 * Connections: outside services that know something about a day. Every one is
 * optional, and what they say is only ever a suggestion. Nothing from them is
 * part of the log until it is in an entry you saved.
 */
export const CONNECTORS = ["immich", "calendar"] as const;
export type Connector = (typeof CONNECTORS)[number];

const id = z.uuid().toLowerCase();

/** What an Immich key has to allow, and all it should: reading photos, people and your own user. */
export const IMMICH_PERMISSIONS = ["asset.read", "asset.view", "person.read", "user.read"] as const;

/** What it does better with, but not worse without: your albums are groups of photos already. */
export const IMMICH_EXTRAS = ["album.read"] as const;

export const immichConnect = z.strictObject({ key: z.string().trim().min(1).max(500) });

/**
 * A calendar's secret address, copied from the calendar. The timezone is where
 * you are now: a day without a quick note to say where you were is read by it.
 */
export const calendarConnect = z.strictObject({ address: z.string().trim().min(1).max(2000), timezone: z.string().min(1).max(64) });

/** Who someone Immich recognizes is: a person in your log, or nobody to suggest (yourself, a stranger). */
export const photoPersonChange = z.union([z.strictObject({ personId: id }), z.strictObject({ leaveOut: z.literal(true) })]);
export type PhotoPersonChange = z.infer<typeof photoPersonChange>;

/** A screenshot is what you had on your phone, like a chat or a map. It says nothing about where you were or with whom, and is on no shared page. */
export const PHOTO_KINDS = ["photo", "video", "screenshot"] as const;
export type PhotoKind = (typeof PHOTO_KINDS)[number];

/** Phones and computers name them so: "Screenshot_20261221_180411_Maps.jpg", "Screen Shot 2026-12-21 at 18.04.11.png". */
export const isScreenshotName = (fileName: string) => /^screen[ _-]?shot/i.test(fileName);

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

/**
 * An event in a calendar that an entry was built from. Its title and time are
 * kept with it, so the entry still knows them when the calendar is gone.
 */
export const eventRef = z.strictObject({
  /** Worked out from the calendar's own id for it, so it stays the same. */
  id: z.string().regex(/^[0-9a-f]{32}$/),
  title: z.string().trim().min(1).max(300),
  /** Null when it lasts all day. */
  startsAt: z.iso.datetime({ offset: true }).nullable(),
});
export type EventRef = z.infer<typeof eventRef>;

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

/** Photos taken at one place around one time, or screenshots taken around one time. */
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

/** Something in your calendar that day. Planned, which does not mean it happened. */
export interface EventDTO extends EventRef {
  /** When it starts and ends, as the clock read where you were: "2026-12-21T18:00:00". Null when it lasts all day. */
  from: string | null;
  to: string | null;
  location: string | null;
  /** Which calendar it is in, when you connected more than one. */
  calendar: string | null;
  /** Places and people in your log that it names. */
  places: ThingSummary[];
  people: ThingSummary[];
  /** The name of a place in its location that is not in your log yet. */
  newPlace: string | null;
  /** Entries built from it. */
  usedIn: { id: string; title: string | null; date: string }[];
}

export interface DayEventsDTO {
  /** off: no calendar is connected. problem: one is, but could not be read just now. */
  state: "off" | "ready" | "problem";
  /** What went wrong, in plain words. The events of your other calendars are still there. */
  problem: string | null;
  events: EventDTO[];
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
  /** The calendars you connected, by the name they give themselves. Their addresses stay on the server. */
  calendars: { id: string; name: string | null }[];
}
