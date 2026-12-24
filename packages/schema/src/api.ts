import type { EventRef, PhotoRef } from "./connections.ts";
import type { EntryPrecision } from "./dates.ts";
import type { LinkDetail, LinkRole } from "./links.ts";
import type { MediaDTO, NoteDTO } from "./notes.ts";
import type { TagValueDTO } from "./tags.ts";
import type { ThingKind } from "./things.ts";

/** Shapes the server returns and the app reads. */

export const ENTRY_STATUSES = ["proposed", "confirmed"] as const;
export type EntryStatus = (typeof ENTRY_STATUSES)[number];

export interface ThingSummary {
  id: string;
  kind: ThingKind;
  name: string;
}

export interface ThingDTO extends ThingSummary {
  aliases: string[];
  data: Record<string, unknown>;
  tags: string[];
  /** For a dish: the place it belongs to. */
  place: ThingSummary | null;
}

export interface EntryLinkDTO {
  role: LinkRole;
  detail: LinkDetail;
  thing: ThingSummary;
}

export interface EntryDTO {
  id: string;
  /** Shown at its own precision: "2019", "2019-05" or "2019-05-14". Or "unknown". */
  date: string;
  precision: EntryPrecision;
  title: string | null;
  body: string | null;
  status: EntryStatus;
  /** The assistant filled this in from your note, and you have not changed it or said that it is right. */
  filledIn: boolean;
  links: EntryLinkDTO[];
  tags: string[];
  /** What it says for the details of its tags: that a gift is for Mom. By tag, in the order of the details. */
  tagValues: TagValueDTO[];
  /** The quick notes, files, Immich photos and calendar events this entry was built from. */
  sources: { notes: NoteDTO[]; media: MediaDTO[]; photos: PhotoRef[]; events: EventRef[] };
}

export interface MeDTO {
  id: string;
  email: string;
  name: string;
}
