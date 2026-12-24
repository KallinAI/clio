import {
  type BirthdayDTO,
  calledBy,
  type EntryDTO,
  type EntryLinkDTO,
  type EntryPrecision,
  type EntryStatus,
  type EventRef,
  formatEntryDate,
  formatPartialDate,
  type MediaDTO,
  type MentionsDTO,
  type NamedOnListDTO,
  namedIn,
  type NoteDTO,
  type OnListDTO,
  type PhotoRef,
  type Progress,
  type Reaction,
  type TagValueDTO,
  type ThingDTO,
  type ThingHit,
  type ThingKind,
  type ThingPageDTO,
  type WorkMedium,
} from "@forget-me-not/schema";
import { and, asc, count, countDistinct, desc, eq, exists, gte, inArray, isNotNull, ne, or, type SQL, sql } from "drizzle-orm";
import { type AnyPgColumn, alias } from "drizzle-orm/pg-core";
import type { Db, DbOrTx } from "./db/client.ts";
import { entries, entryEvents, entryLinks, entryPhotos, entrySources, listItems, lists, media, notes, photoGroups, tagDetails, taggings, taggingValues, tags, things } from "./db/schema.ts";
import { catalogOf } from "./lookup/works.ts";
import { mediaForNotes, toMediaDTO, toNoteDTO } from "./notes.ts";
import { isNoStar } from "./things.ts";

/** Every query here is scoped to one owner. Nothing reads across accounts. */

export type EntryRow = typeof entries.$inferSelect;

/** The tags of a thing, by name. */
export const tagsOfThing = sql<string[]>`coalesce((
  select json_agg(${tags.name} order by ${tags.name})
  from ${taggings} join ${tags} on ${tags.id} = ${taggings.tagId}
  where ${taggings.targetType} = 'thing' and ${taggings.targetId} = ${things.id}), '[]')`;

export async function listThings(
  db: Db,
  ownerId: string,
  filter: { kind?: ThingKind; id?: string } = {},
): Promise<ThingDTO[]> {
  const place = alias(things, "place");
  const rows = await db
    .select({
      id: things.id,
      kind: things.kind,
      name: things.name,
      aliases: things.aliases,
      data: things.data,
      tags: tagsOfThing,
      placeId: place.id,
      placeName: place.name,
    })
    .from(things)
    .leftJoin(place, eq(place.id, things.placeId))
    .where(
      and(
        eq(things.ownerId, ownerId),
        filter.kind ? eq(things.kind, filter.kind) : undefined,
        filter.id ? eq(things.id, filter.id) : undefined,
      ),
    )
    .orderBy(asc(things.kind), asc(things.name));

  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    name: r.name,
    aliases: r.aliases,
    data: r.data,
    tags: r.tags,
    place: r.placeId && r.placeName ? { id: r.placeId, kind: "place", name: r.placeName } : null,
  }));
}

/** Everyone whose birthday is known. */
export const listBirthdays = (db: Db, ownerId: string): Promise<BirthdayDTO[]> =>
  db
    .select({ id: things.id, name: things.name, birthday: sql<string>`${things.data} ->> 'birthday'` })
    .from(things)
    .where(and(eq(things.ownerId, ownerId), eq(things.kind, "person"), sql`${things.data} ? 'birthday'`))
    .orderBy(asc(things.name), asc(things.id));

/**
 * Newest first. A month or year sits at the start of its period, after any
 * exact date that falls on that same day, so the order never depends on chance.
 * What has no date is last, by its title, which is all there is to find it by.
 */
export const newestFirst = [
  sql`${entries.day} desc nulls last`,
  sql`case ${entries.datePrecision} when 'day' then 0 when 'month' then 1 else 2 end`,
  sql`case when ${entries.day} is null then lower(${entries.title}) end`,
  desc(entries.createdAt),
  desc(entries.id),
];

/** One of these ids, sent as a single list, so that it does not matter how many there are. */
export const isOneOf = (id: AnyPgColumn, ids: readonly string[]) => sql`${id} = any(${sql.param(ids)}::uuid[])`;

