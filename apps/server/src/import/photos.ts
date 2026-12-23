import { createHash } from "node:crypto";
import { checkImport, type ImportEntry, type ImportThing, type ParsedImport, type PhotoChoices, type PhotoHistoryDTO, PHOTOS_SOURCE, type ThingSummary } from "@clio/schema";
import { and, asc, eq, sql } from "drizzle-orm";
import { type Connect, IMMICH_PERSON, knownFaces, openImmich } from "../connect/connections.ts";
import { townName } from "../connect/cities.ts";
import { type Known, lookThrough, momentsIn, tally } from "../connect/history.ts";
import type { ImmichPhoto } from "../connect/immich.ts";
import { isYou, placeRightAt, RECONNECT } from "../connect/photos.ts";
import { queuePhotos } from "../connect/queue.ts";
import type { Db } from "../db/client.ts";
import { importRecords, things } from "../db/schema.ts";
import { logSince } from "../days.ts";

/**
 * Looking through the years of photos in Immich for who you were with and
 * where. The library is read once, in the background. What it shows and what
 * comes in is worked out from that each time, with the log as it is then.
 *
 * Only the days before your log begins: from then on the photos are on the page
 * of their day. And only what the log does not say about a day already, so doing
 * it again later, with more faces named in Immich, brings what is new.
 */

/** A date begins up to this long before it does in London. */
const AHEAD_MS = 14 * 3_600_000;

/** Begins reading your photos. Does nothing when they were read a moment ago, except with `again`. */
export async function readPhotoHistory(db: Db, connect: Connect, ownerId: string, again: boolean): Promise<void> {
  const account = await openImmich(db, connect, ownerId);
  if (!account?.key || (!again && connect.libraries.open(ownerId)?.state === "ready")) return;
  const { immich, key, userId } = account;
  const since = await logSince(db, ownerId);
  const before = since ? Date.parse(`${since}T00:00:00Z`) + AHEAD_MS : Date.now() + AHEAD_MS;
  connect.libraries.read(ownerId, async (onRead) => {
    const photos = await immich.history(key, userId, new Date(before), onRead);
    const albums = await immich.albums(key, userId);
    // Whatever goes wrong with the groups to write about, who and where can still come in.
    await queuePhotos(db, connect, ownerId, { userId, photos, albums }).catch((error: unknown) => console.error("Old photos could not be put into groups:", error));
    return photos;
  });
}

const DAY_MS = 86_400_000;

/** The same to have groups of them to write about, which only needs doing now and then. */
export async function readForGroups(db: Db, connect: Connect, ownerId: string, again: boolean): Promise<void> {
  const last = (await openImmich(db, connect, ownerId))?.grouped?.at;
  if (again || !last || Date.now() - Date.parse(last) > DAY_MS) await readPhotoHistory(db, connect, ownerId, true);
}

