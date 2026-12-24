import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  type DetailKind,
  type EntryPrecision,
  EXPORT_SOURCE,
  formatEntryDate,
  type ImportCandidate,
  type ImportCounts,
  type ImportDouble,
  type ImportedList,
  type ImportFormat,
  type ImportItem,
  type ImportReport,
  type ImportThing,
  isOfNote,
  parseEntryDate,
  type ParsedImport,
  parseImportText,
  parsePartialDate,
  PASTED_SOURCE,
  PHOTOS_SOURCE,
  ROLE_TARGET_KINDS,
  type ThingKind,
  TIMELINE_SOURCE,
  UNKNOWN_DATE,
  type WorkData,
  type WorkMedium,
} from "@forget-me-not/schema";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { nearNames } from "../assist/match.ts";
import type { Db, DbOrTx } from "../db/client.ts";
import {
  comparisons,
  days,
  entries,
  entryEvents,
  entryLinks,
  entryPhotos,
  entrySources,
  importBatches,
  importRecords,
  listItems,
  lists,
  media,
  notes,
  tagDetails,
  taggingValues,
  tags,
  thingIds,
  things,
  user,
} from "../db/schema.ts";
import { settleNotes } from "../placing.ts";
import { recordsNow } from "../export/log.ts";
import { hintOf, KIND_WORDS, type NamedThing, sameNameThings, tagTargets } from "../things.ts";
import { hasWords, isDeed, ownWords } from "./doubles.ts";
import { readGoodreads } from "./goodreads.ts";
import { inShort, saidIn } from "./said.ts";
import { type MyTag, tagsOf } from "./tags.ts";

/**
 * Brings in records from a file. It only adds: what this source imported before
 * is left as it is, and when the file says something else about it now, that is
 * reported. Everything is worked out first, so a look at what would come in is
 * the same work without the writing, and a file with any problem changes nothing.
 *
 * An export of a log (source "clio") names everything by the ids it had there,
 * and keeps them where it can. So whatever has the id of something in the log is
 * that very thing, and what was deleted since comes back.
 *
 * What the photos in Immich showed (source "immich", made by photos.ts) and
 * where Google's Timeline says you were (timeline.ts) points at people and
 * places the log has by their ids in it.
 */

export interface ImportOptions {
  /** Only says what would come in. */
  dryRun?: boolean;
  filename?: string | undefined;
  /** The app makes this up, so that the same import can be sent again. */
  batchId?: string;
  /** What names that are in the log already stand for, by their id in the file: a thing, or "new". And whether an entry is one there is, by the id of the question: "same", or "new". */
  decisions?: Record<string, string>;
  /** Makes a new thing of every such name nothing was decided about. */
  allowNameMatches?: boolean;
}

const READERS: Record<ImportFormat, (text: string) => ParsedImport> = { goodreads: readGoodreads, clio: parseImportText };

/** Reads a file of any kind that can be imported. */
export const readImport = (format: ImportFormat, text: string): ParsedImport => READERS[format](text);

/** Imports a file in the format of this project. */
export const importText = (db: Db, ownerId: string, text: string, options: ImportOptions = {}) => importRecordsOf(db, ownerId, parseImportText(text), options);

export const noCounts = (): ImportCounts => ({ things: 0, entries: 0, lists: 0, items: 0, days: 0, tags: 0 });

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
        const { inserted, skipped, matched } = before.counts;
        return { ...emptyReport(dryRun), ok: true, source, inserted: { ...noCounts(), ...inserted }, skipped: { ...noCounts(), ...skipped }, matched, batchId };
      }
    }

    const { report, rows } = plan(await readLog(tx, ownerId, source, parsed), parsed, options);
    if (!report.ok || dryRun) return report;

    const { inserted, skipped, matched } = report;
    await tx.insert(importBatches).values({ id: batchId, ownerId, source, filename: options.filename ?? null, counts: { inserted, skipped, matched } });
    const from = { ownerId, source, importBatchId: batchId };
    // Dishes point at places and come last in their rows, so every place is there before its dishes.
    await insertAll(tx, things, rows.things.map((row) => ({ ...row, ...from })));
    await insertAll(tx, thingIds, rows.thingIds);
    await insertAll(tx, entries, rows.entries.map((row) => ({ ...row, ...from, status: "confirmed" as const })));
    await insertAll(tx, entryLinks, rows.links);
    await insertAll(tx, entryPhotos, rows.photos);
    await insertAll(tx, entryEvents, rows.events);
    await insertAll(tx, entrySources, rows.sources);
    await insertAll(tx, tags, rows.tags.map((row) => ({ ...row, ownerId })));
    await insertAll(tx, tagDetails, rows.tagDetails);
    await insertAll(tx, lists, rows.lists.map((row) => ({ ...row, ownerId })));
    await insertAll(tx, listItems, rows.items);
    await insertAll(tx, comparisons, rows.comparisons);
    await insertDays(tx, rows.days.map((row) => ({ ...row, ownerId })));
    await settleNotes(tx, ownerId, [...new Set([...rows.sources, ...rows.items, ...rows.lists].flatMap(({ noteId }) => noteId ?? []))], "place");
    await tagTargets(tx, ownerId, "thing", rows.thingTags);
    await tagTargets(tx, ownerId, "entry", rows.entryTags);
    await insertAll(tx, taggingValues, rows.values);
    const records = rows.records.map((row) => ({ ...row, batchId, ownerId, source }));
    // What was imported before and is gone since can be made again, and its record says what it is now.
    for (const [type, its] of Map.groupBy(records, (record) => record.type)) {
      for (const some of inChunks(its.map(({ sourceId }) => sourceId))) {
        await tx.delete(importRecords).where(and(eq(importRecords.ownerId, ownerId), eq(importRecords.source, source), eq(importRecords.type, type), inArray(importRecords.sourceId, some)));
      }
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
  inserted: noCounts(),
  skipped: noCounts(),
  matched: { things: 0 },
  candidates: [],
  doubles: [],
  settled: [],
  conflicts: [],
  kinds: [],
  lists: [],
  entries: null,
  notes: 0,
  batchId: null,
});