/** Entries of these days, the first and the last included. One known only by its month or its year counts when all of that is among them. */
export const isWithin = ({ from, to }: { from?: string; to?: string }): SQL | undefined =>
  and(
    from ? gte(entries.day, from) : undefined,
    to ? sql`${entries.day} + case ${entries.datePrecision} when 'year' then interval '1 year' when 'month' then interval '1 month' else interval '1 day' end <= ${to}::date + interval '1 day'` : undefined,
  );

/** An entry that is linked to this thing, optionally only in the ways that match `how`. */
function linkedTo(db: DbOrTx, thingId: string, how?: SQL): SQL {
  return exists(
    db
      .select({ id: entryLinks.id })
      .from(entryLinks)
      .where(and(eq(entryLinks.entryId, entries.id), eq(entryLinks.thingId, thingId), how)),
  );
}

/** An entry that names this thing in a detail of a tag: a gift for Mom. That is no way of being with her. */
const namedFor = (db: DbOrTx, thingId: string): SQL =>
  exists(
    db
      .select({ id: taggingValues.id })
      .from(taggingValues)
      .where(and(eq(taggingValues.targetType, "entry"), eq(taggingValues.targetId, entries.id), eq(taggingValues.thingId, thingId))),
  );

/**
 * The log, newest first. Only confirmed entries are part of the log, so those
 * are what you get unless you ask for another status.
 */
export async function listEntries(
  db: Db,
  ownerId: string,
  filter: { thingId?: string; limit?: number; status?: EntryStatus } = {},
): Promise<EntryDTO[]> {
  const limit = Math.min(filter.limit ?? 200, 500);
  const rows = await db
    .select()
    .from(entries)
    .where(
      and(
        eq(entries.ownerId, ownerId),
        eq(entries.status, filter.status ?? "confirmed"),
        filter.thingId ? or(linkedTo(db, filter.thingId), namedFor(db, filter.thingId)) : undefined,
      ),
    )
    .orderBy(...newestFirst)
    .limit(limit);
  return hydrateEntries(db, ownerId, rows);
}

/** One entry, to look at or change by itself. */
export async function getEntry(db: Db, ownerId: string, entryId: string): Promise<EntryDTO | null> {
  const rows = await db.select().from(entries).where(and(eq(entries.id, entryId), eq(entries.ownerId, ownerId)));
  const [entry] = await hydrateEntries(db, ownerId, rows);
  return entry ?? null;
}

/** These entries, in no particular order. */
export async function entriesById(db: Db, ownerId: string, ids: readonly string[]): Promise<EntryDTO[]> {
  if (ids.length === 0) return [];
  return hydrateEntries(db, ownerId, await db.select().from(entries).where(and(eq(entries.ownerId, ownerId), isOneOf(entries.id, ids))));
}

/** What entries say for the details of their tags, or of one of them, by entry. */
export async function valuesOf(db: DbOrTx, entryIds: readonly string[], tag?: string): Promise<Map<string, TagValueDTO[]>> {
  const found = new Map<string, TagValueDTO[]>();
  if (entryIds.length === 0) return found;
  const rows = await db
    .select({
      entryId: taggingValues.targetId,
      tag: tags.name,
      detailId: tagDetails.id,
      name: tagDetails.name,
      kind: tagDetails.kind,
      words: taggingValues.words,
      set: taggingValues.set,
      thingId: things.id,
      thingKind: things.kind,
      thingName: things.name,
    })
    .from(taggingValues)
    .innerJoin(tagDetails, eq(tagDetails.id, taggingValues.detailId))
    .innerJoin(tags, eq(tags.id, taggingValues.tagId))
    .leftJoin(things, eq(things.id, taggingValues.thingId))
    .where(and(eq(taggingValues.targetType, "entry"), isOneOf(taggingValues.targetId, entryIds), tag === undefined ? undefined : sql`lower(${tags.name}) = lower(${tag})`))
    .orderBy(asc(tags.name), asc(taggingValues.set), asc(tagDetails.position), asc(tagDetails.id), asc(taggingValues.position), asc(taggingValues.id));
  for (const { entryId, thingId, thingKind, thingName, ...value } of rows) {
    const thing = thingId && thingKind && thingName ? { id: thingId, kind: thingKind, name: thingName } : null;
    found.set(entryId, [...(found.get(entryId) ?? []), { ...value, thing }]);
  }
  return found;
}

