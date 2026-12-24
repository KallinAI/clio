import { calledBy, daysInWords, type EntryDTO, localDay, MOST_SHARED_ENTRIES, namedIn, type PlaceData, type ShareableEntry, type ShareLookDTO, type ShareOf, type SharePhoto, spanInWords } from "@forget-me-not/schema";
import { and, desc, eq, exists, or, type SQL, sql } from "drizzle-orm";
import { isGuessed } from "../assist/guess.ts";
import type { Db } from "../db/client.ts";
import { entries, entryLinks, taggings, tags, things } from "../db/schema.ts";
import { hydrateEntries, isOneOf, isWithin } from "../queries.ts";

/**
 * What there is to put on a page: some entries, in the order they come on it,
 * each with what it could say there. What a page really has on it is what was
 * chosen from this (`pageOf` in the schema).
 *
 * Every function here is scoped to one owner. Nothing reads across accounts.
 */

/** When an entry was during its day: its first photo, else its first note, else when it was saved. A screenshot can be from long before. */
const timeOf = sql`coalesce(
  least(
    (select min(p.taken_at) from entry_photos as p where p.entry_id = ${entries.id} and p.kind <> 'screenshot'),
    (select min(m.taken_at) from entry_sources as s join media as m on m.note_id = s.note_id where s.entry_id = ${entries.id})),
  (select min(n.captured_at) from entry_sources as s join notes as n on n.id = s.note_id where s.entry_id = ${entries.id}),
  ${entries.createdAt})`;

/** The last ones first, so that those are what is left when there are more than fit. A month comes before its days, and what has no date is at the end of the page. */
const lastFirst = [
  sql`${entries.day} desc nulls first`,
  sql`case ${entries.datePrecision} when 'day' then 0 when 'month' then 1 else 2 end`,
  desc(timeOf),
  desc(entries.id),
];

/** `also` are entries that are on the page already. One that lost the tag since is still there to be changed. */
const entriesFor = (db: Db, ownerId: string, of: ShareOf, also: readonly string[]) => (also.length > 0 ? or(entriesOf(db, ownerId, of), isOneOf(entries.id, also)) : entriesOf(db, ownerId, of));

function entriesOf(db: Db, ownerId: string, of: ShareOf): SQL | undefined {
  if ("entries" in of) return isOneOf(entries.id, of.entries);
  if ("from" in of) return isWithin(of);
  return exists(
    db
      .select({ id: taggings.tagId })
      .from(taggings)
      .innerJoin(tags, eq(tags.id, taggings.tagId))
      .where(and(eq(taggings.targetType, "entry"), eq(taggings.targetId, entries.id), eq(tags.ownerId, ownerId), sql`lower(${tags.name}) = lower(${of.tag})`)),
  );
}

export async function lookAt(db: Db, ownerId: string, of: ShareOf, also: readonly string[] = []): Promise<ShareLookDTO> {
  const [rows, mine, [tag]] = await Promise.all([
    db
      .select()
      .from(entries)
      .where(and(eq(entries.ownerId, ownerId), eq(entries.status, "confirmed"), entriesFor(db, ownerId, of, also)))
      .orderBy(...lastFirst)
      .limit(MOST_SHARED_ENTRIES + 1),
    db.select({ id: things.id, kind: things.kind, name: things.name, aliases: things.aliases, data: things.data }).from(things).where(eq(things.ownerId, ownerId)),
    "tag" in of ? db.select({ name: tags.name }).from(tags).where(and(eq(tags.ownerId, ownerId), sql`lower(${tags.name}) = lower(${of.tag})`)) : [],
  ]);
  // An author goes by the whole name only. "Joe's Diner" is not called after any of them.
  const called = ({ name, aliases, data }: (typeof mine)[number]) => (data.public === true ? [name, ...aliases].filter((its) => /\s/.test(its.trim())) : [name, ...aliases].flatMap(calledBy));
  const names = [...new Set(mine.filter(({ kind }) => kind === "person").flatMap(called))].sort();
  const places = new Map(mine.filter(({ kind }) => kind === "place").map(({ id, name, data }) => [id, { name, data: data as PlaceData }]));
  const all = await hydrateEntries(db, ownerId, rows.slice(0, MOST_SHARED_ENTRIES).reverse());
  // As long as the assistant only guesses who a name means, a page says nothing of them.
  const guessed = await db.select({ entryId: entryLinks.entryId, thingId: entryLinks.thingId }).from(entryLinks).where(and(isOneOf(entryLinks.entryId, all.map(({ id }) => id)), isGuessed(entryLinks)));
  const isSure = (entry: EntryDTO) => ({ ...entry, links: entry.links.filter(({ thing }) => !guessed.some(({ entryId, thingId }) => entryId === entry.id && thingId === thing.id)) });
  return {
    of,
    title: titleOf("tag" in of ? (tag?.name ?? of.tag) : "from" in of ? daysInWords(of) : (spanInWords(all.map(({ date }) => date)) ?? "")),
    entries: all.map((entry) => shareable(isSure(entry), places, names)),
    more: rows.length > MOST_SHARED_ENTRIES,
    names,
  };
}

