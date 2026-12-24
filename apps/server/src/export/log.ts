import { stat } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import {
  EXPORT_SOURCE,
  formatEntryDate,
  formatPartialDate,
  type ImportDay,
  type ImportEntry,
  type ImportItem,
  type ImportList,
  type ImportNote,
  type ImportRecord,
  type ImportTag,
  type ImportTagDetail,
  type ImportThing,
  THING_KINDS,
  withoutEmpty,
} from "@forget-me-not/schema";
import { and, asc, eq, isNotNull, ne, or, sql } from "drizzle-orm";
import type { Db, DbOrTx } from "../db/client.ts";
import {
  comparisons,
  days,
  entries,
  entryEvents,
  entryLinks,
  entryPhotos,
  entrySources,
  listItems,
  lists,
  media,
  notes,
  tagDetails,
  taggings,
  taggingValues,
  tags,
  thingIds,
  things,
} from "../db/schema.ts";

/**
 * Everything in one log, as records of the import format: all you recorded, and
 * all you answered when the assistant asked. Left out is what is not yours to
 * carry around or what the assistant made up by itself: keys to other services,
 * logins, and suggestions you never accepted.
 *
 * The same log always gives the same records in the same order.
 */

/** A photo or recording that goes along. */
export interface ExportFile {
  /** Where it is on this server. */
  path: string;
  /** Where it goes, next to the records. */
  name: string;
  size: number;
  at: Date;
}

export interface CollectedLog {
  records: ImportRecord[];
  files: ExportFile[];
  /** Files a note speaks of that are not on this server (yet). */
  missing: number;
}

export async function collectLog(db: Db, ownerId: string, uploadsDir: string): Promise<CollectedLog> {
  // All of it as it was at one moment, whatever is saved in the meantime.
  const log = await db.transaction((tx) => readLog(tx, ownerId), { isolationLevel: "repeatable read", accessMode: "read only" });
  const { files, nameOf, missing } = await findFiles(log.media, uploadsDir);
  return { records: [{ type: "header", format: 1, source: EXPORT_SOURCE }, ...recordsOf(log, nameOf)], files, missing };
}

/** What an export would say right now, for an import of one to be held against. Its files are not looked up. */
export const recordsNow = async (tx: DbOrTx, ownerId: string): Promise<ImportRecord[]> => recordsOf(await readLog(tx, ownerId), new Map());

