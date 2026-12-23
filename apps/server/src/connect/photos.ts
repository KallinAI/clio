import { addDays, type DayPhotosDTO, formatEntryDate, type MorePhotosDTO, type StopDTO, type StopPersonDTO, type ThingSummary } from "@clio/schema";
import { and, asc, eq, inArray } from "drizzle-orm";
import { words } from "../assist/match.ts";
import type { Db } from "../db/client.ts";
import { entries, entryPhotos, things } from "../db/schema.ts";
import type { NamedThing } from "../things.ts";
import { type Connect, knownFaces, openImmich } from "./connections.ts";
import { type ImmichImage, type ImmichPhoto, ImmichProblem } from "./immich.ts";
import { distance, groupStops, mostCommon, type Point, type Stop } from "./stops.ts";

/** Every function here is scoped to one owner. Nothing reads across accounts. */

/** A saved place this close to a stop is probably where it was. Nearer than "the same spot": next door is another place. */
const AT_PLACE_M = 150;
const MAX_PLACES = 4;

export const RECONNECT = "The Immich key can no longer be read. Connect Immich again.";

/**
 * A day's photos, fresh from Immich and grouped into stops. Nothing is kept:
 * what Immich knows can change (a face named later, a photo that was still on
 * its way), so it is read each time the day is looked at.
 */
export async function dayPhotos(db: Db, connect: Connect, ownerId: string, date: string): Promise<DayPhotosDTO> {
  const account = await openImmich(db, connect, ownerId);
  if (!account) return { state: "off", problem: null, stops: [] };
  if (!account.key) return { state: "problem", problem: RECONNECT, stops: [] };
  let photos: ImmichPhoto[];
  try {
    photos = await account.immich.photosOn(account.key, account.userId, date);
  } catch (error) {
    if (error instanceof ImmichProblem) return { state: "problem", problem: error.message, stops: [] };
    throw error;
  }
  const stops = groupStops(photos);
  if (stops.length === 0) return { state: "ready", problem: null, stops: [] };

  const mine = await db
    .select({ id: things.id, kind: things.kind, name: things.name, aliases: things.aliases, placeId: things.placeId, data: things.data })
    .from(things)
    .where(and(eq(things.ownerId, ownerId), inArray(things.kind, ["person", "place"])))
    .orderBy(asc(things.name), asc(things.id));
  const faces = await knownFaces(db, ownerId, [...new Set(photos.flatMap((photo) => photo.people.map((person) => person.id)))]);
  const used = await db
    .select({ photo: entryPhotos.immichId, id: entries.id, title: entries.title, day: entries.day, precision: entries.datePrecision })
    .from(entryPhotos)
    .innerJoin(entries, eq(entries.id, entryPhotos.entryId))
    .where(and(eq(entries.ownerId, ownerId), inArray(entryPhotos.immichId, photos.map((photo) => photo.id))))
    .orderBy(asc(entries.createdAt), asc(entries.id));

  const persons = mine.filter((thing) => thing.kind === "person");
  const nobody = new Set(account.leaveOut);
  return {
    state: "ready",
    problem: null,
    stops: stops.map((stop): StopDTO => {
      const ids = new Set(stop.photos.map((photo) => photo.id));
      const usedIn = new Map(used.filter((row) => ids.has(row.photo)).map((row) => [row.id, row]));
      return {
        id: stop.photos[0]?.id ?? "",
        from: stop.photos[0]?.takenLocal ?? "",
        to: stop.photos.at(-1)?.takenLocal ?? "",
        latitude: stop.center?.latitude ?? null,
        longitude: stop.center?.longitude ?? null,
        area: mostCommon(stop.photos.map((photo) => photo.area)),
        places: stop.center ? placesAt(stop.center, mine) : [],
        people: peopleIn(stop).flatMap(({ id, name }): StopPersonDTO[] => {
          const person = faces.get(id) ?? null;
          if (!person && (nobody.has(id) || isYou(name, account.name))) return [];
          return [{ immichId: id, name, person, candidates: person ? [] : goingBy(name, persons) }];
        }),
        photos: stop.photos.map(({ id, kind, takenAt, latitude, longitude }) => ({ id, kind, takenAt, latitude, longitude })),
        usedIn: [...usedIn.values()].map((row) => ({ id: row.id, title: row.title, date: formatEntryDate(row.day, row.precision) })),
      };
    }),
  };
}

/** So many stretches of days are asked for at once. */
const AT_ONCE = 4;