/** Few enough rows for one statement, whatever the table. */
const AT_ONCE = 500;
const inChunks = <T>(all: readonly T[]) => Array.from({ length: Math.ceil(all.length / AT_ONCE) }, (_, at) => all.slice(at * AT_ONCE, (at + 1) * AT_ONCE));

async function insertAll<T extends PgTable>(tx: DbOrTx, table: T, rows: T["$inferInsert"][]): Promise<void> {
  for (const some of inChunks(rows)) await tx.insert(table).values(some);
}

/**
 * A day can have a row that says nothing, for instance after what you wrote was
 * taken out again. Any other one stays. A day you were done with is done as of
 * now: only what arrives from here on is late for it.
 */
async function insertDays(tx: DbOrTx, rows: (typeof days.$inferInsert)[]): Promise<void> {
  const theNew = (column: string) => sql.raw(`excluded.${column}`);
  for (const some of inChunks(rows)) {
    await tx
      .insert(days)
      .values(some.map((row) => ({ ...row, reviewedAt: row.status === "reviewed" || row.status === "skipped" ? sql`now()` : null })))
      .onConflictDoUpdate({
        target: [days.ownerId, days.day],
        set: { id: theNew("id"), status: theNew("status"), reviewedAt: theNew("reviewed_at"), journal: theNew("journal"), tripSettled: sql`${days.tripSettled} or ${theNew("trip_settled")}`, createdAt: theNew("created_at"), updatedAt: theNew("updated_at") },
        setWhere: sql`${days.status} = 'open' and coalesce(${days.journal}, '') = ''`,
      });
  }
}

// ---------------------------------------------------------------------------
// What is in the log already
// ---------------------------------------------------------------------------

const FROM_AFAR = ["call", "video", "message"];
/** `whatItSays` for a row of entry_links called l. */
const WHAT_IT_SAYS = `case when l.detail ->> 'medium' in (${FROM_AFAR.map((medium) => `'${medium}'`).join(", ")}) then 'reached' else l.role end || ' ' || l.thing_id`;

type RecordType = (typeof importRecords.$inferSelect)["type"];
const recordKey = (type: RecordType, sourceId: string) => `${type}\u0000${sourceId}`;
/** Something on a list is known again by what it is. Plain words are what they say. */
const itemKey = (list: string, { thing, line }: Pick<ImportItem, "thing" | "line">) => JSON.stringify(thing === undefined ? [list, null, line?.toLowerCase()] : [list, thing]);
/** What is on a list of the log: a thing by its id, plain words by what they say. */
const onList = (thingId: string | null | undefined, line: string | null | undefined) => thingId ?? `line ${line?.toLowerCase()}`;

interface MyThing extends NamedThing {
  data: Record<string, unknown>;
  hint: string | null;
}
interface MyList {
  id: string;
  name: string;
  ranked: boolean;
  /** It fills itself with whatever has this tag. */
  tag: string | null;
  /** The items on it, by `onList`. */
  items: Map<string, string>;
  /** The place of the last one. */
  last: number;
  made: boolean;
}
type Log = Awaited<ReturnType<typeof readLog>>;

