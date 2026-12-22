import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  type ImportCandidate,
  type ImportConflict,
  type ImportCounts,
  type ImportedList,
  type ImportFormat,
  type ImportReport,
  type ImportThing,
  parseEntryDate,
  type ParsedImport,
  parseImportText,
  parsePartialDate,
  PASTED_SOURCE,
  ROLE_TARGET_KINDS,
  type ThingKind,
  UNKNOWN_DATE,
  type WorkData,
  type WorkMedium,
} from "@clio/schema";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { nearNames } from "../assist/match.ts";
import type { Db, DbOrTx } from "../db/client.ts";
import { entries, entryLinks, importBatches, importRecords, listItems, lists, thingIds, things, user } from "../db/schema.ts";
import { hintOf, KIND_WORDS, type NamedThing, sameNameThings, tagTargets } from "../things.ts";
import { readGoodreads } from "./goodreads.ts";
import { saidIn } from "./said.ts";

/**
 * Brings in records from a file. It only adds: what this source imported before
 * is left as it is, and when the file says something else about it now, that is
 * reported. Everything is worked out first, so a look at what would come in is
 * the same work without the writing, and a file with any problem changes nothing.
 */

export interface ImportOptions {
  /** Only says what would come in. */
  dryRun?: boolean;
  filename?: string | undefined;
  /** The app makes this up, so that the same import can be sent again. */
  batchId?: string;
  /** What names that are in the log already stand for, by their id in the file: a thing, or "new". */
  decisions?: Record<string, string>;
  /** Makes a new thing of every such name nothing was decided about. */
  allowNameMatches?: boolean;
}

const READERS: Record<ImportFormat, (text: string) => ParsedImport> = { goodreads: readGoodreads, clio: parseImportText };

/** Reads a file of any kind that can be imported. */
export const readImport = (format: ImportFormat, text: string): ParsedImport => READERS[format](text);

/** Imports a file in the format of this project. */
export const importText = (db: Db, ownerId: string, text: string, options: ImportOptions = {}) => importRecordsOf(db, ownerId, parseImportText(text), options);

const none = (): ImportCounts => ({ things: 0, entries: 0, lists: 0, items: 0 });

export async function importRecordsOf(db: Db, ownerId: string, parsed: ParsedImport, options: ImportOptions = {}): Promise<ImportReport> {
  const dryRun = options.dryRun ?? false;
  if (parsed.errors.length > 0 || !parsed.header) return { ...emptyReport(dryRun), source: parsed.header?.source ?? null, errors: parsed.errors };
  const { source } = parsed.header;

  return db.transaction(async (tx) => {
    const batchId = options.batchId ?? randomUUID();
    if (!dryRun) {
      // One import at a time, or two of the same file would both find nothing there yet.
      await tx.select({ id: user.id }).from(user).where(eq(user.id, ownerId)).for("no key update");
      const [before] = await tx.select().from(importBatches).where(eq(importBatches.id, batchId));
      if (before) {
        if (before.ownerId !== ownerId) return { ...emptyReport(dryRun), source, errors: [{ line: 1, message: "That could not be saved. Please try again." }] };
        // The same import again, because its answer got lost on the way.
        return { ...emptyReport(dryRun), ok: true, source, ...before.counts, batchId };
      }
    }

    const days = [...new Set(parsed.entries.map(({ record }) => record.date))];
    const { report, rows } = plan(await readLog(tx, ownerId, source, days), parsed, options);
    if (!report.ok || dryRun) return report;

    const { inserted, skipped, matched } = report;
    await tx.insert(importBatches).values({ id: batchId, ownerId, source, filename: options.filename ?? null, counts: { inserted, skipped, matched } });
    const from = { ownerId, source, importBatchId: batchId };
    // Dishes point at places and come last in their rows, so every place is there before its dishes.
    await insertAll(tx, things, rows.things.map((row) => ({ ...row, ...from })));
    await insertAll(tx, thingIds, rows.thingIds);
    await insertAll(tx, entries, rows.entries.map((row) => ({ ...row, ...from, status: "confirmed" as const })));
    await insertAll(tx, entryLinks, rows.links);
    await insertAll(tx, lists, rows.lists.map((row) => ({ ...row, ownerId })));
    await insertAll(tx, listItems, rows.items);
    await tagTargets(tx, ownerId, "thing", rows.thingTags);
    await tagTargets(tx, ownerId, "entry", rows.entryTags);
    const records = rows.records.map((row) => ({ ...row, batchId, ownerId, source }));
    // A thing that was imported before and is gone since is made again, and its record says what it is now.
    const again = records.filter(({ type }) => type === "thing").map(({ sourceId }) => sourceId);
    for (const some of inChunks(again)) {
      await tx.delete(importRecords).where(and(eq(importRecords.ownerId, ownerId), eq(importRecords.source, source), eq(importRecords.type, "thing"), inArray(importRecords.sourceId, some)));
    }
    await insertAll(tx, importRecords, records);
    return { ...report, batchId };
  });
}

