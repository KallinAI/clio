import { MOST_PICKED, PHOTOS_SOURCE, TIMELINE_SOURCE, type tripAnswer, type TripDTO, type TripsAnsweredDTO, type TripsAsked } from "@forget-me-not/schema";
import { and, eq, gte, lte, sql } from "drizzle-orm";
import type { z } from "zod";
import { spread } from "../connect/history.ts";
import { openTowns, type Somewhere, townsCalled } from "../connect/towns.ts";
import type { Db, DbOrTx } from "../db/client.ts";
import { days, entries, entryLinks, entryPhotos, things } from "../db/schema.ts";
import { isOneOf, photoRefOf } from "../queries.ts";
import { tagEntries } from "../tags.ts";
import { type Told, tripsIn, type Where } from "./find.ts";
import { baseIn, isSpokenOfAsTown, saysHome, waysIn } from "./words.ts";

/**
 * Trips in your log that you have not said anything about: what each entry says
 * about where you were, held against where you live (find.ts). Nothing is
 * written until you answer, and then the tag is all there is of a trip.
 *
 * Every function here is scoped to one owner. Nothing reads or writes across accounts.
 */

/** Where you live comes from the half year on either side, so for the last trips a bit more than a year is enough. */
const LOOK_BACK_DAYS = 400;
const MOST_PHOTOS = 4;
/** Few words are enough to know an entry by. */
const MOST_WORDS = 120;
/** And this many to know whether it says that you came home. */
const MOST_READ = 4000;

interface Place {
  id: string;
  name: string;
  category?: string;
  latitude?: number;
  longitude?: number;
  city?: string;
  region?: string;
  country?: string;
}