/** A photo of an entry, the way the app gets it. */
export const photoRefOf = ({ immichId, kind, takenAt, lat, lng }: typeof entryPhotos.$inferSelect): PhotoRef => ({ id: immichId, kind, takenAt: takenAt.toISOString(), latitude: lat, longitude: lng });

/** Turns entry rows into what the app reads: each with its links, tags and sources, in the order given. */
export async function hydrateEntries(db: DbOrTx, ownerId: string, rows: EntryRow[]): Promise<EntryDTO[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);

  const linkRows = await db
    .select({
      entryId: entryLinks.entryId,
      role: entryLinks.role,
      detail: entryLinks.detail,
      position: entryLinks.position,
      thingId: things.id,
      thingKind: things.kind,
      thingName: things.name,
    })
    .from(entryLinks)
    .innerJoin(things, eq(things.id, entryLinks.thingId))
    .where(inArray(entryLinks.entryId, ids))
    .orderBy(asc(entryLinks.position));

  const tagRows = await db
    .select({ entryId: taggings.targetId, name: tags.name })
    .from(taggings)
    .innerJoin(tags, eq(tags.id, taggings.tagId))
    .where(and(eq(taggings.targetType, "entry"), inArray(taggings.targetId, ids)))
    .orderBy(asc(tags.name));
  const valuesByEntry = await valuesOf(db, ids);

  const sourceRows = await db
    .select({ entryId: entrySources.entryId, noteId: entrySources.noteId, mediaId: entrySources.mediaId })
    .from(entrySources)
    .where(inArray(entrySources.entryId, ids));
  const noteIds = [...new Set(sourceRows.map((s) => s.noteId).filter((id) => id !== null))];
  const mediaIds = [...new Set(sourceRows.map((s) => s.mediaId).filter((id) => id !== null))];

  const noteRows =
    noteIds.length > 0
      ? await db
          .select()
          .from(notes)
          .where(and(eq(notes.ownerId, ownerId), inArray(notes.id, noteIds)))
          .orderBy(asc(notes.capturedAt), asc(notes.id))
      : [];
  const noteFiles = await mediaForNotes(db, ownerId, noteIds);
  const shared = noteIds.length > 0 ? await db.select({ noteId: entrySources.noteId, entries: countDistinct(entrySources.entryId) }).from(entrySources).where(inArray(entrySources.noteId, noteIds)).groupBy(entrySources.noteId) : [];
  const others = new Map(shared.map(({ noteId, entries: its }) => [noteId, its - 1]));
  const notesById = new Map<string, NoteDTO>(noteRows.map((n) => [n.id, { ...toNoteDTO(n, noteFiles.get(n.id) ?? []), ...(others.get(n.id) ? { otherEntries: others.get(n.id) } : {}) }]));
  const noteOrder = new Map(noteRows.map((n, index) => [n.id, index]));

  const mediaRows =
    mediaIds.length > 0
      ? await db
          .select()
          .from(media)
          .where(and(eq(media.ownerId, ownerId), inArray(media.id, mediaIds)))
          .orderBy(asc(media.createdAt), asc(media.id))
      : [];
  const mediaById = new Map<string, MediaDTO>(mediaRows.map((m) => [m.id, toMediaDTO(m)]));
  const mediaOrder = new Map(mediaRows.map((m, index) => [m.id, index]));
  // A photo that is on a note of the entry is there already, and is not shown once more for being in Immich too.
  const ownPhotos = new Set(
    sourceRows.flatMap(({ entryId, noteId, mediaId }) =>
      [...(noteFiles.get(noteId ?? "") ?? []), ...mediaRows.filter(({ id }) => id === mediaId)].map(({ immichAssetId }) => `${entryId} ${immichAssetId}`),
    ),
  );

  const photoRows = await db
    .select()
    .from(entryPhotos)
    .where(inArray(entryPhotos.entryId, ids))
    .orderBy(asc(entryPhotos.takenAt), asc(entryPhotos.immichId));
  const photosByEntry = new Map<string, PhotoRef[]>();
  for (const p of photoRows) {
    if (ownPhotos.has(`${p.entryId} ${p.immichId}`)) continue;
    const list = photosByEntry.get(p.entryId) ?? [];
    list.push(photoRefOf(p));
    photosByEntry.set(p.entryId, list);
  }

  const eventRows = await db
    .select()
    .from(entryEvents)
    .where(inArray(entryEvents.entryId, ids))
    .orderBy(sql`${entryEvents.startsAt} asc nulls first`, asc(entryEvents.title), asc(entryEvents.eventId));
  const eventsByEntry = new Map<string, EventRef[]>();
  for (const e of eventRows) {
    const list = eventsByEntry.get(e.entryId) ?? [];
    list.push({ id: e.eventId, title: e.title, startsAt: e.startsAt?.toISOString() ?? null });
    eventsByEntry.set(e.entryId, list);
  }

  const linksByEntry = new Map<string, EntryLinkDTO[]>();
  for (const l of linkRows) {
    const list = linksByEntry.get(l.entryId) ?? [];
    list.push({ role: l.role, detail: l.detail, thing: { id: l.thingId, kind: l.thingKind, name: l.thingName } });
    linksByEntry.set(l.entryId, list);
  }
  const tagsByEntry = new Map<string, string[]>();
  for (const t of tagRows) {
    const list = tagsByEntry.get(t.entryId) ?? [];
    list.push(t.name);
    tagsByEntry.set(t.entryId, list);
  }
  const sourceNotes = new Map<string, string[]>();
  const sourceMedia = new Map<string, string[]>();
  for (const s of sourceRows) {
    if (s.noteId) sourceNotes.set(s.entryId, [...(sourceNotes.get(s.entryId) ?? []), s.noteId]);
    if (s.mediaId) sourceMedia.set(s.entryId, [...(sourceMedia.get(s.entryId) ?? []), s.mediaId]);
  }
  const inOrder = (list: string[], order: Map<string, number>) =>
    [...list].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));

  // Who, where and which tags you said yourself, next to old photos you wrote about.
  const groupRows = noteIds.length > 0 && photoRows.length > 0 ? await db.select({ noteId: photoGroups.noteId, shown: photoGroups.shown }).from(photoGroups).where(and(eq(photoGroups.ownerId, ownerId), inArray(photoGroups.noteId, noteIds))) : [];
  const shownWith = new Map(groupRows.map(({ noteId, shown }) => [noteId, shown]));
  const putOn = new Map(noteRows.map(({ id, tagsOn }) => [id, tagsOn]));
  /** Whether anything in it is the assistant's. In your own words alone nothing is: a short note is its title, a long one its text, and its tags have a #. */
  const isFilledIn = ({ id, clioAt, title, body }: EntryRow): boolean => {
    if (clioAt === null) return false;
    const yours = (sourceNotes.get(id) ?? []).flatMap((noteId) => shownWith.get(noteId) ?? []);
    const yourTags = [...yours.flatMap(({ tags: put }) => put), ...(sourceNotes.get(id) ?? []).flatMap((noteId) => putOn.get(noteId) ?? [])].map((name) => name.toLowerCase());
    const said = `${title}\n${body}`.toLowerCase();
    const isYourPhoto = (photo: PhotoRef) => yours.some(({ photos }) => photos.some((other) => other.id === photo.id));
    return (
      (title !== null && body !== null) ||
      (photosByEntry.get(id) ?? []).some((photo) => !isYourPhoto(photo)) ||
      eventsByEntry.has(id) ||
      (linksByEntry.get(id) ?? []).some(({ thing }) => !yours.some(({ links }) => links.some(({ thingId }) => thingId === thing.id))) ||
      (tagsByEntry.get(id) ?? []).some((tag) => !said.includes(`#${tag.toLowerCase()}`) && !yourTags.includes(tag.toLowerCase()))
    );
  };

  return rows.map((r) => ({
    id: r.id,
    date: formatEntryDate(r.day, r.datePrecision),
    precision: r.datePrecision,
    title: r.title,
    body: r.body,
    status: r.status,
    filledIn: isFilledIn(r),
    links: linksByEntry.get(r.id) ?? [],
    tags: tagsByEntry.get(r.id) ?? [],
    tagValues: valuesByEntry.get(r.id) ?? [],
    sources: {
      notes: inOrder(sourceNotes.get(r.id) ?? [], noteOrder)
        .map((id) => notesById.get(id))
        .filter((note) => note !== undefined),
      media: inOrder(sourceMedia.get(r.id) ?? [], mediaOrder)
        .map((id) => mediaById.get(id))
        .filter((file) => file !== undefined),
      photos: photosByEntry.get(r.id) ?? [],
      events: eventsByEntry.get(r.id) ?? [],
    },
  }));
}