const emptyReport = (dryRun: boolean): ImportReport => ({
  ok: false,
  dryRun,
  source: null,
  errors: [],
  inserted: none(),
  skipped: none(),
  matched: { things: 0 },
  candidates: [],
  settled: [],
  conflicts: [],
  kinds: [],
  lists: [],
  entries: null,
  batchId: null,
});

/** Few enough rows for one statement, whatever the table. */
const AT_ONCE = 500;
const inChunks = <T>(all: readonly T[]) => Array.from({ length: Math.ceil(all.length / AT_ONCE) }, (_, at) => all.slice(at * AT_ONCE, (at + 1) * AT_ONCE));

async function insertAll<T extends PgTable>(tx: DbOrTx, table: T, rows: T["$inferInsert"][]): Promise<void> {
  for (const some of inChunks(rows)) await tx.insert(table).values(some);
}

// ---------------------------------------------------------------------------
// What is in the log already
// ---------------------------------------------------------------------------

type RecordType = (typeof importRecords.$inferSelect)["type"];
const recordKey = (type: RecordType, sourceId: string) => `${type}\u0000${sourceId}`;
const itemKey = (list: string, thing: string) => JSON.stringify([list, thing]);

interface MyThing extends NamedThing {
  data: Record<string, unknown>;
  hint: string | null;
}
interface MyList {
  id: string;
  name: string;
  /** What is on it, by thing. */
  items: Map<string, string>;
  /** The place of the last one. */
  last: number;
  made: boolean;
}
type Log = Awaited<ReturnType<typeof readLog>>;

/** `dates` are the ones entries come in with. */
async function readLog(tx: DbOrTx, ownerId: string, source: string, dates: string[]) {
  const mine: MyThing[] = (
    await tx
      .select({ id: things.id, kind: things.kind, name: things.name, aliases: things.aliases, placeId: things.placeId, data: things.data })
      .from(things)
      .where(eq(things.ownerId, ownerId))
      .orderBy(things.name, things.id)
  ).map((thing) => ({ ...thing, hint: null }));
  const byId = new Map(mine.map((thing) => [thing.id, thing]));
  for (const thing of mine) thing.hint = hintOf(thing, thing.placeId ? (byId.get(thing.placeId)?.name ?? null) : null);

  const ids = await tx
    .select({ thingId: thingIds.thingId, source: thingIds.source, externalId: thingIds.externalId })
    .from(thingIds)
    .innerJoin(things, eq(things.id, thingIds.thingId))
    .where(eq(things.ownerId, ownerId))
    .orderBy(things.createdAt, things.id);
  const records = await tx
    .select({ type: importRecords.type, sourceId: importRecords.sourceId, record: importRecords.record, targetId: importRecords.targetId })
    .from(importRecords)
    .where(and(eq(importRecords.ownerId, ownerId), eq(importRecords.source, source)));
  const listRows = await tx
    .select({ id: lists.id, name: lists.name, itemId: listItems.id, thingId: listItems.thingId, position: listItems.position })
    .from(lists)
    .leftJoin(listItems, eq(listItems.listId, lists.id))
    .where(eq(lists.ownerId, ownerId));
  const listsById = new Map<string, MyList>();
  for (const { id, name, itemId, thingId, position } of listRows) {
    const list = listsById.get(id) ?? { id, name, items: new Map(), last: 0, made: false };
    if (itemId && thingId && position !== null) {
      list.last = list.items.size > 0 ? Math.max(list.last, position) : position;
      list.items.set(thingId, itemId);
    }
    listsById.set(id, list);
  }
  const days = dates.flatMap((date) => parseEntryDate(date)?.day ?? []);
  const hasUndated = dates.includes(UNKNOWN_DATE);
  const sameDays =
    dates.length > 0
      ? await tx
          .select({
            id: entries.id,
            day: entries.day,
            precision: entries.datePrecision,
            title: entries.title,
            body: entries.body,
            // With the tables named, because a query of one table writes its columns without.
            links: sql<string[]>`array(select l.role || ' ' || l.thing_id from entry_links l where l.entry_id = entries.id)`,
          })
          .from(entries)
          .where(
            and(eq(entries.ownerId, ownerId), eq(entries.status, "confirmed"), or(sql`${entries.day} = any(${sql.param(days)}::date[])`, hasUndated ? eq(entries.datePrecision, "unknown") : undefined)),
          )
      : [];
  // What you did, whenever that was. Having begun a book is not having read it.
  const did = hasUndated
    ? await tx
        .select({ id: entries.id, links: sql<string[]>`array_agg(${entryLinks.role} || ' ' || ${entryLinks.thingId})` })
        .from(entries)
        .innerJoin(entryLinks, eq(entryLinks.entryId, entries.id))
        .where(and(eq(entries.ownerId, ownerId), eq(entries.status, "confirmed"), sql`coalesce(${entryLinks.detail} ->> 'progress', '') not in ('started', 'continued')`))
        .groupBy(entries.id)
    : [];

  return {
    things: mine,
    byId,
    byOutsideId: Map.groupBy(ids, ({ source: from, externalId }) => `${from}:${externalId}`),
    records: new Map(records.map((row) => [recordKey(row.type, row.sourceId), row])),
    lists: listsById,
    sameDays: Map.groupBy(sameDays, ({ day, precision }) => `${precision} ${day}`),
    did,
  };
}

