import { z } from "zod";
import type { ThingSummary } from "./api.ts";
import { eventRef, photoRef } from "./connections.ts";
import { entryDate, fullDate, partialDate } from "./dates.ts";
import { DAY_STATUSES } from "./days.ts";
import { linkDetail, linkDetailProblems, linkRole, REACTIONS } from "./links.ts";
import { listLine, listSuggests } from "./lists.ts";
import { mediaKind, noteLocation, noteStatus } from "./notes.ts";
import { PHOTOS_SOURCE, photoChoices } from "./photoHistory.ts";
import { DETAIL_KINDS, detailName } from "./tags.ts";
import { thingDataByKind, type ThingKind, thingKind, type WorkMedium } from "./things.ts";
import { timeline, timelineChoices, TIMELINE_SOURCE } from "./timeline.ts";

/**
 * The backfill format: one JSON object per line.
 * The first line is a header naming the source. Every other record has an `id`
 * that stays the same each time that source is exported, so re-importing is safe.
 *
 * An export of a log is written in it too, with everything you recorded or
 * answered. What only an export has to say is marked "Export" below.
 */

/** The source an export names. The ids in it are the log's own. This is what the app was called before, and files from then have to come in as well. */
export const EXPORT_SOURCE = "clio";
/** What the records are called in the zip file an export comes as. */
export const EXPORT_FILE = "log.jsonl";

const recordId = z.string().min(1).max(200);
const moment = z.iso.datetime({ offset: true });

export const importHeader = z.strictObject({
  type: z.literal("header"),
  format: z.literal(1),
  source: z
    .string()
    .min(1)
    .max(100)
    .regex(/^[a-z0-9][a-z0-9._-]*$/i, "Use letters, digits, dot, dash or underscore"),
});

export const importThing = z
  .strictObject({
    type: z.literal("thing"),
    id: recordId,
    kind: thingKind,
    name: z.string().min(1),
    aliases: z.array(z.string().min(1)).optional(),
    /** Fields for this kind. A dish may also carry `place`, the id of the place it belongs to. */
    data: z.record(z.string(), z.unknown()).optional(),
    /** Outside identifiers, such as {"isbn13": "..."}. Several of one sort as a list. */
    ids: z.record(z.string().min(1), z.union([z.string().min(1), z.array(z.string().min(1)).min(1)])).optional(),
    tags: z.array(z.string().min(1)).optional(),
  })
  .superRefine((thing, ctx) => {
    const data = { ...(thing.data ?? {}) };
    if (thing.kind === "dish" && "place" in data) {
      if (typeof data.place !== "string" || data.place.length === 0) {
        ctx.addIssue({ code: "custom", path: ["data", "place"], message: "Expected the id of a place" });
      }
      delete data.place;
    }
    const result = thingDataByKind[thing.kind].safeParse(data);
    if (!result.success) {
      for (const issue of result.error.issues) {
        ctx.addIssue({ code: "custom", path: ["data", ...issue.path], message: issue.message });
      }
    }
  });

/** Not as strict as the app about what a tag is called. One that came in from somewhere has to come in again. */
const tagName = z.string().trim().min(1);
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * What there is to say about a tag: what it is for, who puts it on, and what it
 * says more about. A tag needs none of this to be on something.
 */
export const importTag = z
  .strictObject({
    type: z.literal("tag"),
    id: recordId,
    name: tagName,
    about: z.string().trim().min(1).max(200).optional(),
    /** The assistant leaves it to you. */
    byHand: z.literal(true).optional(),
    /** In their order. An entry goes by the first one in a list. The ids are only in an export. */
    details: z.array(z.strictObject({ id: recordId.optional(), name: detailName, kind: z.enum(DETAIL_KINDS) })).optional(),
  })
  .superRefine(({ details = [] }, ctx) => {
    details.forEach(({ name }, at) => {
      if (details.findIndex((one) => sameName(one.name, name)) !== at) ctx.addIssue({ code: "custom", path: ["details", at], message: `Two details are called "${name}"` });
    });
  });