/** What each entry with a date says about where you were, from the first to the last. */
export async function toldIn(db: DbOrTx, ownerId: string, since?: string): Promise<{ told: Told[]; settled: Set<string> }> {
  const { rows } = await db.execute<{ id: string; date: string; isFromTrips: boolean; tags: string[]; places: string[]; words: string | null; spots: [latitude: number, longitude: number, count: number][] }>(sql`
    select e.id, to_char(e.day, 'YYYY-MM-DD') as date,
      e.source in (${PHOTOS_SOURCE}, ${TIMELINE_SOURCE}) or exists (
        select 1 from entry_sources s join photo_groups g on g.note_id = s.note_id where s.entry_id = e.id and g.town is not null) as "isFromTrips",
      coalesce((select json_agg(t.name) from taggings g join tags t on t.id = g.tag_id where g.target_type = 'entry' and g.target_id = e.id), '[]') as tags,
      coalesce((select json_agg(l.thing_id) from entry_links l where l.entry_id = e.id and l.role = 'at'), '[]') as places,
      -- Only the words that may say something about being on the way.
      case when concat_ws(' ', e.title, e.body) ~* '\\m(home|back)\\M' or exists (
        select 1 from entry_links l join things t on t.id = l.thing_id where l.entry_id = e.id and l.role = 'at' and not t.data ? 'latitude'
      ) then left(concat_ws(e'\\n', e.title, e.body), ${MOST_READ}) end as words,
      -- A hundredth of a degree is about a kilometre. With less than that a town is taken for the one next to it.
      coalesce((
        select json_agg(json_build_array(square.lat, square.lng, square.count)) from (
          select round(spot.lat::numeric, 2) as lat, round(spot.lng::numeric, 2) as lng, count(*) as count from (
            select p.lat, p.lng from entry_photos p where p.entry_id = e.id
            union all
            select n.lat, n.lng from entry_sources s join notes n on n.id = s.note_id where s.entry_id = e.id
            union all
            select m.lat, m.lng from entry_sources s join media m on m.note_id = s.note_id where s.entry_id = e.id
          ) as spot where spot.lat is not null group by 1, 2
        ) as square), '[]') as spots
    from entries e
    where e.owner_id = ${ownerId} and e.status = 'confirmed' and e.date_precision = 'day' and (${since ?? null}::date is null or e.day >= ${since ?? null}::date)
    order by e.day, e.created_at, e.id`);

  const mine = await db.select({ id: things.id, name: things.name, data: things.data }).from(things).where(and(eq(things.ownerId, ownerId), eq(things.kind, "place")));
  const visited = new Set(rows.flatMap(({ places }) => places));
  const places = new Map(mine.filter(({ id }) => visited.has(id)).map(({ id, name, data }) => [id, { ...data, id, name } as Place] as const));
  const named = await namedTowns(db, ownerId, [...places.values()]);

  const towns = await openTowns();
  const known = new Map<string, Somewhere["town"]>();
  const spotAt = (latitude: number, longitude: number): Where[] => {
    const key = `${latitude.toFixed(2)} ${longitude.toFixed(2)}`;
    const town = known.has(key) ? known.get(key) : towns({ latitude, longitude }).town;
    known.set(key, town ?? null);
    return town ? [{ ...town, center: { latitude, longitude } }] : [];
  };
  /** The towns of some spots, the one with the most of them first: a trip is called after that. */
  const townsAt = (spots: readonly [number, number, number][]): Where[] => {
    const its = new Map<string, { town: Where; count: number }>();
    for (const [latitude, longitude, count] of spots) {
      for (const town of spotAt(latitude, longitude)) {
        const key = `${town.name}|${town.region}|${town.country}`;
        its.set(key, { town: its.get(key)?.town ?? town, count: (its.get(key)?.count ?? 0) + count });
      }
    }
    return [...its.values()].sort((one, other) => other.count - one.count).map(({ town }) => town);
  };
  const onMap = ({ name, category, latitude, longitude, region, country }: Place): Where[] =>
    latitude === undefined || longitude === undefined ? [] : category === "city" ? [{ name, region: region ?? null, country: country ?? null, center: { latitude, longitude } }] : spotAt(latitude, longitude);

  const told = rows.map(({ id, date, isFromTrips, tags: its, places: at, words, spots }): Told => {
    const there = at.flatMap((place) => places.get(place) ?? []);
    const onTheWay = { isHomeward: words !== null && saysHome(words, its), ways: waysIn(words ?? "") };
    const away = isFromTrips ? there.filter(({ category }) => category === "city").flatMap(onMap) : [];
    if (away.length > 0) return { id, date, away, at: [], named: [], base: [], ...onTheWay, tags: its };
    const byName = there.filter((place) => onMap(place).length === 0 && named.has(place.id));
    const meanings = (some: readonly Place[]) => some.map((place) => named.get(place.id) ?? []).filter((all) => all.length > 0);
    return {
      id,
      date,
      away: [],
      at: [...there.flatMap(onMap), ...townsAt(spots)],
      named: meanings(byName),
      base: meanings(byName.filter(({ name }) => baseIn(words ?? "", name))),
      ...onTheWay,
      tags: its,
    };
  });
  const settled = await db.select({ day: days.day }).from(days).where(and(eq(days.ownerId, ownerId), eq(days.tripSettled, true)));
  return { told, settled: new Set(settled.map(({ day }) => day)) };
}

/** What the places that are nowhere on the map can be: towns, or in one. Only what you called a town, or speak of like one. */
async function namedTowns(db: DbOrTx, ownerId: string, places: readonly Place[]): Promise<Map<string, Where[]>> {
  const open = places.filter(({ category, latitude, city }) => latitude === undefined && (city !== undefined || category === undefined || category === "city"));
  const unsure = open.filter(({ category, city }) => category === undefined && city === undefined);
  const said = await db
    .select({ place: entryLinks.thingId, words: sql<string>`string_agg(coalesce(${entries.title}, '') || '. ' || coalesce(${entries.body}, ''), e'\n')` })
    .from(entryLinks)
    .innerJoin(entries, eq(entries.id, entryLinks.entryId))
    .where(and(eq(entries.ownerId, ownerId), eq(entryLinks.role, "at"), isOneOf(entryLinks.thingId, unsure.map(({ id }) => id))))
    .groupBy(entryLinks.thingId);
  const words = new Map(said.map((one) => [one.place, one.words]));
  /** "Duluth, Minnesota" is Duluth. */
  const nameOf = ({ name, category, city }: Place) => ((category === "city" ? undefined : city) ?? name).split(",")[0]?.trim() ?? "";
  const towns = open.filter((place) => !unsure.includes(place) || isSpokenOfAsTown(words.get(place.id) ?? "", nameOf(place)) || isSpokenOfAsTown(words.get(place.id) ?? "", place.name));
  const meanings = await townsCalled(towns.map(nameOf));
  const fits = (said: string | undefined, is: string | null) => said === undefined || is === null || said.trim().toLowerCase() === is.toLowerCase();
  return new Map(
    towns.map((place) => {
      const all = meanings.get(nameOf(place)) ?? [];
      const its = all.filter(({ region, country }) => fits(place.region, region) && fits(place.country, country));
      return [place.id, (its.length > 0 ? its : all).map((town) => ({ ...town, name: nameOf(place) }))];
    }),
  );
}