// ---------------------------------------------------------------------------
// Working out what comes in
// ---------------------------------------------------------------------------

type New<T extends PgTable, K extends keyof T["$inferInsert"]> = Omit<T["$inferInsert"], K>;

interface Rows {
  things: New<typeof things, "ownerId">[];
  thingIds: (typeof thingIds.$inferInsert)[];
  entries: New<typeof entries, "ownerId">[];
  links: (typeof entryLinks.$inferInsert)[];
  lists: New<typeof lists, "ownerId">[];
  items: (typeof listItems.$inferInsert)[];
  thingTags: { id: string; names: string[] }[];
  entryTags: { id: string; names: string[] }[];
  records: New<typeof importRecords, "ownerId" | "source" | "batchId">[];
}

/** How many of the new entries a report names. */
const LATEST = 5;

function plan(log: Log, parsed: ParsedImport, options: ImportOptions): { report: ImportReport; rows: Rows } {
  const report = { ...emptyReport(options.dryRun ?? false), source: parsed.header?.source ?? null };
  const { errors, inserted, skipped, matched, candidates, settled, conflicts } = report;
  /** Notes are written by hand: they call someone by the first name, and say one thing about a book here and another there. */
  const byHand = report.source === PASTED_SOURCE;
  const rows: Rows = { things: [], thingIds: [], entries: [], links: [], lists: [], items: [], thingTags: [], entryTags: [], records: [] };

  /** What each thing of the file is, by its id there. */
  const resolved = new Map<string, { id: string; kind: ThingKind; name: string }>();
  const names = new Map(parsed.things.map(({ record }) => [record.id, record.name]));
  const lookUp = (fileId: string) => {
    const here = resolved.get(fileId);
    if (here || names.has(fileId)) return here;
    // Something an earlier file of this source brought in.
    return log.byId.get(log.records.get(recordKey("thing", fileId))?.targetId ?? "");
  };
  const nameOf = (fileId: string) => names.get(fileId) ?? lookUp(fileId)?.name ?? fileId;

  /** Notes what a record became. One that was here before is only held against what the file said then. */
  function knownBefore(type: RecordType, sourceId: string, record: object, about: { line: number; name: string }): boolean {
    const before = log.records.get(recordKey(type, sourceId));
    if (!before) return false;
    const now: unknown = JSON.parse(JSON.stringify(record));
    if (before.record === null || isDeepStrictEqual(before.record, now)) skipped[COUNTED[type]] += 1;
    else {
      const [was, is] = [saidIn(type, before.record, nameOf), saidIn(type, now as Record<string, unknown>, nameOf)];
      const changes = [...new Set([...was.keys(), ...is.keys()])].flatMap((what) => {
        const [then, since] = [was.get(what) ?? null, is.get(what) ?? null];
        // That a note does not say who wrote a book this time is no change.
        const isGap = byHand && type === "thing" && (then === null || since === null);
        return then === since || isGap ? [] : [{ what, was: then, is: since }];
      });
      const conflict: ImportConflict = { ...about, type, changes, targetId: before.targetId };
      if (byHand && type === "thing" && changes.length === 0) skipped.things += 1;
      else conflicts.push(conflict);
    }
    return true;
  }
  const remember = (type: RecordType, sourceId: string, record: object, targetId: string, made: boolean) => {
    rows.records.push({ type, sourceId, record: record as Record<string, unknown>, targetId, made });
  };

  const kinds = new Map<string, ImportReport["kinds"][number]>();
  // Dishes point at places, so places and everything else go first.
  for (const { line, record } of [...parsed.things.filter((t) => t.record.kind !== "dish"), ...parsed.things.filter((t) => t.record.kind === "dish")]) {
    const known = log.byId.get(log.records.get(recordKey("thing", record.id))?.targetId ?? "");
    if (known) {
      if (known.kind !== record.kind) {
        errors.push({ line, message: `"${record.id}" was imported before as a ${known.kind}, not a ${record.kind}` });
        continue;
      }
      knownBefore("thing", record.id, record, { line, name: known.name });
      if (byHand && norm(known.name) !== norm(record.name)) settled.push({ name: record.name, is: known.name });
      resolved.set(record.id, known);
      continue;
    }

    const { place: placeInFile, ...data } = record.data ?? {};
    let placeId: string | null = null;
    if (record.kind === "dish" && typeof placeInFile === "string") {
      const place = lookUp(placeInFile);
      if (place?.kind !== "place") {
        errors.push({ line, message: place ? `data.place: "${placeInFile}" is a ${place.kind}, not a place` : `data.place: no place with id "${placeInFile}"` });
        continue;
      }
      placeId = place.id;
    }

    const isOne = (thing: { id: string; kind: ThingKind; name: string }) => {
      resolved.set(record.id, thing);
      matched.things += 1;
      remember("thing", record.id, record, thing.id, false);
    };
    const twin = Object.entries(record.ids ?? {})
      .flatMap(([source, externalId]) => log.byOutsideId.get(`${source}:${externalId}`) ?? [])
      .flatMap(({ thingId }) => log.byId.get(thingId) ?? [])
      .find(({ kind }) => kind === record.kind);
    if (twin) {
      isOne(twin);
      continue;
    }

    const exact = sameNameThings(log.things, { kind: record.kind, name: record.name, aliases: record.aliases, placeId });
    const isShort = byHand && exact.length === 0 && (record.kind === "person" || record.kind === "place");
    const namesakes = isShort ? nearNames(log.things, { kind: record.kind, name: record.name, placeId }) : exact;
    let decided = options.decisions?.[record.id] ?? null;
    if (decided && decided !== "new" && log.byId.get(decided)?.kind !== record.kind) {
      errors.push({ line, message: `"${record.name}" was said to be something that is not a ${KIND_WORDS[record.kind]} in your log` });
      continue;
    }
    if (namesakes.length > 0) {
      const likely = likelyOne(record, namesakes);
      const candidate: ImportCandidate = {
        line,
        id: record.id,
        kind: record.kind,
        name: record.name,
        hint: hintOf({ kind: record.kind, data }, placeInFile ? nameOf(String(placeInFile)) : null),
        existing: namesakes.map(({ id, kind, name, hint }) => ({ id, kind, name, hint })),
        likely,
        decided,
      };
      candidates.push(candidate);
      // A look counts what is likely, until you say otherwise.
      if (options.dryRun) decided ??= likely;
    }
    const same = decided && decided !== "new" ? log.byId.get(decided) : undefined;
    if (same) {
      isOne(same);
      continue;
    }

    const id = randomUUID();
    resolved.set(record.id, { id, kind: record.kind, name: record.name });
    rows.things.push({ id, kind: record.kind, name: record.name, aliases: record.aliases ?? [], data, placeId, sourceId: record.id });
    rows.thingIds.push(...Object.entries(record.ids ?? {}).map(([source, externalId]) => ({ thingId: id, source, externalId })));
    if (record.tags) rows.thingTags.push({ id, names: record.tags });
    remember("thing", record.id, record, id, true);
    inserted.things += 1;
    const medium = record.kind === "work" ? ((data.medium as WorkMedium | undefined) ?? null) : null;
    const kind = kinds.get(`${record.kind} ${medium}`) ?? { kind: record.kind, medium, count: 0 };
    kind.count += 1;
    kinds.set(`${record.kind} ${medium}`, kind);
  }
  report.kinds = [...kinds.values()].sort((a, b) => b.count - a.count);

  const fresh: { day: string | null; date: string; title: string | null }[] = [];
  // The ones without a date come after the others, because they add nothing to one that says when.
  const isUndated = ({ record }: (typeof parsed.entries)[number]) => record.date === UNKNOWN_DATE;
  for (const { line, record } of [...parsed.entries.filter((one) => !isUndated(one)), ...parsed.entries.filter(isUndated)]) {
    // One you deleted since does not come back.
    if (knownBefore("entry", record.id, record, { line, name: record.title ?? record.date })) continue;

    const links: Rows["links"] = [];
    const entryId = randomUUID();
    const problems = (record.links ?? []).flatMap((link, position): string[] => {
      const target = lookUp(link.thing);
      if (!target) return [`links.${position}.thing: nothing with id "${link.thing}"`];
      if (!ROLE_TARGET_KINDS[link.role].includes(target.kind)) return [`links.${position}: role "${link.role}" cannot point at a ${target.kind} ("${link.thing}")`];
      // Two names in the file can be one thing in the log.
      if (!links.some(({ thingId, role }) => thingId === target.id && role === link.role)) {
        links.push({ entryId, thingId: target.id, role: link.role, detail: link.detail ?? {}, position });
      }
      return [];
    });
    if (problems.length > 0) {
      // Something it needs could not be read either, and that is said already.
      errors.push(...problems.map((message) => ({ line, message })));
      continue;
    }

    const when = parseEntryDate(record.date);
    if (!when) throw new Error(`Line ${line}: the date passed the check but could not be read`);
    const [title, body] = [record.title ?? null, record.body ?? null];
    const its = links.map(({ role, thingId }) => `${role} ${thingId}`);
    const hasIts = (entry: { links: string[] }) => its.length > 0 && its.every((link) => entry.links.includes(link));
    // The same thing done on the same day was written down by hand already. Without a date, having done it at all is enough.
    const already =
      log.sameDays.get(`${when.datePrecision} ${when.day}`)?.find((entry) => (its.length > 0 ? hasIts(entry) : entry.title === title && entry.body === body)) ??
      (when.day === null ? log.did.find(hasIts) : undefined);
    remember("entry", record.id, record, already?.id ?? entryId, !already);
    if (already) {
      skipped.entries += 1;
      continue;
    }
    rows.entries.push({ id: entryId, ...when, title, body, sourceId: record.id });
    rows.links.push(...links);
    if (record.tags) rows.entryTags.push({ id: entryId, names: record.tags });
    inserted.entries += 1;
    fresh.push({ day: when.day, date: record.date, title });
    const finished = links.filter(({ detail }) => detail?.progress !== "started" && detail?.progress !== "continued");
    log.did.push({ id: entryId, links: finished.map(({ role, thingId }) => `${role} ${thingId}`) });
  }
  if (fresh.length > 0) {
    const dated = fresh.flatMap(({ day, ...one }) => (day === null ? [] : [{ day, ...one }])).sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
    const undated = fresh.filter(({ day }) => day === null);
    const [newest, oldest] = [dated[0], dated.at(-1)];
    report.entries = {
      dated: newest && oldest ? { first: oldest.date, last: newest.date } : null,
      undated: undated.length,
      latest: [...dated, ...undated].slice(0, LATEST).map(({ date, title }) => ({ date, title })),
    };
  }

  for (const { line, record } of parsed.lists) {
    const { items, ...itself } = record;
    const about = { line, name: record.name };
    const before = knownBefore("list", record.id, itself, about);
    let list = before ? log.lists.get(log.records.get(recordKey("list", record.id))?.targetId ?? "") : [...log.lists.values()].find(({ name }) => name.toLowerCase() === record.name.toLowerCase());
    if (before && !list) {
      // You deleted this list since, so nothing goes on it.
      skipped.items += items.length;
      continue;
    }
    if (!before) {
      if (list) skipped.lists += 1;
      else {
        list = { id: randomUUID(), name: record.name, items: new Map(), last: 0, made: true };
        log.lists.set(list.id, list);
        rows.lists.push({
          id: list.id,
          name: record.name,
          description: record.description ?? null,
          ranked: record.ranked ?? false,
          ticksOff: record.ticksOff ?? false,
          suggests: record.suggests ?? null,
        });
        inserted.lists += 1;
      }
      remember("list", record.id, itself, list.id, list.made);
    }
    if (!list) continue;

    const went: ImportedList = { name: list.name, made: list.made, added: 0, there: 0, gone: 0 };
    const inFile = new Set<string>();
    items.forEach((item, at) => {
      const thing = lookUp(item.thing);
      const friend = item.suggestedBy === undefined ? null : lookUp(item.suggestedBy);
      if (!thing) errors.push({ line, message: `items.${at}: nothing with id "${item.thing}"` });
      if (friend !== null && friend?.kind !== "person") errors.push({ line, message: `items.${at}.suggestedBy: no person with id "${item.suggestedBy}"` });
      if (!thing || (friend !== null && friend?.kind !== "person")) return;

      const sourceId = itemKey(record.id, item.thing);
      inFile.add(sourceId);
      if (knownBefore("item", sourceId, item, { line, name: `${thing.name} on ${list.name}` })) {
        went.there += 1;
        return;
      }
      const there = list.items.get(thing.id);
      if (there) {
        skipped.items += 1;
        went.there += 1;
        remember("item", sourceId, item, there, false);
        return;
      }
      const id = randomUUID();
      const done = item.done === undefined ? null : parsePartialDate(item.done);
      list.last += 1;
      list.items.set(thing.id, id);
      rows.items.push({
        id,
        listId: list.id,
        thingId: thing.id,
        position: list.last,
        note: item.note ?? null,
        suggestedBy: friend?.id ?? null,
        doneOn: done?.date ?? null,
        donePrecision: done?.precision ?? null,
        reaction: item.reaction ?? null,
        // Noon there is the same date nearly everywhere. Both times alike say that nothing was done with it since.
        ...(item.added === undefined ? {} : { createdAt: new Date(`${item.added}T12:00:00Z`), updatedAt: new Date(`${item.added}T12:00:00Z`) }),
      });
      remember("item", sourceId, item, id, true);
      inserted.items += 1;
      went.added += 1;
    });
    for (const { type, sourceId, targetId } of log.records.values()) {
      if (type === "item" && !inFile.has(sourceId) && sourceId.startsWith(`[${JSON.stringify(record.id)},`) && [...list.items.values()].includes(targetId)) went.gone += 1;
    }
    report.lists.push(went);
  }

  errors.sort((a, b) => a.line - b.line);
  // Whether two of a name are one is never decided here.
  const undecided = candidates.some(({ decided }) => decided === null) && !report.dryRun && !options.allowNameMatches;
  report.ok = errors.length === 0 && !undecided;
  return { report, rows };
}