/**
 * Which links count as "the last time" for each kind of thing. For a person
 * only being with them in person counts: calls, messages, mentions and an
 * unknown medium do not.
 */
const COUNTS_AS_LAST: Record<ThingKind, SQL> = {
  person: sql`${entryLinks.role} = 'with' and ${entryLinks.detail} ->> 'medium' = 'in_person'`,
  place: sql`${entryLinks.role} = 'at'`,
  dish: sql`${entryLinks.role} in ('ate', 'drank')`,
  work: sql`${entryLinks.role} in ('watched', 'read', 'listened', 'played')`,
};

export const countsForItsKind = sql`case ${things.kind} ${sql.join(
  Object.entries(COUNTS_AS_LAST).map(([kind, how]) => sql`when ${sql.raw(`'${kind}'`)} then ${how}`),
  sql` `,
)} else false end`;

/** The place a dish belongs to, read along with the dish. */
export const dishPlace = alias(things, "place");

/** The ones you liked most first. Something you said nothing about goes after what you liked and before what was only fine. */
const BEST_FIRST = (reaction: SQL.Aliased) => sql`case ${reaction} when 'loved' then 0 when 'liked' then 1 when 'fine' then 3 when 'disliked' then 4 else 2 end`;

const ON_LISTS = sql<ThingHit["lists"]>`coalesce((
  select json_agg(json_build_object('id', ${lists.id}, 'name', ${lists.name}, 'done', ${lists.ticksOff} and ${listItems.doneOn} is not null) order by lower(${lists.name}))
  from ${listItems} join ${lists} on ${lists.id} = ${listItems.listId}
  where ${listItems.thingId} = ${things.id}), '[]')`;