const titleOf = (name: string) => `${name.charAt(0).toUpperCase()}${name.slice(1)}`;

interface Place {
  name: string;
  data: PlaceData;
}

/** Places that go by a name of their own. Any other one could be called after whoever lives there. */
const PUBLIC = new Set(["restaurant", "bar", "cafe", "lodging", "venue", "park", "shop", "city"]);

/** Where it was: "Joe's Diner, Springfield". Your own home and work say nothing. Without `named`, neither does anywhere that is somebody's. */
export function whereOf(places: readonly Place[], names: readonly string[], named: boolean): string | null {
  const away = places.filter(({ data }) => data.routine !== true);
  const towns = away.filter(({ data }) => data.category === "city");
  const spots = away.filter(({ data }) => data.category !== "city");
  const shown = named ? spots : spots.filter(({ name, data }) => PUBLIC.has(data.category ?? "") || (data.category !== "home" && namedIn(name, names).length === 0));
  const says = [...new Set([...shown.map(({ name }) => name), ...spots.flatMap(({ data }) => data.city ?? []), ...towns.map(({ name }) => name)])];
  // "Hotel Duluth, Duluth" says it twice.
  return says.filter((name, at) => !says.slice(0, at).some((before) => before.toLowerCase().endsWith(name.toLowerCase()))).join(", ") || null;
}

/** When it was, as far as that is known: a note about an earlier day says nothing about when. */
function momentOf({ date, sources }: EntryDTO): string | null {
  const taken = [...sources.photos.filter(({ kind }) => kind !== "screenshot"), ...sources.notes.flatMap(({ media }) => media)].flatMap(({ takenAt }) => takenAt ?? []);
  const written = sources.notes.filter(({ capturedAt, timezone }) => localDay(new Date(capturedAt), timezone) === date).map(({ capturedAt }) => capturedAt);
  return (taken.length > 0 ? taken : written).sort()[0] ?? null;
}

function shareable(entry: EntryDTO, places: ReadonlyMap<string, Place>, names: readonly string[]): ShareableEntry {
  const at = entry.links.flatMap(({ role, thing }) => (role === "at" ? (places.get(thing.id) ?? []) : []));
  const files = [...entry.sources.notes.flatMap(({ media }) => media), ...entry.sources.media];
  const photos: SharePhoto[] = [
    ...files.filter(({ kind, stored, screenshot }) => kind === "photo" && stored && !screenshot).map(({ id }) => ({ id, from: "note" as const })),
    ...entry.sources.photos.filter(({ kind }) => kind === "photo").map(({ id }) => ({ id, from: "immich" as const })),
  ];
  return {
    id: entry.id,
    date: entry.date,
    at: momentOf(entry),
    title: entry.title,
    body: entry.body,
    where: whereOf(at, names, true),
    whereUnnamed: whereOf(at, names, false),
    who: [...new Set(entry.links.filter(({ role, detail }) => role === "with" && detail.medium === "in_person").map(({ thing }) => thing.name))],
    photos: [...new Map(photos.map((photo) => [photo.id, photo])).values()],
  };
}