/** What an entry says for one detail of one of its tags. A detail that holds several things is there several times. */
export const importTagDetail = z
  .strictObject({
    tag: tagName,
    detail: detailName,
    thing: recordId.optional(),
    /** In place of a thing. Whoever writes is "me". */
    words: z.string().trim().min(1).max(300).optional(),
    /** Which of several things with that tag it is said of, counted from 0: who gave the scarf, and who the record. Left out for the first. */
    set: z.number().int().min(0).max(99).optional(),
  })
  .refine(({ thing, words }) => (thing === undefined) !== (words === undefined), { message: "Either a thing or words" });

export const importLink = z
  .strictObject({
    thing: recordId,
    role: linkRole,
    detail: linkDetail.optional(),
  })
  .superRefine((link, ctx) => {
    for (const message of linkDetailProblems(link.role, link.detail)) {
      ctx.addIssue({ code: "custom", path: ["detail"], message });
    }
  });

export const importEntry = z
  .strictObject({
    type: z.literal("entry"),
    id: recordId,
    /** As exactly as it is known. "unknown" for something you did without knowing when; it has to say so. */
    date: entryDate,
    title: z.string().min(1).optional(),
    body: z.string().optional(),
    links: z.array(importLink).optional(),
    tags: z.array(z.string().min(1)).optional(),
    /** What it says for the details of its tags: that a gift is for Mom. */
    tagDetails: z.array(importTagDetail).optional(),
    /** Export: when it was written down. */
    written: moment.optional(),
    /** Export: the photos in Immich and the calendar events it was built from. */
    photos: z.array(photoRef).optional(),
    events: z.array(eventRef).optional(),
    /** Export: the quick notes it was built from, or single files of them. */
    fromNotes: z.array(recordId).optional(),
    fromFiles: z.array(recordId).optional(),
  })
  .superRefine(({ tags = [], tagDetails = [] }, ctx) => {
    tagDetails.forEach(({ tag }, at) => {
      if (!tags.some((one) => sameName(one, tag))) ctx.addIssue({ code: "custom", path: ["tagDetails", at], message: `"${tag}" is not one of its tags` });
    });
  });

/** Something on a list. One that is only on it, with nothing else to say, is written as its id alone. */
export const importItem = z.preprocess(
  (item) => (typeof item === "string" ? { thing: item } : item),
  z
    .strictObject({
      thing: recordId.optional(),
      /** Plain words instead of a thing: "Passport" on a packing list. */
      line: listLine.optional(),
      note: z.string().min(1).max(2000).optional(),
      /** The person who suggested it. */
      suggestedBy: recordId.optional(),
      /** When it was ticked off, as exactly as that is known. */
      done: partialDate.optional(),
      reaction: z.enum(REACTIONS).optional(),
      /** The day it was put on the list. */
      added: fullDate.optional(),
      /** Export: the entry that did it, and the ones that did not, as you said when asked. */
      doneBy: recordId.optional(),
      notBy: z.array(recordId).optional(),
      /** Export: on a ranked list, its place is only a guess. */
      guess: z.literal(true).optional(),
      /** Export: the quick note that asked for it. */
      fromNote: recordId.optional(),
    })
    .superRefine((item, ctx) => {
      if ((item.thing === undefined) === (item.line === undefined)) ctx.addIssue({ code: "custom", message: "Either a thing or a line of plain words" });
    }),
);