const daysBefore = (date: string, count: number) => new Date(Date.parse(date) - count * 86_400_000).toISOString().slice(0, 10);

/** The trips to ask about, the last one first. With `since` only those that ended on that day or after it. */
export async function findTrips(db: Db, ownerId: string, { today, since }: TripsAsked): Promise<TripDTO[]> {
  const { told, settled } = await toldIn(db, ownerId, since === undefined ? undefined : daysBefore(since, LOOK_BACK_DAYS));
  const trips = tripsIn(told, settled, today).filter(({ to }) => since === undefined || to >= since);
  const ids = trips.flatMap(({ entries: its }) => its);
  if (ids.length === 0) return [];

  const said = await db.execute<{ id: string; date: string; says: string }>(sql`
    select e.id, to_char(e.day, 'YYYY-MM-DD') as date, left(coalesce(e.title, nullif(e.body, ''), (
      select string_agg(t.name, ' · ' order by l.role = 'at', t.name) from entry_links l join things t on t.id = l.thing_id where l.entry_id = e.id and l.role <> 'mentioned'), ''), ${MOST_WORDS}) as says
    from entries e where e.owner_id = ${ownerId} and e.id = any(${sql.param(ids)}::uuid[])`);
  const byId = new Map(said.rows.map((one) => [one.id, one]));
  const photos = Map.groupBy(
    await db
      .select()
      .from(entryPhotos)
      .where(and(isOneOf(entryPhotos.entryId, ids), eq(entryPhotos.kind, "photo")))
      .orderBy(entryPhotos.takenAt, entryPhotos.immichId),
    ({ entryId }) => entryId,
  );
  return trips.map(({ entries: its, ...trip }) => {
    // The same photo can be on two of them.
    const all = new Map(its.flatMap((id) => photos.get(id)?.map((photo) => [photo.immichId, photo] as const) ?? []));
    return { ...trip, entries: its.slice(0, MOST_PICKED).flatMap((id) => byId.get(id) ?? []), photos: spread([...all.values()], MOST_PHOTOS).map(photoRefOf) };
  });
}

/** Keeps what you said about some of them, or takes it back. Null for one whose entries are all gone. */
export const answerTrips = (db: Db, ownerId: string, answers: readonly z.output<typeof tripAnswer>[]): Promise<TripsAnsweredDTO> =>
  db.transaction(async (tx) => {
    const done: TripsAnsweredDTO["answers"] = [];
    for (const { from, to, tag, entries: ids, on } of answers) {
      const put = tag === undefined || ids === undefined ? { name: null, changed: [] } : await tagEntries(tx, ownerId, tag, { entries: ids, on }, { isTrip: true });
      if (put) await settle(tx, ownerId, { from, to }, on);
      done.push(put && { tag: put.name, changed: put.changed });
    }
    return { answers: done };
  });

async function settle(tx: DbOrTx, ownerId: string, { from, to }: { from: string; to: string }, on: boolean): Promise<void> {
  if (!on) {
    await tx.update(days).set({ tripSettled: false }).where(and(eq(days.ownerId, ownerId), gte(days.day, from), lte(days.day, to), eq(days.tripSettled, true)));
    return;
  }
  const all = Array.from({ length: (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1 }, (_, at) => daysBefore(from, -at));
  await tx
    .insert(days)
    .values(all.map((day) => ({ ownerId, day, tripSettled: true })))
    .onConflictDoUpdate({ target: [days.ownerId, days.day], set: { tripSettled: true, updatedAt: sql`now()` }, setWhere: eq(days.tripSettled, false) });
}