async function readLog(tx: DbOrTx, ownerId: string, source: string, parsed: ParsedImport) {
  const mine: MyThing[] = (
    await tx
      .select({ id: things.id, kind: things.kind, name: things.name, aliases: things.aliases, placeId: things.placeId, data: things.data })
      .from(things)
      .where(eq(things.ownerId, ownerId))
      .orderBy(things.name, things.id)
  ).map((thing) => ({ ...thing, hint: null, isPublic: thing.data.public === true }));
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
  const myTags = new Map<string, MyTag>();
  for (const { id, name, detail } of await tx
    .select({ id: tags.id, name: tags.name, detail: { id: tagDetails.id, name: tagDetails.name, kind: tagDetails.kind } })
    .from(tags)
    .leftJoin(tagDetails, eq(tagDetails.tagId, tags.id))
    .where(eq(tags.ownerId, ownerId))
    .orderBy(tags.id, tagDetails.position, tagDetails.id)) {
    const tag = myTags.get(id) ?? { id, name, details: [] };
    if (detail) tag.details.push(detail);
    myTags.set(id, tag);
  }
  const listRows = await tx
    .select({ id: lists.id, name: lists.name, ranked: lists.ranked, tagId: lists.tagId, itemId: listItems.id, thingId: listItems.thingId, line: listItems.line, position: listItems.position })
    .from(lists)
    .leftJoin(listItems, eq(listItems.listId, lists.id))
    .where(eq(lists.ownerId, ownerId));
  const listsById = new Map<string, MyList>();
  for (const { id, name, ranked, tagId, itemId, thingId, line, position } of listRows) {
    const list = listsById.get(id) ?? { id, name, ranked, tag: myTags.get(tagId ?? "")?.name ?? null, items: new Map(), last: 0, made: false };
    if (itemId && position !== null) {
      list.last = list.items.size > 0 ? Math.max(list.last, position) : position;
      list.items.set(onList(thingId, line), itemId);
    }
    listsById.set(id, list);
  }
  const dates = [...new Set(parsed.entries.map(({ record }) => record.date))];
  const onDays = dates.flatMap((date) => parseEntryDate(date)?.day ?? []);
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
            links: LINKS,
            details: DETAILS,
            tags: sql<string[]>`array(select g.tag_id::text from taggings g where g.target_type = 'entry' and g.target_id = entries.id)`,
          })
          .from(entries)
          .where(
            and(eq(entries.ownerId, ownerId), eq(entries.status, "confirmed"), or(sql`${entries.day} = any(${sql.param(onDays)}::date[])`, hasUndated ? eq(entries.datePrecision, "unknown") : undefined)),
          )
      : [];
  // What you did, whenever that was. Having begun a book is not having read it.
  const did: Done[] = hasUndated
    ? await tx
        .select({
          id: entries.id,
          day: entries.day,
          precision: entries.datePrecision,
          title: entries.title,
          body: entries.body,
          links: sql<string[]>`array(select ${sql.raw(WHAT_IT_SAYS)} from entry_links l where l.entry_id = entries.id and coalesce(l.detail ->> 'progress', '') not in ('started', 'continued'))`,
          details: DETAILS,
        })
        .from(entries)
        .where(and(eq(entries.ownerId, ownerId), eq(entries.status, "confirmed")))
    : [];

  const exported = source === EXPORT_SOURCE ? await readForExport(tx, ownerId, parsed, listsById) : null;
  return {
    things: mine,
    byId,
    tags: [...myTags.values()],
    byOutsideId: Map.groupBy(ids, ({ source: from, externalId }) => `${from}:${externalId}`),
    // What an export brought in and you deleted since is as if it had never been there: it can be brought back.
    records: new Map(records.filter(({ targetId }) => !exported || byId.has(targetId) || exported.here.has(targetId)).map((row) => [recordKey(row.type, row.sourceId), row])),
    lists: listsById,
    sameDays: Map.groupBy(sameDays, ({ day, precision }) => `${precision} ${day}`),
    did,
    exported,
  };
}

/** Something you did, in the log or in an entry that is about to come in. */
interface Done {
  id: string;
  day: string | null;
  precision: EntryPrecision;
  title: string | null;
  body: string | null;
  links: string[];
  details: string[];
  inFile?: true;
}

/** What an entry says, a piece each, so that two can be compared. The tables are named, because a query of one table writes its columns without. */
const LINKS = sql<string[]>`array(select ${sql.raw(WHAT_IT_SAYS)} from entry_links l where l.entry_id = entries.id)`;
const DETAILS = sql<string[]>`array(select v.detail_id || ' ' || coalesce(v.thing_id::text, lower(v.words)) from tagging_values v where v.target_type = 'entry' and v.target_id = entries.id)`;

/** What only an export asks for. */
async function readForExport(tx: DbOrTx, ownerId: string, parsed: ParsedImport, listsById: Map<string, MyList>) {
  /** What the log says now, under the ids an export of it would have. */
  const now = new Map<string, { record: Record<string, unknown>; targetId: string }>();
  const put = (type: RecordType, sourceId: string, record: object, targetId: string) => now.set(recordKey(type, sourceId), { record: asJson(record), targetId });
  const myDays = new Map((await tx.select({ id: days.id, day: days.day }).from(days).where(eq(days.ownerId, ownerId))).map(({ id, day }) => [day, id]));
  // One from before tags were in it says nothing of what they fill, and that is no difference.
  const hasTags = parsed.tags.length > 0;
  for (const record of await recordsNow(tx, ownerId)) {
    if (record.type === "list") {
      // An empty one is written without any.
      const { items = [], tag, ...itself } = record;
      put("list", record.id, { ...itself, ...(hasTags && tag ? { tag } : {}) }, record.id);
      for (const item of items) put("item", itemKey(record.id, item), item, listsById.get(record.id)?.items.get(onList(item.thing, item.line)) ?? "");
    } else if (record.type === "day") put("day", record.id, record, myDays.get(record.id) ?? "");
    else if (record.type === "entry") {
      const { tagDetails: said, ...itself } = record;
      put("entry", record.id, { ...itself, ...(hasTags && said ? { tagDetails: said } : {}) }, record.id);
    } else if (record.type === "thing" || record.type === "tag") put(record.type, record.id, record, record.id);
  }

  const some = (ids: readonly string[]) => sql`any(${sql.param(ids.filter(isId))}::uuid[])`;
  // Of anyone: an id is there once for all accounts.
  const taken = [
    ...(await tx.select({ id: things.id }).from(things).where(sql`${things.id} = ${some(parsed.things.map(({ record }) => record.id))}`)),
    ...(await tx.select({ id: entries.id }).from(entries).where(sql`${entries.id} = ${some(parsed.entries.map(({ record }) => record.id))}`)),
    ...(await tx.select({ id: lists.id }).from(lists).where(sql`${lists.id} = ${some(parsed.lists.map(({ record }) => record.id))}`)),
    ...(await tx.select({ id: tags.id }).from(tags).where(sql`${tags.id} = ${some(parsed.tags.map(({ record }) => record.id))}`)),
    ...(await tx.select({ id: tagDetails.id }).from(tagDetails).where(sql`${tagDetails.id} = ${some(parsed.tags.flatMap(({ record }) => (record.details ?? []).flatMap(({ id }) => id ?? [])))}`)),
  ];
  const noted = [
    ...parsed.notes.map(({ record }) => record.id),
    ...parsed.entries.flatMap(({ record }) => record.fromNotes ?? []),
    ...parsed.lists.flatMap(({ record }) => [record, ...record.items].flatMap(({ fromNote }) => fromNote ?? [])),
  ];
  const myNotes = await tx.select({ id: notes.id }).from(notes).where(and(eq(notes.ownerId, ownerId), sql`${notes.id} = ${some(noted)}`));
  const filed = parsed.entries.flatMap(({ record }) => record.fromFiles ?? []);
  const myFiles = await tx.select({ id: media.id }).from(media).where(and(eq(media.ownerId, ownerId), sql`${media.id} = ${some(filed)}`));

  return {
    now,
    here: new Set([...now.values()].map(({ targetId }) => targetId)),
    taken: new Set(taken.map(({ id }) => id)),
    notes: new Set(myNotes.map(({ id }) => id)),
    files: new Set(myFiles.map(({ id }) => id)),
  };
}