/** The lists something is on, with its place on the ranked ones. */
async function listsWith(db: Db, ownerId: string, thingId: string): Promise<OnListDTO[]> {
  const above = alias(listItems, "above");
  const rows = await db
    .select({
      id: lists.id,
      name: lists.name,
      itemId: listItems.id,
      ticksOff: lists.ticksOff,
      ranked: lists.ranked,
      provisional: listItems.provisional,
      doneOn: listItems.doneOn,
      donePrecision: listItems.donePrecision,
      above: sql<number>`(select count(*)::int from ${listItems} as ${above} where ${above.listId} = ${lists.id} and (${above.position}, ${above.id}) < (${listItems.position}, ${listItems.id}))`,
    })
    .from(listItems)
    .innerJoin(lists, eq(lists.id, listItems.listId))
    .where(and(eq(lists.ownerId, ownerId), eq(listItems.thingId, thingId)))
    .orderBy(sql`lower(${lists.name})`);
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    itemId: row.itemId,
    ticksOff: row.ticksOff,
    done: row.ticksOff && row.doneOn && row.donePrecision ? formatPartialDate(row.doneOn, row.donePrecision) : null,
    rank: row.ranked ? row.above + 1 : null,
    provisional: row.ranked && row.provisional,
  }));
}

/** So many lines about someone are shown at most. */
const MOST_NAMED = 50;

/**
 * What the lists say about someone in plain words: "Blanket for Mom", or a list
 * called "Gift ideas for Mom", which speaks for all that is on it. A first name
 * alone is them too, as long as nobody else goes by it. What is ticked off comes last.
 */