/** `files` are the names of the notes' files in the export, by their ids. */
function recordsOf(log: Awaited<ReturnType<typeof readLog>>, files: ReadonlyMap<string, string>): ImportRecord[] {
  const tagsOf = (type: "thing" | "entry", id: string) => (log.tagged.get(`${type} ${id}`) ?? []).map(({ name }) => name).sort(inOrder);
  /** What is written with each id, one as itself and several as a list. */
  const outside = (id: string) => {
    const bySource = Map.groupBy(log.ids.get(id) ?? [], ({ source }) => source);
    return Object.fromEntries([...bySource].map(([source, its]) => [source, its.length === 1 && its[0] ? its[0].externalId : its.map(({ externalId }) => externalId)]));
  };

  // Two kinds of answers name things and entries that may be gone by now.
  const thingsHere = new Set(log.things.map(({ id }) => id));
  const entriesHere = new Set(log.entries.map(({ id }) => id));

  const records: ImportRecord[] = [];
  for (const thing of log.things) {
    records.push(
      withoutEmpty<ImportThing>({
        type: "thing",
        id: thing.id,
        kind: thing.kind,
        name: thing.name,
        aliases: thing.aliases,
        data: { ...thing.data, ...(thing.placeId ? { place: thing.placeId } : {}) },
        ids: outside(thing.id),
        tags: tagsOf("thing", thing.id),
      }),
    );
  }
  for (const { id, name, about, byHand } of log.tags) {
    records.push(
      withoutEmpty<ImportTag>({
        type: "tag",
        id,
        name,
        about: about ?? undefined,
        byHand: byHand || undefined,
        details: (log.details.get(id) ?? []).map((detail) => ({ id: detail.id, name: detail.name, kind: detail.kind })),
      }),
    );
  }
  const filesOf = Map.groupBy(log.media, ({ noteId }) => noteId);
  for (const note of log.notes) {
    records.push(
      withoutEmpty<ImportNote>({
        type: "note",
        id: note.id,
        captured: note.capturedAt.toISOString(),
        timezone: note.timezone,
        day: note.day,
        status: note.status,
        text: note.text ?? undefined,
        location: note.lat === null || note.lng === null ? undefined : { lat: note.lat, lng: note.lng, ...(note.accuracyM === null ? {} : { accuracyM: note.accuracyM }) },
        files: (filesOf.get(note.id) ?? []).map((file) =>
          withoutEmpty<NonNullable<ImportNote["files"]>[number]>({ id: file.id, kind: file.kind, file: files.get(file.id), durationMs: file.durationMs ?? undefined, transcript: file.transcript ?? undefined }),
        ),
      }),
    );
  }
  for (const { day, status, journal, tripSettled } of log.days) records.push(withoutEmpty<ImportDay>({ type: "day", id: day, status, told: journal ?? undefined, tripSettled: tripSettled || undefined }));
  /** What an entry has photos of. One on its notes that is in Immich too is one of them, since an import brings no notes. */
  const photosOf = (id: string) => {
    const onNotes = (log.sources.get(id) ?? []).flatMap(({ noteId, mediaId }) => (mediaId ? log.media.filter((file) => file.id === mediaId) : (filesOf.get(noteId) ?? [])));
    const its = onNotes.flatMap(({ kind, immichId, takenAt, lat, lng }) => (kind === "audio" || immichId === null || takenAt === null ? [] : [{ kind, immichId, takenAt, lat, lng }]));
    const all = new Map([...its, ...(log.photos.get(id) ?? [])].map((photo) => [photo.immichId, photo]));
    return [...all.values()].sort((a, b) => a.takenAt.getTime() - b.takenAt.getTime() || inOrder(a.immichId, b.immichId));
  };
  for (const entry of log.entries) {
    records.push(
      withoutEmpty<ImportEntry>({
        type: "entry",
        id: entry.id,
        date: formatEntryDate(entry.day, entry.datePrecision),
        title: entry.title ?? undefined,
        body: entry.body ?? undefined,
        links: (log.links.get(entry.id) ?? []).map(({ thingId, role, detail }) => withoutEmpty({ thing: thingId, role, detail })),
        tags: tagsOf("entry", entry.id),
        tagDetails: (log.values.get(entry.id) ?? []).map(({ tag, detail, thingId, words, set }) => withoutEmpty<ImportTagDetail>({ tag, detail, thing: thingId ?? undefined, words: words ?? undefined, set: set || undefined })),
        written: entry.createdAt.toISOString(),
        photos: photosOf(entry.id).map(({ immichId, kind, takenAt, lat, lng }) => ({ id: immichId, kind, takenAt: takenAt.toISOString(), latitude: lat, longitude: lng })),
        events: (log.events.get(entry.id) ?? []).map(({ eventId, title, startsAt }) => ({ id: eventId, title, startsAt: startsAt?.toISOString() ?? null })),
        fromNotes: (log.sources.get(entry.id) ?? []).flatMap(({ noteId }) => noteId ?? []),
        fromFiles: (log.sources.get(entry.id) ?? []).flatMap(({ mediaId }) => mediaId ?? []),
      }),
    );
  }
  for (const list of log.lists) {
    records.push(
      withoutEmpty<ImportList>({
        type: "list",
        id: list.id,
        name: list.name,
        description: list.description ?? undefined,
        ranked: list.ranked || undefined,
        ticksOff: list.ticksOff || undefined,
        suggests: list.suggests ?? undefined,
        tag: log.tags.find(({ id }) => id === list.tagId)?.name,
        items: (log.items.get(list.id) ?? []).map((item) =>
          withoutEmpty<ImportItem>({
            thing: item.thingId ?? undefined,
            line: item.line ?? undefined,
            note: item.note ?? undefined,
            suggestedBy: item.suggestedBy ?? undefined,
            done: item.doneOn && item.donePrecision ? formatPartialDate(item.doneOn, item.donePrecision) : undefined,
            reaction: item.reaction ?? undefined,
            added: item.added,
            doneBy: item.doneEntryId ?? undefined,
            notBy: item.notBy.filter((id) => entriesHere.has(id)),
            guess: (list.ranked && item.provisional) || undefined,
            fromNote: item.noteId ?? undefined,
          }),
        ),
        leaveOut: list.leaveOut.filter((id) => thingsHere.has(id)),
        better: (log.answers.get(list.id) ?? []).map(({ winnerId, loserId }): [string, string] => [winnerId, loserId]),
        fromNote: list.noteId ?? undefined,
      }),
    );
  }
  return records;
}

/** As text that can be imported: a record on each line. */
export const linesOf = (records: readonly ImportRecord[]) => `${records.map((record) => JSON.stringify(record)).join("\n")}\n`;

/** The same everywhere, whatever language a database sorts in. */
const inOrder = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const byName = (a: { name: string; id: string }, b: { name: string; id: string }) => inOrder(a.name.toLowerCase(), b.name.toLowerCase()) || inOrder(a.id, b.id);