/** The way it is in a file and in the database, so that two of them can be compared. */
const asJson = (record: object) => JSON.parse(JSON.stringify(record)) as Record<string, unknown>;
const isId = (id: string) => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id);

// ---------------------------------------------------------------------------
// Working out what comes in
// ---------------------------------------------------------------------------

/** What a link comes to, to find the same thing done on the same day. A call with someone is not seeing them. */
const whatItSays = ({ role, thingId, detail }: { role: string; thingId: string; detail?: { medium?: string } | undefined }) =>
  `${FROM_AFAR.includes(detail?.medium ?? "") ? "reached" : role} ${thingId}`;

type New<T extends PgTable, K extends keyof T["$inferInsert"]> = Omit<T["$inferInsert"], K>;

interface Rows {
  things: New<typeof things, "ownerId">[];
  thingIds: (typeof thingIds.$inferInsert)[];
  entries: New<typeof entries, "ownerId">[];
  links: (typeof entryLinks.$inferInsert)[];
  photos: (typeof entryPhotos.$inferInsert)[];
  events: (typeof entryEvents.$inferInsert)[];
  sources: (typeof entrySources.$inferInsert)[];
  tags: New<typeof tags, "ownerId">[];
  tagDetails: (typeof tagDetails.$inferInsert)[];
  values: (typeof taggingValues.$inferInsert)[];
  lists: New<typeof lists, "ownerId">[];
  items: (typeof listItems.$inferInsert)[];
  comparisons: (typeof comparisons.$inferInsert)[];
  days: New<typeof days, "ownerId">[];
  thingTags: { id: string; names: string[] }[];
  entryTags: { id: string; names: string[] }[];
  records: New<typeof importRecords, "ownerId" | "source" | "batchId">[];
}

/** How many of the new entries a report names. */
const LATEST = 5;