export const importList = z
  .strictObject({
    type: z.literal("list"),
    id: recordId,
    name: z.string().trim().min(1).max(100),
    description: z.string().min(1).max(1000).optional(),
    ranked: z.boolean().optional(),
    ticksOff: z.boolean().optional(),
    suggests: listSuggests.optional(),
    /** It fills itself with whatever has this tag, and has no items of its own. */
    tag: tagName.optional(),
    /** In their order, the first on top. */
    items: z.array(importItem).default([]),
    /** Export: things you do not want on it, as you said when asked. */
    leaveOut: z.array(recordId).optional(),
    /** Export: which of two was better, the better one first, in the order you said so. */
    better: z.array(z.tuple([recordId, recordId])).optional(),
    /** Export: the quick note that asked for the list. */
    fromNote: recordId.optional(),
  })
  .superRefine((list, ctx) => {
    if (list.tag !== undefined && (list.items.length > 0 || list.ranked || list.ticksOff)) {
      ctx.addIssue({ code: "custom", path: ["tag"], message: "A list that fills itself from a tag has no items, is not ranked and does not tick off" });
    }
    const seen = new Set<string>();
    list.items.forEach(({ thing, line }, at) => {
      const what = thing ?? `line ${line?.toLowerCase()}`;
      if (seen.has(what)) ctx.addIssue({ code: "custom", path: ["items", at], message: `"${thing ?? line}" is on this list twice` });
      seen.add(what);
    });
  });

/** Export: what you told about a day, and whether you are done with it. */
export const importDay = z.strictObject({
  type: z.literal("day"),
  id: fullDate,
  status: z.enum(DAY_STATUSES),
  /** Exactly as you left it. */
  told: z.string().min(1).optional(),
  /** You said whether it was part of a trip, so you are not asked again. */
  tripSettled: z.literal(true).optional(),
});

/** Export: a quick note, with its photos and recordings. It is not read back in. */
export const importNote = z.strictObject({
  type: z.literal("note"),
  id: recordId,
  captured: moment,
  timezone: z.string().min(1),
  /** The date it was there at that moment. */
  day: fullDate,
  status: noteStatus,
  text: z.string().min(1).optional(),
  location: noteLocation.optional(),
  files: z
    .array(
      z.strictObject({
        id: recordId,
        kind: mediaKind,
        /** Where it is, next to this file. Left out when it never arrived. */
        file: z.string().min(1).optional(),
        durationMs: z.number().int().nonnegative().optional(),
        /** The words in a recording. */
        transcript: z.string().min(1).optional(),
      }),
    )
    .optional(),
});

const RECORDS = [importHeader, importThing, importTag, importEntry, importList, importDay, importNote] as const;
export const importRecord = z.discriminatedUnion("type", RECORDS);
/** What a line can be. */
const TYPES = RECORDS.map((record) => record.shape.type.value);

export type ImportHeader = z.infer<typeof importHeader>;
export type ImportThing = z.infer<typeof importThing>;
export type ImportTag = z.infer<typeof importTag>;
export type ImportTagDetail = z.infer<typeof importTagDetail>;
export type ImportLink = z.infer<typeof importLink>;
export type ImportEntry = z.infer<typeof importEntry>;
export type ImportItem = z.infer<typeof importItem>;
export type ImportList = z.infer<typeof importList>;
export type ImportDay = z.infer<typeof importDay>;
export type ImportNote = z.infer<typeof importNote>;
export type ImportRecord = z.infer<typeof importRecord>;

export interface ImportLineError {
  line: number;
  message: string;
}

export interface ParsedImport {
  header: ImportHeader | null;
  things: { line: number; record: ImportThing }[];
  tags: { line: number; record: ImportTag }[];
  entries: { line: number; record: ImportEntry }[];
  lists: { line: number; record: ImportList }[];
  days: { line: number; record: ImportDay }[];
  notes: { line: number; record: ImportNote }[];
  errors: ImportLineError[];
}

/** Parses a whole file. Never throws: every problem is reported with its line number. */
export function parseImportText(text: string): ParsedImport {
  const errors: ImportLineError[] = [];
  const records: { line: number; json: unknown }[] = [];
  text.split(/\r?\n/).forEach((raw, index) => {
    if (raw.trim() === "") return;
    try {
      records.push({ line: index + 1, json: JSON.parse(raw) });
    } catch {
      errors.push({ line: index + 1, message: "Not valid JSON" });
    }
  });
  return checkImport(records, errors);
}