async function readLog(tx: DbOrTx, ownerId: string) {
  const myThings = await tx
    .select({ id: things.id, kind: things.kind, name: things.name, aliases: things.aliases, data: things.data, placeId: things.placeId })
    .from(things)
    .where(eq(things.ownerId, ownerId));
  const ids = await tx
    .select({ thingId: thingIds.thingId, source: thingIds.source, externalId: thingIds.externalId })
    .from(thingIds)
    .innerJoin(things, eq(things.id, thingIds.thingId))
    .where(eq(things.ownerId, ownerId));
  const tagged = await tx
    .select({ type: taggings.targetType, id: taggings.targetId, name: tags.name })
    .from(taggings)
    .innerJoin(tags, eq(tags.id, taggings.tagId))
    .where(eq(tags.ownerId, ownerId));
  const myTags = await tx.select({ id: tags.id, name: tags.name, about: tags.about, byHand: tags.byHand }).from(tags).where(eq(tags.ownerId, ownerId));
  const details = await tx
    .select({ id: tagDetails.id, tagId: tagDetails.tagId, name: tagDetails.name, kind: tagDetails.kind })
    .from(tagDetails)
    .innerJoin(tags, eq(tags.id, tagDetails.tagId))
    .where(eq(tags.ownerId, ownerId))
    .orderBy(asc(tagDetails.position), asc(tagDetails.id));
  const values = await tx
    .select({ entryId: taggingValues.targetId, tag: tags.name, detail: tagDetails.name, thingId: taggingValues.thingId, words: taggingValues.words, set: taggingValues.set })
    .from(taggingValues)
    .innerJoin(tagDetails, eq(tagDetails.id, taggingValues.detailId))
    .innerJoin(tags, eq(tags.id, taggingValues.tagId))
    .where(and(eq(tags.ownerId, ownerId), eq(taggingValues.targetType, "entry")))
    .orderBy(asc(taggingValues.set), asc(tagDetails.position), asc(tagDetails.id), asc(taggingValues.position), asc(taggingValues.id));

  const mine = and(eq(entries.ownerId, ownerId), eq(entries.status, "confirmed"));
  const myEntries = await tx
    .select({ id: entries.id, day: entries.day, datePrecision: entries.datePrecision, title: entries.title, body: entries.body, createdAt: entries.createdAt })
    .from(entries)
    .where(mine)
    // The oldest first, and what has no date at the end.
    .orderBy(sql`${entries.day} asc nulls last`, sql`case ${entries.datePrecision} when 'year' then 0 when 'month' then 1 else 2 end`, asc(entries.createdAt), asc(entries.id));
  const links = await tx
    .select({ entryId: entryLinks.entryId, thingId: entryLinks.thingId, role: entryLinks.role, detail: entryLinks.detail })
    .from(entryLinks)
    .innerJoin(entries, eq(entries.id, entryLinks.entryId))
    .where(mine)
    .orderBy(asc(entryLinks.position), asc(entryLinks.id));
  const photos = await tx
    .select({ entryId: entryPhotos.entryId, immichId: entryPhotos.immichId, kind: entryPhotos.kind, takenAt: entryPhotos.takenAt, lat: entryPhotos.lat, lng: entryPhotos.lng })
    .from(entryPhotos)
    .innerJoin(entries, eq(entries.id, entryPhotos.entryId))
    .where(mine)
    .orderBy(asc(entryPhotos.takenAt), asc(entryPhotos.immichId));
  const events = await tx
    .select({ entryId: entryEvents.entryId, eventId: entryEvents.eventId, title: entryEvents.title, startsAt: entryEvents.startsAt })
    .from(entryEvents)
    .innerJoin(entries, eq(entries.id, entryEvents.entryId))
    .where(mine)
    .orderBy(asc(entryEvents.startsAt), asc(entryEvents.eventId));
  const sources = await tx
    .select({ entryId: entrySources.entryId, noteId: entrySources.noteId, mediaId: entrySources.mediaId })
    .from(entrySources)
    .innerJoin(entries, eq(entries.id, entrySources.entryId))
    .where(mine)
    .orderBy(asc(entrySources.noteId), asc(entrySources.mediaId));

  const myDays = await tx
    .select({ day: days.day, status: days.status, journal: days.journal, tripSettled: days.tripSettled })
    .from(days)
    .where(and(eq(days.ownerId, ownerId), or(ne(days.status, "open"), and(isNotNull(days.journal), ne(days.journal, "")), days.tripSettled)))
    .orderBy(asc(days.day));
  const myNotes = await tx.select().from(notes).where(eq(notes.ownerId, ownerId)).orderBy(asc(notes.capturedAt), asc(notes.id));
  const files = await tx
    .select({
      id: media.id,
      noteId: media.noteId,
      kind: media.kind,
      path: media.path,
      durationMs: media.durationMs,
      transcript: media.transcript,
      day: notes.day,
      capturedAt: notes.capturedAt,
      timezone: notes.timezone,
      immichId: media.immichAssetId,
      takenAt: media.takenAt,
      lat: media.lat,
      lng: media.lng,
    })
    .from(media)
    .innerJoin(notes, eq(notes.id, media.noteId))
    .where(eq(media.ownerId, ownerId))
    .orderBy(asc(notes.capturedAt), asc(notes.id), asc(media.position), asc(media.id));

  const myLists = await tx
    .select({ id: lists.id, name: lists.name, description: lists.description, ranked: lists.ranked, ticksOff: lists.ticksOff, suggests: lists.suggests, tagId: lists.tagId, leaveOut: lists.leaveOut, noteId: lists.noteId })
    .from(lists)
    .where(eq(lists.ownerId, ownerId));
  const items = await tx
    .select({
      listId: listItems.listId,
      thingId: listItems.thingId,
      line: listItems.line,
      note: listItems.note,
      suggestedBy: listItems.suggestedBy,
      noteId: listItems.noteId,
      doneOn: listItems.doneOn,
      donePrecision: listItems.donePrecision,
      doneEntryId: listItems.doneEntryId,
      notBy: listItems.notBy,
      reaction: listItems.reaction,
      provisional: listItems.provisional,
      added: sql<string>`to_char(${listItems.createdAt} at time zone 'UTC', 'YYYY-MM-DD')`,
    })
    .from(listItems)
    .innerJoin(lists, eq(lists.id, listItems.listId))
    .where(eq(lists.ownerId, ownerId))
    .orderBy(asc(listItems.position), asc(listItems.id));
  const answers = await tx
    .select({ listId: comparisons.listId, winnerId: comparisons.winnerId, loserId: comparisons.loserId })
    .from(comparisons)
    .innerJoin(lists, eq(lists.id, comparisons.listId))
    .where(eq(lists.ownerId, ownerId))
    .orderBy(asc(comparisons.createdAt), asc(comparisons.id));

  return {
    // A dish comes after the places, because it names one.
    things: myThings.sort((a, b) => THING_KINDS.indexOf(a.kind) - THING_KINDS.indexOf(b.kind) || byName(a, b)),
    ids: Map.groupBy(ids.sort((a, b) => inOrder(a.source, b.source) || inOrder(a.externalId, b.externalId)), ({ thingId }) => thingId),
    tagged: Map.groupBy(tagged, ({ type, id }) => `${type} ${id}`),
    tags: myTags.sort(byName),
    details: Map.groupBy(details, ({ tagId }) => tagId),
    values: Map.groupBy(values.sort((a, b) => inOrder(a.tag, b.tag)), ({ entryId }) => entryId),
    entries: myEntries,
    links: Map.groupBy(links, ({ entryId }) => entryId),
    photos: Map.groupBy(photos, ({ entryId }) => entryId),
    events: Map.groupBy(events, ({ entryId }) => entryId),
    sources: Map.groupBy(sources, ({ entryId }) => entryId),
    days: myDays,
    notes: myNotes,
    media: files,
    lists: myLists.sort(byName),
    items: Map.groupBy(items, ({ listId }) => listId),
    answers: Map.groupBy(answers, ({ listId }) => listId),
  };
}