async function namedOnLists(db: Db, ownerId: string, person: ThingDTO): Promise<NamedOnListDTO[]> {
  const others = await db
    .select({ name: things.name, aliases: things.aliases })
    .from(things)
    .where(and(eq(things.ownerId, ownerId), eq(things.kind, "person"), ne(things.id, person.id)));
  const theirs = new Set(others.flatMap(({ name, aliases }) => [name, ...aliases].flatMap(calledBy)).map((name) => name.toLowerCase()));
  const own = [person.name, ...person.aliases];
  const names = [...new Set([...own, ...own.flatMap(calledBy).filter((name) => !theirs.has(name.toLowerCase()))])];
  const isNamed = (text: string) => namedIn(text, names).length > 0;

  const rows = await db
    .select({ list: { id: lists.id, name: lists.name }, line: listItems.line, ticksOff: lists.ticksOff, doneOn: listItems.doneOn, donePrecision: listItems.donePrecision })
    .from(lists)
    .leftJoin(listItems, and(eq(listItems.listId, lists.id), isNotNull(listItems.line)))
    .where(eq(lists.ownerId, ownerId))
    .orderBy(sql`${listItems.doneOn} desc nulls first`, desc(listItems.createdAt), desc(listItems.id));
  const called = new Map(rows.filter(({ list }) => isNamed(list.name)).map(({ list }) => [list.id, list]));
  const lines = rows.filter(({ list, line }) => !called.has(list.id) && line !== null && isNamed(line));
  return [
    ...[...called.values()].map((list) => ({ list, line: null, done: null })),
    ...lines.map(({ list, line, ticksOff, doneOn, donePrecision }) => ({ list, line, done: ticksOff && doneOn && donePrecision ? formatPartialDate(doneOn, donePrecision) : null })),
  ].slice(0, MOST_NAMED);
}

/** What names somebody and says no more, for each person: how often, and the last time. */
const mentionsOf = (db: DbOrTx) => {
  const latest = sql`order by ${sql.join(newestFirst, sql`, `)}`;
  return db
    .select({
      thingId: sql<string>`${entryLinks.thingId}`.as("named_id"),
      times: sql<number>`count(distinct ${entries.id})::int`.as("named_times"),
      entryId: sql<string>`(array_agg(${entries.id} ${latest}))[1]`.as("named_entry"),
      day: sql<string | null>`(array_agg(${entries.day}::text ${latest}))[1]`.as("named_day"),
      precision: sql<EntryPrecision>`(array_agg(${entries.datePrecision} ${latest}))[1]`.as("named_precision"),
    })
    .from(entryLinks)
    .innerJoin(entries, eq(entries.id, entryLinks.entryId))
    .where(and(eq(entries.status, "confirmed"), eq(entryLinks.role, "mentioned"), eq(entryLinks.thingId, things.id), eq(things.kind, "person")))
    .groupBy(entryLinks.thingId)
    .as("mentions");
};
const asMentions = ({ times, entryId, day, precision }: { times: number; entryId: string; day: string | null; precision: EntryPrecision }): MentionsDTO => ({
  times,
  last: day ? { entryId, date: formatEntryDate(day, precision) } : null,
});

/**
 * Things with the last time that counts, how often there was one, and how you
 * last found them. The most recent first, after whatever `first` says goes before.
 * What you did without knowing when counts, but it is never the last time.
 * Whoever everyone has heard of comes after the people you know.
 *
 * With `among`, only those entries are looked at, the links that match `how`
 * are the ones that count, and what has none is left out.
 */
