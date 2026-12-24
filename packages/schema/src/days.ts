import { z } from "zod";
import { ENTRY_STATUSES, type EntryDTO, type ThingDTO, type ThingSummary } from "./api.ts";
import { eventRef, photoPersonNamed, photoRef } from "./connections.ts";
import { type DatePrecision, entryDate } from "./dates.ts";
import { linkDetail, linkDetailProblems, linkRole } from "./links.ts";
import type { NamedOnListDTO, OnListDTO, RankOfferDTO, TickOfferDTO } from "./lists.ts";
import type { MentionsDTO, ThingHit } from "./log.ts";
import { type CatalogRef, catalogRef } from "./lookup.ts";
import type { NoteDTO } from "./notes.ts";
import type { AskedDTO } from "./questions.ts";
import { tagValueSave } from "./tags.ts";
import { thingDataByKind, thingKind } from "./things.ts";

/**
 * Days used to be closed by hand. They end by themselves now, and nothing goes
 * by this any more, apart from exports and apps from before.
 */
export const DAY_STATUSES = ["open", "reviewed", "skipped", "reopened"] as const;
export type DayStatus = (typeof DAY_STATUSES)[number];

/**
 * An id as the database writes it. Ids are compared as text in places, and a
 * database gives them back in lowercase whatever was sent.
 */
const id = z.uuid().toLowerCase();

/** What you can set a day to yourself. Only late material sets "reopened". */
export const dayChange = z.strictObject({
  status: z.enum(["open", "reviewed", "skipped"]),
  /**
   * The `asOf` of the day as it was on screen. What you reviewed is what you
   * saw: anything that reached the server after this moment still counts as new.
   */
  asOf: z.iso.datetime({ offset: true }).optional(),
});
export type DayChange = z.infer<typeof dayChange>;

/**
 * A thing that does not exist yet and is made together with the entry that
 * first mentions it. The app makes up the id, so saving again never makes it twice.
 */
export const newThing = z
  .strictObject({
    id,
    kind: thingKind,
    name: z.string().trim().min(1).max(200),
    data: z.record(z.string(), z.unknown()).optional(),
    /** Only for a dish: the place it belongs to. May be another new thing in the same save. */
    placeId: id.optional(),
    /** Set when you have said this really is a different thing from the one with the same name. */
    allowSameName: z.boolean().optional(),
    /** Only for a book, film or show: the one it is in the catalog it was looked up in. */
    catalog: catalogRef.optional(),
  })
  .superRefine((thing, ctx) => {
    if (thing.placeId !== undefined && thing.kind !== "dish") {
      ctx.addIssue({ code: "custom", path: ["placeId"], message: "Only a dish belongs to a place" });
    }
    if (thing.catalog !== undefined && thing.kind !== "work") {
      ctx.addIssue({ code: "custom", path: ["catalog"], message: "Only a book, film or show is in a catalog" });
    }
    const result = thingDataByKind[thing.kind].safeParse(thing.data ?? {});
    if (!result.success) {
      for (const issue of result.error.issues) {
        ctx.addIssue({ code: "custom", path: ["data", ...issue.path], message: issue.message });
      }
    }
  });
export type NewThing = z.input<typeof newThing>;

export const entryLinkSave = z
  .strictObject({
    thingId: id,
    role: linkRole,
    detail: linkDetail.default({}),
  })
  .superRefine((link, ctx) => {
    for (const message of linkDetailProblems(link.role, link.detail)) {
      ctx.addIssue({ code: "custom", path: ["detail"], message });
    }
  });

/**
 * A whole entry as it should be after saving: its words, links, tags and what
 * it was built from. Saving replaces all of them. The app makes up the entry's
 * id, so the same save can be sent again safely.
 */