type MediaFile = Awaited<ReturnType<typeof readLog>>["media"][number];

/** Looks up every file on the disk and names it after when it was taken: "files/2026-12-22 14.32.05.jpg". */
async function findFiles(all: readonly MediaFile[], uploadsDir: string): Promise<{ files: ExportFile[]; nameOf: Map<string, string>; missing: number }> {
  const root = resolve(uploadsDir);
  const files: ExportFile[] = [];
  const nameOf = new Map<string, string>();
  const taken = new Set<string>();
  let missing = 0;
  for (const { id, path, day, capturedAt, timezone } of all) {
    const at = path === null ? null : resolve(root, path);
    const found = at?.startsWith(root + sep) ? await stat(at).catch(() => null) : null;
    if (!at || !found?.isFile()) {
      missing += 1;
      continue;
    }
    const base = `files/${day} ${clockOf(capturedAt, timezone)}`;
    let name = `${base}${extname(at)}`;
    for (let count = 2; taken.has(name); count += 1) name = `${base} (${count})${extname(at)}`;
    taken.add(name);
    nameOf.set(id, name);
    files.push({ path: at, name, size: found.size, at: capturedAt });
  }
  return { files, nameOf, missing };
}

/** The time on the clock there, with dots, because a colon cannot be in the name of a file everywhere. */
function clockOf(moment: Date, timezone: string): string {
  const clock = (timeZone: string) => new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(moment).replaceAll(":", ".");
  try {
    return clock(timezone);
  } catch {
    return clock("UTC");
  }
}