/** Everything you took a photo of on some days, to put more of it on a page. */
export async function photosOfDays(db: Db, connect: Connect, ownerId: string, days: readonly string[]): Promise<MorePhotosDTO> {
  const account = await openImmich(db, connect, ownerId);
  if (!account) return { state: "off", problem: null, photos: [] };
  const { immich, key, userId } = account;
  if (!key) return { state: "problem", problem: RECONNECT, photos: [] };

  // Days in a row are one request.
  const stretches: { from: string; to: string }[] = [];
  for (const day of [...new Set(days)].sort()) {
    const last = stretches.at(-1);
    if (last && day === addDays(last.to, 1)) last.to = day;
    else stretches.push({ from: day, to: day });
  }
  const photos: ImmichPhoto[] = [];
  const askNext = async (): Promise<void> => {
    for (let next = stretches.shift(); next; next = stretches.shift()) photos.push(...(await immich.photosOn(key, userId, next.from, next.to)));
  };
  try {
    await Promise.all(Array.from({ length: AT_ONCE }, askNext));
  } catch (error) {
    if (error instanceof ImmichProblem) return { state: "problem", problem: error.message, photos: [] };
    throw error;
  }
  return {
    state: "ready",
    problem: null,
    photos: photos
      .filter(({ kind }) => kind === "photo")
      .sort((one, other) => Date.parse(one.takenAt) - Date.parse(other.takenAt))
      .map(({ id, takenAt, takenLocal }) => ({ id, date: takenLocal.slice(0, 10), at: takenAt })),
  };
}

/** One photo as a picture, with your key. Null when it is not there. */
export async function photoImage(
  db: Db,
  connect: Connect,
  ownerId: string,
  photoId: string,
  size: "small" | "large",
): Promise<ImmichImage | null> {
  const account = await openImmich(db, connect, ownerId);
  if (!account?.key) return null;
  return account.immich.image(account.key, photoId, size);
}

const summary = ({ id, kind, name }: ThingSummary): ThingSummary => ({ id, kind, name });

/** Saved places right at a spot, nearest first. A whole town has a point on the map too, but nobody is "at" it. */
export function placesAt(spot: Point, mine: readonly (ThingSummary & { data: Record<string, unknown> })[]): ThingSummary[] {
  return mine
    .flatMap((thing) => {
      if (thing.kind !== "place" || thing.data.category === "city") return [];
      const { latitude, longitude } = thing.data;
      if (typeof latitude !== "number" || typeof longitude !== "number") return [];
      const away = distance(spot, { latitude, longitude });
      return away <= AT_PLACE_M ? [{ thing, away }] : [];
    })
    .sort((a, b) => a.away - b.away)
    .slice(0, MAX_PLACES)
    .map(({ thing }) => summary(thing));
}

/** The one saved place you were most likely at. Home and work say nothing about a day, and are nobody else's place either. */
export function placeRightAt(spot: Point, mine: readonly (ThingSummary & { data: Record<string, unknown> })[]): string | null {
  const nearest = placesAt(spot, mine)[0]?.id;
  return nearest && mine.find(({ id }) => id === nearest)?.data.routine !== true ? nearest : null;
}

/** Everyone recognized at a stop, whoever is in most of its photos first. */
function peopleIn(stop: Stop): { id: string; name: string }[] {
  const seen = new Map<string, { id: string; name: string; times: number }>();
  for (const person of stop.photos.flatMap((photo) => photo.people)) {
    const before = seen.get(person.id);
    if (before) before.times += 1;
    else seen.set(person.id, { ...person, times: 1 });
  }
  return [...seen.values()].sort((a, b) => b.times - a.times || a.name.localeCompare(b.name));
}

/** People in the log who might be meant by a name in Immich: the same name, or one that holds the other. */
export function goingBy(name: string, persons: readonly NamedThing[]): ThingSummary[] {
  const wanted = words(name);
  if (wanted.length === 0) return [];
  const holds = (outer: string[], inner: string[]) => inner.length > 0 && inner.every((word) => outer.includes(word));
  return persons
    .filter((person) =>
      [person.name, ...person.aliases].some((other) => {
        const theirs = words(other);
        return holds(theirs, wanted) || holds(wanted, theirs);
      }),
    )
    .slice(0, 6)
    .map(summary);
}

/** You are in every entry already. Immich has you down under your own account's name, or part of it. */
export function isYou(name: string, accountName: string | null): boolean {
  const own = words(accountName ?? "");
  const theirs = words(name);
  return theirs.length > 0 && theirs.every((word) => own.includes(word));
}