/** Holds records against the format. Whatever turned another kind of file into them goes through here as well. */
export function checkImport(records: readonly { line: number; json: unknown }[], errors: readonly ImportLineError[] = []): ParsedImport {
  const out: ParsedImport = { header: null, things: [], tags: [], entries: [], lists: [], days: [], notes: [], errors: [...errors] };
  const NO_HEADER = "The first line must be the header";
  let sawFirstRecord = false;

  for (const { line, json } of records) {
    const type = typeof json === "object" && json !== null ? (json as { type?: unknown }).type : undefined;
    if (typeof type === "string" && !TYPES.some((one) => one === type)) {
      out.errors.push({ line, message: `There is no record of type "${type}"` });
      continue;
    }

    const parsed = importRecord.safeParse(json);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const where = issue.path.length > 0 ? `${issue.path.join(".")}: ` : "";
        out.errors.push({ line, message: `${where}${issue.message}` });
      }
      continue;
    }

    const record = parsed.data;
    if (!sawFirstRecord) {
      sawFirstRecord = true;
      if (record.type !== "header") out.errors.push({ line, message: NO_HEADER });
    }

    if (record.type === "header") {
      if (out.header) out.errors.push({ line, message: "Only one header is allowed" });
      else out.header = record;
    } else if (record.type === "thing") out.things.push({ line, record });
    else if (record.type === "tag") out.tags.push({ line, record });
    else if (record.type === "entry") out.entries.push({ line, record });
    else if (record.type === "list") out.lists.push({ line, record });
    else if (record.type === "day") out.days.push({ line, record });
    else out.notes.push({ line, record });
  }

  if (!out.header && out.errors.every(({ message }) => message !== NO_HEADER)) out.errors.push({ line: 1, message: NO_HEADER });

  const seen = new Map<string, number>();
  for (const { line, record } of [...out.things, ...out.tags, ...out.entries, ...out.lists, ...out.days, ...out.notes]) {
    const key = `${record.type}\u0000${record.id}`;
    const first = seen.get(key);
    if (first !== undefined) out.errors.push({ line, message: `Duplicate ${record.type} id "${record.id}" (first used on line ${first})` });
    else seen.set(key, line);
  }

  const tags = new Map<string, number>();
  for (const { line, record } of out.tags) {
    const name = record.name.toLowerCase();
    if (tags.has(name)) out.errors.push({ line, message: `"${record.name}" is the same tag as on line ${tags.get(name)}` });
    else tags.set(name, line);
  }

  out.errors.sort((a, b) => a.line - b.line);
  return out;
}

// ---------------------------------------------------------------------------
// Importing from the app
// ---------------------------------------------------------------------------

/** What a file can be: a Goodreads library export, or the format above. */
export const IMPORT_FORMATS = ["goodreads", "clio"] as const;
export type ImportFormat = (typeof IMPORT_FORMATS)[number];

/** The most one file may hold. Ten thousand books with reviews take less. */
export const MAX_IMPORT_CHARS = 20_000_000;

/**
 * What you said about names that are in the log already, by their id in the file:
 * which thing it is, or "new". And about entries that may be one you have, by the
 * id in the question: "same" leaves it out, "new" brings it in.
 */
const decisions = z.record(z.string(), z.union([z.uuid().toLowerCase(), z.literal("new"), z.literal("same")])).default({});

/** A file, what you want from the photos the server has just looked through, or a Timeline as the app read it with what you want from that. */
export const importRequest = z.discriminatedUnion("format", [
  z.strictObject({
    format: z.enum(IMPORT_FORMATS),
    filename: z.string().trim().min(1).max(200).optional(),
    text: z.string().min(1).max(MAX_IMPORT_CHARS),
    decisions,
  }),
  z.strictObject({ format: z.literal(PHOTOS_SOURCE), choices: photoChoices, decisions }),
  z.strictObject({ format: z.literal(TIMELINE_SOURCE), filename: z.string().trim().min(1).max(200).optional(), timeline, choices: timelineChoices, decisions }),
]);
export type ImportRequest = z.input<typeof importRequest>;