const COUNTED: Record<RecordType, keyof ImportCounts> = { thing: "things", entry: "entries", list: "lists", item: "items" };

const norm = (text: string) => text.trim().toLowerCase();
const text = (value: unknown) => (typeof value === "string" ? norm(value) : "");
/** The words of the names of whoever made something, to tell that "Bourdain, Anthony" and "Anthony Bourdain" are one. */
const makers = (data: Record<string, unknown>) => ((data as Partial<WorkData>).creators ?? []).flatMap((name) => norm(name).match(/\p{L}{3,}/gu) ?? []);

/** Which of your things of that name a new one most likely is, or "new" when it cannot be any of them. */
function likelyOne(record: ImportThing, namesakes: readonly MyThing[]): string | null {
  const data = record.data ?? {};
  const both = (key: string, mine: Record<string, unknown>) => text(data[key]) !== "" && text(mine[key]) !== "";
  const fits = namesakes.flatMap((mine) => {
    if (record.kind === "work") {
      if (both("medium", mine.data) && data.medium !== mine.data.medium) return [];
      const [theirs, his] = [makers(data), makers(mine.data)];
      const known = theirs.length > 0 && his.length > 0;
      if (known && !theirs.some((word) => his.includes(word))) return [];
      if (known) return [{ mine, sure: true }];
    }
    for (const key of record.kind === "place" ? ["city", "country"] : record.kind === "person" ? ["birthday"] : []) {
      if (both(key, mine.data) && text(data[key]) !== text(mine.data[key])) return [];
    }
    // Known by the same first name only is not much to go on.
    return [{ mine, sure: norm(mine.name) === norm(record.name) }];
  });
  if (fits.length === 0) return "new";
  const [one] = fits;
  return fits.length === 1 && one?.sure ? one.mine.id : null;
}