export const entrySave = z
  .strictObject({
    /** At the precision it is known, or "unknown". */
    date: entryDate,
    title: z.string().max(300).nullish(),
    body: z.string().max(50_000).nullish(),
    /** Only confirmed entries are part of the log. */
    status: z.enum(ENTRY_STATUSES).default("confirmed"),
    tags: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
    /** What it says for the details of its tags. Left out by an app that knows of none: the entry keeps what it says there. */
    tagValues: z.array(tagValueSave).max(100).optional(),
    links: z.array(entryLinkSave).max(60).default([]),
    newThings: z.array(newThing).max(30).default([]),
    /** Quick notes this entry was built from. */
    noteIds: z.array(id).max(100).default([]),
    /** Files this entry was built from that are not already covered by one of those notes. */
    mediaIds: z.array(id).max(200).default([]),
    /** Photos in Immich this entry was built from. Left out by an app that knows of none: the entry keeps the ones it has. */
    photos: z.array(photoRef).max(500).optional(),
    /** Calendar events this entry was built from. Left out, the entry keeps the ones it has. */
    events: z.array(eventRef).max(60).optional(),
    /** Who the new people in this entry are in Immich, so its photos of them are recognized from now on. */
    photoPeople: z.array(photoPersonNamed).max(30).default([]),
  })
  .superRefine((entry, ctx) => {
    if (!entry.title?.trim() && !entry.body?.trim() && entry.links.length === 0 && !entry.tagValues?.length) {
      ctx.addIssue({ code: "custom", message: "An entry needs a title, some words, a link or a detail of a tag" });
    }
  });
export type EntrySave = z.input<typeof entrySave>;

/** A note as the day view shows it. */
export interface DayNoteDTO extends NoteDTO {
  /** From when days were closed by hand. Always false. */
  late: boolean;
  /** Entries built from this note, and with `list` the lists it put something on, with what that is and the id it has there, or with `made` the one it asked for, and the tag that one fills itself from. */
  usedIn: { id: string; title: string | null; date: string; list?: true; made?: true; tag?: string; thing?: ThingSummary; item?: string }[];
  /** Birthdays it put on somebody's page, as long as they stand there. `id` takes one off again. */
  birthdays: { id: string; person: { id: string; name: string }; birthday: string }[];
}

export interface DayDTO {
  date: string;
  status: DayStatus;
  /** When it was last marked reviewed or skipped. */
  reviewedAt: string | null;
  /** The server's clock when this was read. Sent back when the day is marked reviewed or skipped. */
  asOf: string;
  /** The day's quick notes, in the order they were captured. */
  notes: DayNoteDTO[];
  /** Entries dated to exactly this day, confirmed or not. */
  entries: EntryDTO[];
  /** What the assistant was not sure about in them. */
  asked: AskedDTO[];
  /** Things on your lists that an entry of this day may have finished. Nothing is ticked off without asking. */
  ticks: TickOfferDTO[];
  /** Questions about ranked lists: where something from this day goes, and at most one about a provisional place. */
  ranks: RankOfferDTO[];
  /** What you wrote or said about the day, exactly as you left it. */
  journal: string | null;
  /** Whether this server has a model set up to suggest entries. Without one the day is written by hand. */
  assistant: boolean;
  /** An app from before notes were entries looks for suggestions here. There are none any more. */
  session: null;
}

/** One line in the list of days. */
export interface DaySummaryDTO {
  date: string;
  status: DayStatus;
  /** Quick notes from this day, not counting dismissed ones. */
  notes: number;
  /** Of those, how many are not used in an entry yet. */
  waiting: number;
  /** Confirmed entries dated to this day. */
  entries: number;
  /** Something has been written or said about the day as a whole. */
  told: boolean;
}

/** A person, place, dish or work, with its history. */
export interface ThingPageDTO {
  thing: ThingDTO;
  /** Also in `thing`. An app from before that reads them here. */
  tags: string[];
  /** For a work that was looked up: which one it is there. */
  catalog: CatalogRef | null;
  /** The lists it is on. */
  lists: OnListDTO[];
  /** For a person: what your lists say about them in plain words. */
  named: NamedOnListDTO[];
  /**
   * The last time that counts. For a person: the last confirmed entry with them
   * in person. For a place: the last confirmed entry at it. For a dish: the last
   * time you ate or drank it. For a work: the last time you watched, read, heard or played it.
   */
  last: { entryId: string; date: string; precision: DatePrecision; title: string | null } | null;
  /** How many confirmed entries count the same way. */
  times: number;
  /** For a person who comes up in entries that say no more than that. */
  mentioned?: MentionsDTO;
  /** For a place: the dishes that belong to it, with how you found them. The last one you had comes first. */
  dishes: ThingHit[];
  /** Confirmed entries linked to it in any way, newest first. */
  entries: EntryDTO[];
}

/** Sent back when a new thing has the same name as one already in the log, so you can say which you meant. */
export interface SameNameProblem {
  error: string;
  sameName: { id: string; kind: ThingSummary["kind"]; name: string; existing: ThingSummary[] }[];
}