/** How far that is, and what was found. `from` is the year to start with: without one, the first with a photo that says where it was taken. */
export async function photoHistory(db: Db, connect: Connect, ownerId: string, from: number | null): Promise<PhotoHistoryDTO> {
  const only = (state: PhotoHistoryDTO["state"], problem: string | null = null, read = 0): PhotoHistoryDTO => ({ state, problem, read, found: null });
  if (!connect.immich) return only("off");
  const account = await openImmich(db, connect, ownerId);
  if (!account) return only("unconnected");
  if (!account.key) return only("problem", RECONNECT);
  const library = connect.libraries.open(ownerId);
  if (!library) return only("idle");
  if (library.state === "reading") return only("reading", null, library.read);
  if (library.state === "problem") return only("problem", library.problem, library.read);

  const { spots: all, towns, homes, known, faces, mine, since } = await lookedThrough(db, ownerId, library.photos, {});
  const spots = all.filter(({ photos }) => photos.some(tells));
  const years = [...new Set(spots.map(({ date }) => yearOf(date)))].sort((a, b) => a - b);
  // Photos from before there was a phone to take them with are often scans, with whoever was in them long before you were.
  const first = spots.find(({ photos }) => photos.some(({ latitude }) => latitude !== null))?.date ?? spots[0]?.date;
  const start = from ?? (first ? yearOf(first) : new Date().getFullYear());
  const its = spots.filter(({ date }) => yearOf(date) >= start);
  const seen = tally(its, known);
  const places = new Map(mine.map((place) => [place.id, place]));
  const nobody = new Set(account.leaveOut);
  return {
    state: "ready",
    problem: null,
    read: library.read,
    found: {
      photos: its.reduce((sum, { photos }) => sum + photos.filter(tells).length, 0),
      logSince: since,
      years,
      from: start,
      homes: homes.flatMap((home) => (home.to < start ? [] : [{ ...home, from: Math.max(home.from, start) }])),
      people: [...seen.people].flatMap(([immichId, { name, ...days }]) => {
        const person = faces.get(immichId) ?? null;
        if (!person && (nobody.has(immichId) || isYou(name, account.name))) return [];
        return [{ immichId, name: person?.name ?? name, person, ...days }];
      }),
      towns: [...seen.towns].flatMap(([key, days]) => {
        const town = towns.get(key)?.town;
        return town ? [{ key, name: townName(town), ...days }] : [];
      }),
      places: [...seen.places].flatMap(([id, days]) => {
        const place = places.get(id);
        return place ? [{ place: { id, kind: place.kind, name: place.name }, ...days }] : [];
      }),
    },
  };
}

/** What you picked, as records to import. Null when your photos have to be looked through again first. */
export async function photoRecords(db: Db, connect: Connect, ownerId: string, choices: PhotoChoices, decisions: Record<string, string>): Promise<ParsedImport | null> {
  const library = connect.libraries.open(ownerId);
  if (library?.state !== "ready") return null;
  const { spots, towns, known, faces, targets, mine } = await lookedThrough(db, ownerId, library.photos, decisions);
  const moments = momentsIn(spots.filter(({ date }) => yearOf(date) >= choices.from), choices, known);

  const names = new Map(library.photos.flatMap(({ people }) => people.map(({ id, name }) => [id, name])));
  const here = new Set(mine.map(({ id }) => id));
  const newThings = new Map<string, ImportThing>();
  /** Someone the log knows goes by their id in it. Anyone else is a new thing in the file. */
  const personIn = (immichId: string): string => {
    const id = faces.get(immichId)?.id;
    if (id) return id;
    const fileId = personId(immichId);
    newThings.set(fileId, { type: "thing", id: fileId, kind: "person", name: names.get(immichId) ?? "", ids: { [IMMICH_PERSON]: immichId } });
    return fileId;
  };
  const townIn = (key: string): string => {
    const fileId = townId(key);
    const before = targets.get(fileId);
    if (before && here.has(before)) return before;
    const seen = towns.get(key);
    if (seen) {
      const { name, region, country } = seen.town;
      const [latitude, longitude] = [seen.center.latitude, seen.center.longitude].map((degrees) => Number(degrees.toFixed(4)));
      newThings.set(fileId, { type: "thing", id: fileId, kind: "place", name, data: { category: "city", latitude, longitude, ...(region ? { region } : {}), ...(country ? { country } : {}) } });
    }
    return fileId;
  };

  const entries = moments.map(({ date, town, place, people, photos }): ImportEntry => {
    const where = place ?? (town === null ? null : townIn(town));
    // What it is known by from now on, so that one you deleted does not come back.
    const key = createHash("sha256").update(JSON.stringify([date, place ?? town, [...people].sort()])).digest("hex").slice(0, 32);
    return {
      type: "entry",
      id: `day:${date}:${key}`,
      date,
      links: [...(where === null ? [] : [{ thing: where, role: "at" as const }]), ...people.map((id) => ({ thing: personIn(id), role: "with" as const, detail: { medium: "in_person" as const } }))],
      photos,
    };
  });
  return checkImport([{ type: "header", format: 1, source: PHOTOS_SOURCE }, ...newThings.values(), ...entries].map((json, at) => ({ line: at + 1, json })));
}

