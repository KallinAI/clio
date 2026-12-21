import { z } from "zod";
import { partialDate } from "./dates.ts";
import { linkDetail, linkDetailProblems, linkRole } from "./links.ts";
import { thingDataByKind, thingKind } from "./things.ts";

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
  date: partialDate,
  title: z.string().min(1).optional(),
  body: z.string().optional(),
  links: z.array(importLink).optional(),
  tags: z.array(z.string().min(1)).optional(),
});

export const importRecord = z.discriminatedUnion("type", [importHeader, importThing, importEntry]);

export type ImportHeader = z.infer<typeof importHeader>;
export type ImportThing = z.infer<typeof importThing>;
export type ImportLink = z.infer<typeof importLink>;
export type ImportEntry = z.infer<typeof importEntry>;
export type ImportRecord = z.infer<typeof importRecord>;

/** Record types the format defines but this build does not load yet. */
const LATER_TYPES = new Set(["list", "gift"]);

export interface ImportLineError {
  line: number;
  message: string;
}

export interface ParsedImport {
  header: ImportHeader | null;
  things: { line: number; record: ImportThing }[];
  entries: { line: number; record: ImportEntry }[];
  errors: ImportLineError[];
}

/** Parses a whole file. Never throws: every problem is reported with its line number. */
export function parseImportText(text: string): ParsedImport {
  const out: ParsedImport = { header: null, things: [], entries: [], errors: [] };
  const lines = text.split(/\r?\n/);
  let sawFirstRecord = false;

  lines.forEach((raw, index) => {
    const line = index + 1;
    if (raw.trim() === "") return;

    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      out.errors.push({ line, message: "Not valid JSON" });
      return;
    }

    const type = typeof json === "object" && json !== null ? (json as { type?: unknown }).type : undefined;
    if (typeof type === "string" && LATER_TYPES.has(type)) {
      out.errors.push({ line, message: `Records of type "${type}" are not supported yet` });
      return;
    }

    const parsed = importRecord.safeParse(json);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const where = issue.path.length > 0 ? `${issue.path.join(".")}: ` : "";
        out.errors.push({ line, message: `${where}${issue.message}` });
      }
      return;
    }

    const record = parsed.data;
    if (!sawFirstRecord) {
      sawFirstRecord = true;
      if (record.type !== "header") {
        out.errors.push({ line, message: "The first line must be the header" });
      }
    }

    if (record.type === "header") {
      if (out.header) out.errors.push({ line, message: "Only one header is allowed" });
      else out.header = record;
    } else if (record.type === "thing") {
      out.things.push({ line, record });
    } else {
      out.entries.push({ line, record });
    }
  });

  if (!out.header && out.errors.every((e) => e.message !== "The first line must be the header")) {
    out.errors.push({ line: 1, message: "The first line must be the header" });
  }

  const seen = new Map<string, number>();
  for (const { line, record } of [...out.things, ...out.entries]) {
    const key = `${record.type}\u0000${record.id}`;
    const first = seen.get(key);
    if (first !== undefined) {
      out.errors.push({ line, message: `Duplicate ${record.type} id "${record.id}" (first used on line ${first})` });
    } else {
      seen.set(key, line);
    }
  }

  out.errors.sort((a, b) => a.line - b.line);
  return out;
}
