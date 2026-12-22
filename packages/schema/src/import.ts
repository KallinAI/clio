import { z } from "zod";
import type { ThingSummary } from "./api.ts";
import { entryDate, isDay, partialDate } from "./dates.ts";
import { linkDetail, linkDetailProblems, linkRole, REACTIONS } from "./links.ts";
import { listSuggests } from "./lists.ts";
import { thingDataByKind, type ThingKind, thingKind, type WorkMedium } from "./things.ts";

/**
 * The backfill format: one JSON object per line.
 * The first line is a header naming the source. Every other record has an `id`
 * that stays the same each time that source is exported, so re-importing is safe.
 */

const recordId = z.string().min(1).max(200);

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
    /** Outside identifiers, such as {"isbn13": "..."} or {"tmdb": "..."}. */
    ids: z.record(z.string().min(1), z.string().min(1)).optional(),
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

export const importEntry = z.strictObject({
  type: z.literal("entry"),
  id: recordId,
  /** As exactly as it is known. "unknown" for something you did without knowing when; it has to say so. */
  date: entryDate,
  title: z.string().min(1).optional(),
  body: z.string().optional(),
  links: z.array(importLink).optional(),
  tags: z.array(z.string().min(1)).optional(),
});

/** Something on a list. One that is only on it, with nothing else to say, is written as its id alone. */
export const importItem = z.preprocess(
  (item) => (typeof item === "string" ? { thing: item } : item),
  z.strictObject({
    thing: recordId,
    note: z.string().min(1).max(2000).optional(),
    /** The person who suggested it. */
    suggestedBy: recordId.optional(),
    /** When it was ticked off, as exactly as that is known. */
    done: partialDate.optional(),
    reaction: z.enum(REACTIONS).optional(),
    /** The day it was put on the list. */
    added: z.string().refine(isDay, { message: "Expected YYYY-MM-DD" }).optional(),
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
    /** In their order, the first on top. */
    items: z.array(importItem).default([]),
  })
  .superRefine((list, ctx) => {
    const seen = new Set<string>();
    list.items.forEach(({ thing }, at) => {
      if (seen.has(thing)) ctx.addIssue({ code: "custom", path: ["items", at], message: `"${thing}" is on this list twice` });
      seen.add(thing);
    });
  });

export const importRecord = z.discriminatedUnion("type", [importHeader, importThing, importEntry, importList]);

export type ImportHeader = z.infer<typeof importHeader>;
export type ImportThing = z.infer<typeof importThing>;
export type ImportLink = z.infer<typeof importLink>;
export type ImportEntry = z.infer<typeof importEntry>;
export type ImportItem = z.infer<typeof importItem>;
export type ImportList = z.infer<typeof importList>;
export type ImportRecord = z.infer<typeof importRecord>;

/** Record types the format defines but this build does not load yet. */
const LATER_TYPES = new Set(["gift"]);

export interface ImportLineError {
  line: number;
  message: string;
}

export interface ParsedImport {
  header: ImportHeader | null;
  things: { line: number; record: ImportThing }[];
  entries: { line: number; record: ImportEntry }[];
  lists: { line: number; record: ImportList }[];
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
  const out: ParsedImport = { header: null, things: [], entries: [], lists: [], errors: [...errors] };
  const NO_HEADER = "The first line must be the header";
  let sawFirstRecord = false;

  for (const { line, json } of records) {
    const type = typeof json === "object" && json !== null ? (json as { type?: unknown }).type : undefined;
    if (typeof type === "string" && LATER_TYPES.has(type)) {
      out.errors.push({ line, message: `Records of type "${type}" are not supported yet` });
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
    else if (record.type === "entry") out.entries.push({ line, record });
    else out.lists.push({ line, record });
  }

  if (!out.header && out.errors.every(({ message }) => message !== NO_HEADER)) out.errors.push({ line: 1, message: NO_HEADER });

  const seen = new Map<string, number>();
  for (const { line, record } of [...out.things, ...out.entries, ...out.lists]) {
    const key = `${record.type}\u0000${record.id}`;
    const first = seen.get(key);
    if (first !== undefined) out.errors.push({ line, message: `Duplicate ${record.type} id "${record.id}" (first used on line ${first})` });
    else seen.set(key, line);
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

export const importRequest = z.strictObject({
  format: z.enum(IMPORT_FORMATS),
  filename: z.string().trim().min(1).max(200).optional(),
  text: z.string().min(1).max(MAX_IMPORT_CHARS),
  /** What you said about names that are in the log already, by their id in the file: which thing it is, or "new". */
  decisions: z.record(z.string(), z.union([z.uuid().toLowerCase(), z.literal("new")])).default({}),
});
export type ImportRequest = z.input<typeof importRequest>;

export interface ImportCounts {
  things: number;
  entries: number;
  lists: number;
  /** Things put on lists. */
  items: number;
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

/** Something that was imported before and is different in the file now. The log keeps what it has. */
export interface ImportConflict {
  line: number;
  type: "thing" | "entry" | "list" | "item";
  name: string;
  changes: { what: string; was: string | null; is: string | null }[];
  /** What it is in the log. */
  targetId: string;
}

export interface ImportedList {
  name: string;
  /** False when things go on a list you have already. */
  made: boolean;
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
  /** Names you settled in an import before, which your log has under another one: "Sam" is Sam Okafor. */
  settled: { name: string; is: string }[];
  conflicts: ImportConflict[];
  /** What the new things are, the most first. */
  kinds: { kind: ThingKind; medium: WorkMedium | null; count: number }[];
  lists: ImportedList[];
  /** The new entries: from when to when, how many have no date, and the latest few. */
  entries: { dated: { first: string; last: string } | null; undated: number; latest: { date: string; title: string | null }[] } | null;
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
  kept: { type: "thing" | "entry" | "list"; id: string; name: string }[];
  imports: ImportBatchDTO[];
}