const yearOf = (date: string) => Number(date.slice(0, 4));
/** Whether a photo says who or where. */
const tells = ({ latitude, people }: ImmichPhoto) => latitude !== null || people.length > 0;
const personId = (immichId: string) => `person:${immichId}`;
const townId = (key: string) => `town:${key}`;

/** The photos from before the log begins, held against what is in it. */
async function lookedThrough(db: Db, ownerId: string, photos: readonly ImmichPhoto[], decisions: Record<string, string>) {
  const since = await logSince(db, ownerId);
  const mine = await db
    .select({ id: things.id, kind: things.kind, name: things.name, data: things.data })
    .from(things)
    .where(and(eq(things.ownerId, ownerId), eq(things.kind, "place")))
    .orderBy(asc(things.name), asc(things.id));
  const faces = await knownFaces(db, ownerId);
  const { known, targets } = await knownDays(db, ownerId, faces, decisions);
  const past = photos.filter(({ takenLocal }) => since === null || takenLocal.slice(0, 10) < since);
  return { ...lookThrough(past, (spot) => placeRightAt(spot, mine)), known, targets, faces, mine, since };
}

/**
 * What the log says about each day, and what your photos brought in before. The
 * latter counts even when you deleted it since, or it would come back each time.
 */
async function knownDays(db: Db, ownerId: string, faces: ReadonlyMap<string, ThingSummary>, decisions: Record<string, string>): Promise<{ known: Known; targets: Map<string, string> }> {
  const days = new Map<string, Set<string>>();
  const put = (date: string, ...what: string[]) => {
    const day = days.get(date) ?? new Set();
    for (const one of what) day.add(one);
    days.set(date, day);
  };
  const called = (name: string) => `called ${name.trim().toLowerCase()}`;

  const said = await db.execute<{ day: string; thing: string; name: string; city: string | null }>(sql`
    select to_char(e.day, 'YYYY-MM-DD') as "day", t.id as "thing", t.name as "name", t.data ->> 'city' as "city"
    from entries e
    join entry_links l on l.entry_id = e.id
    join things t on t.id = l.thing_id
    where e.owner_id = ${ownerId} and e.status = 'confirmed' and e.date_precision = 'day'
      and (l.role = 'at' or (l.role = 'with' and coalesce(l.detail ->> 'medium', 'unknown') in ('in_person', 'unknown')))
  `);
  for (const { day, thing, name, city } of said.rows) put(day, thing, called(name), ...(city ? [called(city)] : []));

  const before = await db
    .select({ type: importRecords.type, sourceId: importRecords.sourceId, targetId: importRecords.targetId, record: importRecords.record })
    .from(importRecords)
    .where(and(eq(importRecords.ownerId, ownerId), eq(importRecords.source, PHOTOS_SOURCE)));
  /** What each person and town is in the log, by its id in the file. */
  const targets = new Map(before.filter(({ type }) => type === "thing").map(({ sourceId, targetId }) => [sourceId, targetId]));
  for (const { type, record } of before) {
    if (type !== "entry" || !record) continue;
    const { date, links = [] } = record as Pick<ImportEntry, "date" | "links">;
    put(date, ...links.flatMap(({ thing }) => [thing, targets.get(thing) ?? thing]));
  }

  const has = (date: string, ...any: (string | undefined)[]) => {
    const day = days.get(date);
    return day !== undefined && any.some((one) => one !== undefined && day.has(one));
  };
  const as = (fileId: string) => [fileId, targets.get(fileId), decisions[fileId]];
  return {
    targets,
    known: {
      person: (date, immichId) => has(date, faces.get(immichId)?.id, ...as(personId(immichId))),
      town: (date, key) => has(date, ...as(townId(key)), called(key.split(", ")[0] ?? key)),
      place: (date, id) => has(date, id),
    },
  };
}