export interface ImportCounts {
  things: number;
  entries: number;
  lists: number;
  /** Things put on lists. */
  items: number;
  /** Days you told about or are done with. */
  days: number;
  tags: number;
}

/** A thing with a few words to tell it from another of the same name. */
export interface HintedThing extends ThingSummary {
  hint: string | null;
}

/** A new thing whose name is in the log already. Whether it is the same one is yours to say. */
export interface ImportCandidate {
  line: number;
  /** Its id in the file. */
  id: string;
  kind: ThingKind;
  name: string;
  hint: string | null;
  existing: HintedThing[];
  /** What it looks like: one of these, or "new". Null when that is anyone's guess. */
  likely: string | null;
  /** What you said, when you did. */
  decided: string | null;
}

/**
 * An entry about the same people, places or works as one there is already, in
 * other words: breakfast with Pat and dancing with Pat are both "with Pat" that
 * day. Whether it is the same is yours to say. What is not in any entry word for
 * word is never left out without being in here.
 */
export interface ImportDouble {
  line: number;
  /** What your answer goes by. */
  id: string;
  date: string;
  title: string | null;
  body: string | null;
  /** What there is: in the log, or further up in the same file. */
  existing: { date: string; title: string | null; body: string | null; inFile: boolean }[];
  /** What is done unless you say otherwise: "new" brings it in as well, "same" leaves it out. */
  likely: "new" | "same";
  decided: "new" | "same" | null;
}

/**
 * Something that was imported before and is different in the file now. For an
 * export, something in the log that is different in the file. The log keeps what it has.
 */
export interface ImportConflict {
  line: number;
  type: "thing" | "entry" | "list" | "item" | "day" | "tag";
  name: string;
  changes: { what: string; was: string | null; is: string | null }[];
  /** What it is in the log. */
  targetId: string;
}

export interface ImportedList {
  name: string;
  /** False when things go on a list you have already. */
  made: boolean;
  /** It fills itself with whatever has this tag. */
  tag: string | null;
  added: number;
  /** On it already. */
  there: number;
  /** Imported before, and no longer on this list in the file. They stay. */
  gone: number;
}

/** What an import did, or with `dryRun` what it would do. */
export interface ImportReport {
  /** Whether it went in, or could. */
  ok: boolean;
  dryRun: boolean;
  source: string | null;
  /** What is wrong with the file. Nothing goes in as long as there is anything. */
  errors: ImportLineError[];
  inserted: ImportCounts;
  /** Imported before, or in the log already. Left as it is. */
  skipped: ImportCounts;
  /** Things that are something you have. Nothing about that is changed. */
  matched: { things: number };
  candidates: ImportCandidate[];
  doubles: ImportDouble[];
  /** Names you settled in an import before, which your log has under another one: "Sam" is Sam Okafor. */
  settled: { name: string; is: string }[];
  conflicts: ImportConflict[];
  /** What the new things are, the most first. */
  kinds: { kind: ThingKind; medium: WorkMedium | null; count: number }[];
  lists: ImportedList[];
  /** The new entries: from when to when, how many have no date, and the latest few. */
  entries: { dated: { first: string; last: string } | null; undated: number; latest: { date: string; title: string | null }[] } | null;
  /** Quick notes in the file that are not in the log. They are not brought in. */
  notes: number;
  batchId: string | null;
}

/** An import that was done. */
export interface ImportBatchDTO {
  id: string;
  source: string;
  filename: string | null;
  createdAt: string;
  inserted: ImportCounts;
  /** Set when it was undone and something of it had to stay. */
  undoneAt: string | null;
}

/** What undoing an import took away, and what it left because you changed or used it since. */
export interface ImportUndoneDTO {
  removed: ImportCounts;
  /** A day goes by its date. */
  kept: { type: "thing" | "entry" | "list" | "day" | "tag"; id: string; name: string }[];
  imports: ImportBatchDTO[];
}