function plan(log: Log, parsed: ParsedImport, options: ImportOptions): { report: ImportReport; rows: Rows } {
  const report = { ...emptyReport(options.dryRun ?? false), source: parsed.header?.source ?? null };
  const { errors, inserted, skipped, matched, candidates, doubles, settled, conflicts } = report;
  /** Notes are written by hand: they call someone by the first name, and say one thing about a book here and another there. */
  const byHand = report.source === PASTED_SOURCE;
  const fromPhotos = report.source === PHOTOS_SOURCE;
  const fromTimeline = report.source === TIMELINE_SOURCE;
  /** Worked out on this server with the log at hand, so what the log has goes by its id there. */
  const madeHere = fromPhotos || fromTimeline;
  const { exported } = log;
  const rows: Rows = {
    things: [],
    thingIds: [],
    entries: [],
    links: [],
    photos: [],
    events: [],
    sources: [],
    tags: [],
    tagDetails: [],
    values: [],
    lists: [],
    items: [],
    comparisons: [],
    days: [],
    thingTags: [],
    entryTags: [],
    records: [],
  };
  /** The id something new gets: the one it had where it was exported, unless that is someone else's here. */
  const newId = (fileId: string) => {
    if (!exported || !isId(fileId) || exported.taken.has(fileId)) return randomUUID();
    exported.taken.add(fileId);
    return fileId;
  };
  /** What a record is in the log, and what it said there: now for an export, and otherwise when it was imported. */
  const recorded = (type: RecordType, sourceId: string) => exported?.now.get(recordKey(type, sourceId)) ?? log.records.get(recordKey(type, sourceId));
  /** An export has a record for everything there was, so nothing else in it is something that has one. */
  const spokenFor = new Set(exported ? [...parsed.things, ...parsed.entries].flatMap(({ record }) => recorded(record.type, record.id)?.targetId ?? []) : []);
  const isItself = ({ id }: { id: string }) => spokenFor.has(id);

  /** What each thing of the file is, by its id there. */
  const resolved = new Map<string, { id: string; kind: ThingKind; name: string }>();
  const names = new Map(parsed.things.map(({ record }) => [record.id, record.name]));
  const lookUp = (fileId: string) => {
    const here = resolved.get(fileId);
    if (here || names.has(fileId)) return here;
    // Something an earlier file of this source brought in.
    return log.byId.get(recorded("thing", fileId)?.targetId ?? (madeHere ? fileId : ""));
  };
  const nameOf = (fileId: string) => names.get(fileId) ?? lookUp(fileId)?.name ?? fileId;
  /** Whoever goes by exactly this name, in the file first and then in the log. Nobody, when that could be two. An export says so itself. */
  function whoIs(kind: DetailKind, name: string): { id: string; kind: ThingKind; name: string } | undefined {
    if (exported || kind === "words" || name === "me" || name === "us") return undefined;
    const isCalled = (one: { kind: ThingKind; name: string; aliases?: readonly string[] | undefined }) => one.kind === kind && [one.name, ...(one.aliases ?? [])].some((its) => norm(its) === norm(name));
    const inFile = parsed.things.flatMap(({ record }) => (isCalled(record) ? (resolved.get(record.id) ?? []) : []));
    const its = new Map((inFile.length > 0 ? inFile : log.things.filter(isCalled)).map((thing) => [thing.id, thing]));
    return its.size === 1 ? [...its.values()][0] : undefined;
  }

  const tagged = tagsOf(log.tags, parsed.tags.map(({ record }) => record), exported !== null, newId);
  // All that are known by their ids go first, because another one can have the name of one of them by now.
  for (const { record } of parsed.tags) tagged.know(record, recorded("tag", record.id)?.targetId);
  /** The tags of a record by the names they have here, made when there are none. */
  const tagsHere = (its: readonly string[]) => its.filter((name) => norm(name)).map((name) => tagged.called(name).name);

  /** Whether a record is in the log already. If it says something else now than what is recorded, that is reported. */
  function knownBefore(type: RecordType, sourceId: string, record: object, about: { line: number; name: string }): boolean {
    const before = recorded(type, sourceId);
    if (!before) return false;
    // What an export says is held against the log as it is, where a tag may have another name since.
    const now = asJson(exported?.now.has(recordKey(type, sourceId)) ? tagged.withNamesHere(record) : record);
    if (before.record === null || isDeepStrictEqual(before.record, now)) skipped[COUNTED[type]] += 1;
    else {
      const [was, is] = [saidIn(type, before.record, nameOf), saidIn(type, now, nameOf)];
      const changes = [...new Set([...was.keys(), ...is.keys()])].flatMap((what) => {
        const [then, since] = [was.get(what) ?? null, is.get(what) ?? null];
        // That a note does not say who wrote a book this time is no change.
        const isGap = byHand && type === "thing" && (then === null || since === null);
        return then === since || isGap ? [] : [{ what, was: then, is: since }];
      });
      if (changes.length === 0) skipped[COUNTED[type]] += 1;
      else conflicts.push({ ...about, type, changes, targetId: before.targetId });
    }
    return true;
  }
  const remember = (type: RecordType, sourceId: string, record: object, targetId: string, made: boolean) => {
    rows.records.push({ type, sourceId, record: record as Record<string, unknown>, targetId, made });
  };

  for (const { line, record } of parsed.tags) {
    if (knownBefore("tag", record.id, record, { line, name: `#${record.name}` })) continue;
    const there = tagged.find(record.name);
    if (there) {
      skipped.tags += 1;
      remember("tag", record.id, record, there.id, false);
    } else tagged.called(record.name);
  }

  const kinds = new Map<string, ImportReport["kinds"][number]>();
  // Dishes point at places, so places and everything else go first.
  for (const { line, record } of [...parsed.things.filter((t) => t.record.kind !== "dish"), ...parsed.things.filter((t) => t.record.kind === "dish")]) {
    const known = log.byId.get(recorded("thing", record.id)?.targetId ?? "");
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
    const outsideIds = Object.entries(record.ids ?? {}).flatMap(([source, its]) => [its].flat().map((externalId) => ({ source, externalId })));
    const twin = outsideIds
      .flatMap(({ source, externalId }) => log.byOutsideId.get(`${source}:${externalId}`) ?? [])
      .flatMap(({ thingId }) => log.byId.get(thingId) ?? [])
      .find((thing) => thing.kind === record.kind && !isItself(thing));
    if (twin) {
      isOne(twin);
      continue;
    }

    const exact = sameNameThings(log.things, { kind: record.kind, name: record.name, aliases: record.aliases, placeId }).filter((thing) => !isItself(thing));
    // "Sam" may be anyone who begins like that, also next to one who goes by it.
    // What you call a place in your Timeline is written by hand too. A town goes by its whole name.
    const isPlaceByHand = record.kind === "place" && data.category !== "city" && (byHand || fromTimeline);
    const mayBeShort = (isPlaceByHand || ((byHand || fromPhotos) && record.kind === "person")) && !exact.some(({ name }) => norm(name) === norm(record.name));
    const namesakes = mayBeShort ? [...exact, ...nearNames(log.things, { kind: record.kind, name: record.name, placeId, isPublic: data.public === true || undefined }).filter((thing) => !exact.includes(thing) && !isItself(thing))] : exact;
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
      // Now that you said whose face or which place it is, it is known the next time.
      if (madeHere) rows.thingIds.push(...outsideIds.map((outside) => ({ thingId: same.id, ...outside })));
      continue;
    }

    const id = newId(record.id);
    resolved.set(record.id, { id, kind: record.kind, name: record.name });
    rows.things.push({ id, kind: record.kind, name: record.name, aliases: record.aliases ?? [], data, placeId, sourceId: record.id });
    rows.thingIds.push(...outsideIds.map((outside) => ({ thingId: id, ...outside })));
    if (record.tags) rows.thingTags.push({ id, names: tagsHere(record.tags) });
    remember("thing", record.id, record, id, true);
    inserted.things += 1;
    const medium = record.kind === "work" ? ((data.medium as WorkMedium | undefined) ?? null) : null;
    const kind = kinds.get(`${record.kind} ${medium}`) ?? { kind: record.kind, medium, count: 0 };
    kind.count += 1;
    kinds.set(`${record.kind} ${medium}`, kind);
  }
  report.kinds = [...kinds.values()].sort((a, b) => b.count - a.count);

  /** What each entry of the file is in the log. */
  const entryIds = new Map<string, string>();
  const fresh: { day: string | null; date: string; title: string | null; links: Rows["links"] }[] = [];
  // The ones without a date come after the others, because they add nothing to one that says when.
  const isUndated = ({ record }: (typeof parsed.entries)[number]) => record.date === UNKNOWN_DATE;
  for (const { line, record } of [...parsed.entries.filter((one) => !isUndated(one)), ...parsed.entries.filter(isUndated)]) {
    // One you deleted since does not come back, except from an export.
    if (knownBefore("entry", record.id, record, { line, name: record.title ?? record.date })) {
      // From anywhere else it may be gone, and nothing can point at it then.
      if (exported) entryIds.set(record.id, recorded("entry", record.id)?.targetId ?? "");
      continue;
    }

    const links: Rows["links"] = [];
    const entryId = newId(record.id);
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
    /** What it says for the details of its tags, each once. */
    const said = new Map<string, Rows["values"][number]>();
    const sayingOf = ({ detailId, thingId, words }: Rows["values"][number]) => `${detailId} ${thingId ?? norm(words ?? "")}`;
    (record.tagDetails ?? []).forEach(({ tag: tagName, detail: called, thing: fileId, words = "", set = 0 }, position) => {
      const its = tagged.detailOf(tagName, called);
      if (!its) problems.push(`tagDetails.${position}: the tag "${tagName}" has no detail "${called}"`);
      if (fileId !== undefined && !lookUp(fileId)) problems.push(`tagDetails.${position}.thing: nothing with id "${fileId}"`);
      if (!its || problems.length > 0) return;
      const { tag, detail } = its;
      const thing = fileId === undefined ? whoIs(detail.kind, words) : lookUp(fileId);
      // A place where only a person can stand is still there by its name.
      const what = thing?.kind === detail.kind ? { thingId: thing.id } : { words: (thing?.name ?? words).slice(0, 300) };
      const value = { tagId: tag.id, targetType: "entry" as const, targetId: entryId, detailId: detail.id, ...what, set, position };
      const key = `${set} ${sayingOf(value)}`;
      if (!said.has(key)) said.set(key, value);
    });
    if (problems.length > 0) {
      // Something it needs could not be read either, and that is said already.
      errors.push(...problems.map((message) => ({ line, message })));
      continue;
    }

    const when = parseEntryDate(record.date);
    if (!when) throw new Error(`Line ${line}: the date passed the check but could not be read`);
    const [title, body] = [record.title ?? null, record.body ?? null];
    const isFromHere = (record.fromNotes ?? []).some((id) => exported?.notes.has(id)) || (record.fromFiles ?? []).some((id) => exported?.files.has(id));
    // A note that is only a photo stays where it was exported, and there is nothing else to its entry.
    if (exported && !title && !body && links.length === 0 && !record.tags?.length && !record.photos?.length && !record.events?.length && !isFromHere) continue;
    const its = links.map(whatItSays);
    const hasIts = (entry: { links: string[]; details: string[] }) => its.every((link) => entry.links.includes(link)) && [...said.values()].every((value) => entry.details.includes(sayingOf(value)));
    /** One that is about nothing goes by its words, and without any by its tags. */
    const isAlike = (entry: { title: string | null; body: string | null; tags: string[] }) =>
      entry.title === title && entry.body === body && (Boolean(title ?? body) || said.size > 0 || (record.tags ?? []).every((name) => entry.tags.includes(tagged.find(name)?.id ?? "")));
    const words = ownWords(report.source, record);
    const [hasDate, isDone] = [when.day !== null, isDeed(links)];
    /** What there is about the same, that day. What has no date adds nothing to something that says when. */
    const alike = new Map<string, Done>();
    for (const entry of log.sameDays.get(`${when.datePrecision} ${when.day}`) ?? []) if (!isItself(entry) && hasIts(entry) && (its.length > 0 || isAlike(entry))) alike.set(entry.id, entry);
    if (!hasDate && its.length > 0) for (const entry of log.did) if (!isItself(entry) && hasIts(entry)) alike.set(entry.id, entry);
    let already = [...alike.values()].find((entry) => its.length === 0 || hasWords(entry, words));
    // Without a date, everything with Pat, ever, is nothing to ask about.
    if (!already && alike.size > 0 && (hasDate || isDone)) {
      // A book that was read that day was read once, whatever is said about it. What was written about a day is in no other entry, and an export knows its entries by their ids.
      const double: ImportDouble = {
        line,
        id: `entry ${record.id}`,
        date: record.date,
        title,
        body,
        existing: [...alike.values()].map((entry) => ({ date: formatEntryDate(entry.day, entry.precision), title: entry.title, body: entry.body, inFile: entry.inFile === true })),
        likely: isDone && !exported && !(byHand && isOfNote(record.id)) ? "same" : "new",
        decided: null,
      };
      const said = options.decisions?.[double.id];
      if (said === "new" || said === "same") double.decided = said;
      doubles.push(double);
      if ((double.decided ?? double.likely) === "same") [already] = alike.values();
    }
    // The entry has its photos, and which ones they were is nothing to compare later.
    const { photos: _, ...withoutPhotos } = record;
    remember("entry", record.id, fromPhotos ? withoutPhotos : record, already?.id ?? entryId, !already);
    entryIds.set(record.id, already?.id ?? entryId);
    if (already) {
      skipped.entries += 1;
      continue;
    }
    // Both times alike say that nothing was done with it since it came in.
    const written = record.written === undefined ? {} : { createdAt: new Date(record.written), updatedAt: new Date(record.written) };
    rows.entries.push({ id: entryId, ...when, title, body, sourceId: record.id, ...written });
    rows.links.push(...links);
    for (const { id, kind, takenAt, latitude, longitude } of once(record.photos ?? [])) rows.photos.push({ entryId, immichId: id, kind, takenAt: new Date(takenAt), lat: latitude, lng: longitude });
    for (const { id, title: called, startsAt } of once(record.events ?? [])) rows.events.push({ entryId, eventId: id, title: called, startsAt: startsAt === null ? null : new Date(startsAt) });
    for (const noteId of new Set(record.fromNotes)) if (exported?.notes.has(noteId)) rows.sources.push({ entryId, noteId });
    for (const mediaId of new Set(record.fromFiles)) if (exported?.files.has(mediaId)) rows.sources.push({ entryId, mediaId });
    if (record.tags) rows.entryTags.push({ id: entryId, names: tagsHere(record.tags) });
    rows.values.push(...said.values());
    inserted.entries += 1;
    fresh.push({ day: when.day, date: record.date, title, links });
    // In an export, two that say the same are two that were written down.
    if (exported) continue;
    const finished = links.filter(({ detail }) => detail?.progress !== "started" && detail?.progress !== "continued");
    log.did.push({ id: entryId, day: when.day, precision: when.datePrecision, title, body, links: finished.map(whatItSays), details: [...said.values()].map(sayingOf), inFile: true });
  }
  if (fresh.length > 0) {
    const calledHere = (id: string) => (log.byId.get(id) ?? rows.things.find((thing) => thing.id === id))?.name ?? "";
    const dated = fresh.flatMap(({ day, ...one }) => (day === null ? [] : [{ day, ...one }])).sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
    const undated = fresh.filter(({ day }) => day === null);
    const [newest, oldest] = [dated[0], dated.at(-1)];
    report.entries = {
      dated: newest && oldest ? { first: oldest.date, last: newest.date } : null,
      undated: undated.length,
      latest: [...dated, ...undated].slice(0, LATEST).map(({ date, title, links }) => ({ date, title: title ?? inShort(links.map(({ role, thingId }) => ({ role, name: calledHere(thingId) }))) })),
    };
  }

  for (const { line, record } of parsed.lists) {
    const { items, ...itself } = record;
    const about = { line, name: record.name };
    const before = knownBefore("list", record.id, itself, about);
    let list = before ? log.lists.get(recorded("list", record.id)?.targetId ?? "") : [...log.lists.values()].find(({ name }) => name.toLowerCase() === record.name.toLowerCase());
    if (before && !list) {
      // You deleted this list since, so nothing goes on it.
      skipped.items += items.length;
      continue;
    }
    if (!before) {
      if (list) skipped.lists += 1;
      else {
        const fillsWith = record.tag === undefined ? null : tagged.called(record.tag);
        list = { id: newId(record.id), name: record.name, ranked: record.ranked ?? false, tag: fillsWith?.name ?? null, items: new Map(), last: 0, made: true };
        log.lists.set(list.id, list);
        rows.lists.push({
          id: list.id,
          name: record.name,
          description: record.description ?? null,
          ranked: list.ranked,
          ticksOff: record.ticksOff ?? false,
          suggests: tagged.withNamesHere(itself).suggests ?? null,
          tagId: fillsWith?.id ?? null,
          leaveOut: [...new Set((record.leaveOut ?? []).flatMap((fileId) => lookUp(fileId)?.id ?? []))],
          noteId: record.fromNote !== undefined && exported?.notes.has(record.fromNote) ? record.fromNote : null,
        });
        inserted.lists += 1;
        rows.comparisons.push(...answersOf(list.id, record.better ?? [], (fileId) => lookUp(fileId)?.id));
      }
      remember("list", record.id, itself, list.id, list.made);
    }
    if (!list) continue;
    if (list.tag !== null && items.length > 0) {
      errors.push({ line, message: `Your list "${list.name}" fills itself from #${list.tag}, so nothing can be put on it. Give one of the two another name first.` });
      continue;
    }

    const went: ImportedList = { name: list.name, made: list.made, tag: list.tag, added: 0, there: 0, gone: 0 };
    const inFile = new Set<string>();
    items.forEach((item, at) => {
      const thing = item.thing === undefined ? null : lookUp(item.thing);
      const friend = item.suggestedBy === undefined ? null : lookUp(item.suggestedBy);
      if (thing === undefined) errors.push({ line, message: `items.${at}: nothing with id "${item.thing}"` });
      if (friend !== null && friend?.kind !== "person") errors.push({ line, message: `items.${at}.suggestedBy: no person with id "${item.suggestedBy}"` });
      if (thing === undefined || (friend !== null && friend?.kind !== "person")) return;

      const sourceId = itemKey(record.id, item);
      inFile.add(sourceId);
      if (knownBefore("item", sourceId, item, { line, name: `${thing?.name ?? item.line} on ${list.name}` })) {
        went.there += 1;
        return;
      }
      const what = onList(thing?.id, item.line);
      const there = list.items.get(what);
      if (there) {
        skipped.items += 1;
        went.there += 1;
        remember("item", sourceId, item, there, false);
        return;
      }
      const id = randomUUID();
      const done = item.done === undefined ? null : parsePartialDate(item.done);
      const doneBy = done && item.doneBy !== undefined ? entryIds.get(item.doneBy) : undefined;
      list.last += 1;
      list.items.set(what, id);
      rows.items.push({
        id,
        listId: list.id,
        thingId: thing?.id ?? null,
        line: thing ? null : (item.line ?? null),
        position: list.last,
        note: item.note ?? null,
        suggestedBy: friend?.id ?? null,
        doneOn: done?.date ?? null,
        donePrecision: done?.precision ?? null,
        doneEntryId: doneBy ?? null,
        notBy: (item.notBy ?? []).flatMap((entry) => entryIds.get(entry) ?? []),
        noteId: item.fromNote !== undefined && exported?.notes.has(item.fromNote) ? item.fromNote : null,
        reaction: item.reaction ?? null,
        // Back on a ranked list that is still there, its old place is gone.
        provisional: list.ranked && (item.guess === true || (exported !== null && !list.made)),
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

  for (const { line, record } of parsed.days) {
    if (knownBefore("day", record.id, record, { line, name: record.id })) continue;
    const id = randomUUID();
    rows.days.push({ id, day: record.id, status: record.status, journal: record.told ?? null, tripSettled: record.tripSettled ?? false });
    remember("day", record.id, record, id, true);
    inserted.days += 1;
  }
  report.notes = parsed.notes.filter(({ record }) => !exported?.notes.has(record.id)).length;

  const rowOf = (tag: MyTag, detail: MyTag["details"][number]) => ({ ...detail, tagId: tag.id, position: tag.details.indexOf(detail) });
  for (const { tag, record } of tagged.made) {
    rows.tags.push({ id: tag.id, name: tag.name, about: record?.about ?? null, byHand: record?.byHand ?? false });
    rows.tagDetails.push(...tag.details.map((detail) => rowOf(tag, detail)));
    remember("tag", record?.id ?? `#${norm(tag.name)}`, record ?? { type: "tag", name: tag.name }, tag.id, true);
    inserted.tags += 1;
  }
  // One that a tag got which was there already is taken off it again by undoing this.
  for (const { tag, detail } of tagged.added) {
    if (tagged.made.some((one) => one.tag === tag)) continue;
    rows.tagDetails.push(rowOf(tag, detail));
    remember("tag", JSON.stringify([tag.name, detail.name]), { type: "tag", name: tag.name, details: [detail] }, detail.id, true);
  }

  errors.sort((a, b) => a.line - b.line);
  // Whether two of a name are one is never decided here.
  const undecided = candidates.some(({ decided }) => decided === null) && !report.dryRun && !options.allowNameMatches;
  report.ok = errors.length === 0 && !undecided;
  return { report, rows };
}

const COUNTED: Record<RecordType, keyof ImportCounts> = { thing: "things", entry: "entries", list: "lists", item: "items", day: "days", tag: "tags" };

/** Each once, by its id. */
const once = <T extends { id: string }>(all: readonly T[]) => new Map(all.map((one) => [one.id, one])).values();

/** What you answered about two on a list. Each a moment after the one before, because the later of two that disagree counts. */
function answersOf(listId: string, better: readonly (readonly [string, string])[], idOf: (fileId: string) => string | undefined): Rows["comparisons"] {
  const answers = new Map<string, { winnerId: string; loserId: string }>();
  for (const [winner, loser] of better) {
    const [winnerId, loserId] = [idOf(winner), idOf(loser)];
    if (!winnerId || !loserId || winnerId === loserId) continue;
    const pair = [winnerId, loserId].sort().join();
    answers.delete(pair);
    answers.set(pair, { winnerId, loserId });
  }
  const start = Date.now() - answers.size;
  return [...answers.values()].map((answer, at) => ({ listId, ...answer, createdAt: new Date(start + at) }));
}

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
    for (const key of record.kind === "place" ? ["city", "region", "country"] : record.kind === "person" ? ["birthday"] : []) {
      if (both(key, mine.data) && text(data[key]) !== text(mine.data[key])) return [];
    }
    // Known by the same first name only is not much to go on, and "Adele" may be your aunt or the singer.
    const isOther = record.kind === "person" && !norm(record.name).includes(" ") && (data.public === true) !== (mine.isPublic ?? false);
    return [{ mine, sure: norm(mine.name) === norm(record.name) && !isOther }];
  });
  if (fits.length === 0) return "new";
  const [one] = fits;
  return fits.length === 1 && one?.sure ? one.mine.id : null;
}