export async function thingHits(
  db: DbOrTx,
  ownerId: string,
  which: { where?: SQL; first?: SQL; best?: boolean; limit: number; among?: { entryIds: readonly string[]; how: SQL | undefined } },
): Promise<ThingHit[]> {
  const { among } = which;
  const latest = sql`order by ${sql.join(newestFirst, sql`, `)}`;
  const history = db
    .select({
      thingId: entryLinks.thingId,
      times: sql<number>`count(distinct ${entries.id})::int`.as("times"),
      entryId: sql<string | null>`(array_agg(${entries.id} ${latest}))[1]`.as("last_entry"),
      day: sql<string | null>`(array_agg(${entries.day}::text ${latest}))[1]`.as("last_day"),
      precision: sql<EntryPrecision | null>`(array_agg(${entries.datePrecision} ${latest}))[1]`.as("last_precision"),
      reaction: sql<Reaction | null>`(array_agg(${entryLinks.detail} ->> 'reaction' ${latest}) filter (where ${entryLinks.detail} ? 'reaction'))[1]`.as(
        "last_reaction",
      ),
      progress: sql<Progress | null>`(array_agg(${entryLinks.detail} ->> 'progress' ${latest}))[1]`.as("last_progress"),
    })
    .from(entryLinks)
    .innerJoin(entries, eq(entries.id, entryLinks.entryId))
    .where(
      and(
        eq(entries.status, "confirmed"),
        // A few things are quickest one by one. Among given entries it is the entries that are gone through, once.
        among ? and(isOneOf(entryLinks.entryId, among.entryIds), among.how) : and(eq(entryLinks.thingId, things.id), countsForItsKind),
      ),
    )
    .groupBy(entryLinks.thingId)
    .as("history");
  const mentions = mentionsOf(db);

  const rows = await db
    .select({
      id: things.id,
      kind: things.kind,
      name: things.name,
      cover: sql<string | null>`${things.data} ->> 'cover'`,
      medium: sql<WorkMedium | null>`${things.data} ->> 'medium'`,
      lists: ON_LISTS,
      placeId: dishPlace.id,
      placeName: dishPlace.name,
      times: history.times,
      entryId: history.entryId,
      day: history.day,
      precision: history.precision,
      reaction: history.reaction,
      progress: history.progress,
      mentioned: { times: mentions.times, entryId: mentions.entryId, day: mentions.day, precision: mentions.precision },
    })
    .from(things)
    .leftJoin(dishPlace, eq(dishPlace.id, things.placeId))
    .leftJoinLateral(history, eq(history.thingId, things.id))
    .leftJoinLateral(mentions, eq(mentions.thingId, things.id))
    .where(and(eq(things.ownerId, ownerId), which.where, among ? sql`${history.times} > 0` : undefined))
    .orderBy(
      ...(which.first ? [which.first] : []),
      ...(which.best ? [BEST_FIRST(history.reaction), desc(history.times)] : []),
      sql`${history.day} desc nulls last`,
      sql`${isNoStar} desc`,
      sql`${mentions.day} desc nulls last`,
      asc(things.name),
      asc(things.id),
    )
    .limit(which.limit);

  return rows.map((row) => ({
    id: row.id,
    kind: row.kind,
    name: row.name,
    place: row.placeId && row.placeName ? { id: row.placeId, kind: "place", name: row.placeName } : null,
    last: row.entryId && row.day && row.precision ? { entryId: row.entryId, date: formatEntryDate(row.day, row.precision) } : null,
    times: row.times ?? 0,
    ...(row.mentioned?.times ? { mentioned: asMentions(row.mentioned) } : {}),
    reaction: row.reaction,
    progress: row.progress,
    cover: row.cover,
    medium: row.medium,
    lists: row.lists,
  }));
}

/** One thing with its history. Only confirmed entries count; suggestions are not part of the log. */
export async function getThingPage(db: Db, ownerId: string, thingId: string): Promise<ThingPageDTO | null> {
  const [thing] = await listThings(db, ownerId, { id: thingId });
  if (!thing) return null;

  const counted = and(
    eq(entries.ownerId, ownerId),
    eq(entries.status, "confirmed"),
    linkedTo(db, thingId, COUNTS_AS_LAST[thing.kind]),
  );
  const [last] = await db
    .select({ id: entries.id, day: entries.day, precision: entries.datePrecision, title: entries.title })
    .from(entries)
    .where(and(counted, isNotNull(entries.day)))
    .orderBy(...newestFirst)
    .limit(1);
  const [total] = await db.select({ times: count() }).from(entries).where(counted);

  const dishes = thing.kind === "place" ? await thingHits(db, ownerId, { where: eq(things.placeId, thingId), limit: 200 }) : [];
  const [person] = thing.kind === "person" ? await thingHits(db, ownerId, { where: eq(things.id, thingId), limit: 1 }) : [];
  return {
    thing,
    tags: thing.tags,
    catalog: thing.kind === "work" ? await catalogOf(db, thingId) : null,
    lists: await listsWith(db, ownerId, thingId),
    named: thing.kind === "person" ? await namedOnLists(db, ownerId, thing) : [],
    last:
      last?.day && last.precision !== "unknown"
        ? { entryId: last.id, date: formatPartialDate(last.day, last.precision), precision: last.precision, title: last.title }
        : null,
    times: total?.times ?? 0,
    ...(person?.mentioned ? { mentioned: person.mentioned } : {}),
    dishes,
    entries: await listEntries(db, ownerId, { thingId, limit: 200 }),
  };
}
