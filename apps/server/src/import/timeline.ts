import { createHash } from "node:crypto";
import { checkImport, type FoundInTimeline, type ImportEntry, type ImportThing, type ParsedImport, type SeenSpot, type Timeline, type TimelineChoices, TIMELINE_SOURCE } from "@forget-me-not/schema";
import { and, asc, eq } from "drizzle-orm";
import { townName } from "../connect/cities.ts";
import { type Known, momentsIn, tally } from "../connect/history.ts";
import { distance, type Point } from "../connect/stops.ts";
import { openTowns } from "../connect/towns.ts";
import type { Db } from "../db/client.ts";
import { thingIds, things } from "../db/schema.ts";
import { townAmong } from "../things.ts";
import { called, daysKnown } from "./known.ts";
import { type Around, lookAround } from "./visits.ts";

/**
 * Where you were over the years, from Google's Timeline. The app reads the file
 * and sends the places you stayed at with each request, and nothing of it is
 * kept here: what there is to pick from and what comes in is worked out from
 * that each time, with the log as it is then.
 *
 * Every day counts, also from when the log had begun. What a day says already
 * does not come in again.
 */

/** Google's id for a place, in `thing_ids`. A place that has one is known again in every export. */
export const GOOGLE_PLACE = "google_place";

/** A spot with no name to go by is a place in the log when it is this close, and nothing else comes near that. */
const RIGHT_THERE_M = 60;
/** With the same name it may be further: the log can have the other end of the park. */
const SAME_NAME_M = 300;
/** A phone is off by the house next door. Two that are less than this apart in how far away they are could be either. */
const NEXT_DOOR_M = 20;
/** Unless one is as good as on the spot, because that point is from the same map. */
const ON_THE_SPOT_M = 3;
/** A spot without a name is only worth asking about when you came back to it. */
const CAME_BACK_DAYS = 3;

const spotId = (id: string) => `spot:${id}`;
const townId = (key: string) => `town:${key}`;
const yearOf = (date: string) => Number(date.slice(0, 4));
const norm = (text: string) => text.trim().toLowerCase();

interface MyPlace {
  id: string;
  kind: "place";
  name: string;
  aliases: string[];
  placeId: string | null;
  data: Record<string, unknown>;
}

/** What there is in it that the log does not know about yet. `from` is the year to start with: without one, the first there is. */
export async function timelineFound(db: Db, ownerId: string, timeline: Timeline, from: number | null): Promise<FoundInTimeline> {
  const { around, known, mine, maybe } = await lookedAround(db, ownerId, timeline, {});
  // Those you went anywhere in.
  const years = [...new Set(around.spots.flatMap(({ date, town, place }) => (town === null && place === null ? [] : [yearOf(date)])))].sort((a, b) => a - b);
  const start = from ?? years[0] ?? new Date().getFullYear();
  const seen = tally(
    around.spots.filter(({ date }) => yearOf(date) >= start),
    known,
  );
  const places = new Map(mine.map((place) => [place.id, place]));
  const numbers = new Map(timeline.spots.map(({ id }, at) => [spotId(id), at]));
  const spots = [...seen.places].flatMap(([key, days]): SeenSpot[] => {
    const at = numbers.get(key);
    const spot = timeline.spots[at ?? -1];
    if (at === undefined || !spot) return [];
    const { id, name, address, latitude, longitude } = spot;
    const town = around.townOf[at]?.town;
    return [{ id, name, address, town: town ? townName(town) : null, latitude, longitude, placeId: googleId(id), maybe: maybe.get(at) ?? [], usually: around.usually.get(at) ?? { weekday: null, from: "12:00", minutes: 0 }, ...days }];
  });
  return {
    visits: timeline.visits.filter(([, at]) => new Date(at * 1000).getUTCFullYear() >= start).length,
    years,
    from: start,
    homes: around.homes.flatMap((home) => (home.to < start ? [] : [{ ...home, from: Math.max(home.from, start) }])),
    towns: [...seen.towns].flatMap(([key, days]) => {
      const town = around.towns.get(key)?.town;
      return town ? [{ key, name: townName(town), ...days }] : [];
    }),
    places: [...seen.places].flatMap(([id, days]) => {
      const place = places.get(id);
      return place ? [{ place: { id, kind: place.kind, name: place.name }, ...days }] : [];
    }),
    named: spots.filter(({ name }) => name !== null),
    // One that may be a place of yours is asked about however often you were there.
    unnamed: spots.filter(({ name, days, maybe: its }) => name === null && (days >= CAME_BACK_DAYS || its.length > 0)),
  };
}

/** What you picked, as records to import. */
export async function timelineRecords(db: Db, ownerId: string, timeline: Timeline, choices: TimelineChoices, decisions: Record<string, string>): Promise<ParsedImport> {
  const { around, known, mine, targets } = await lookedAround(db, ownerId, timeline, decisions);
  const here = new Set(mine.map(({ id }) => id));
  const newThings = new Map<string, ImportThing>();
  const names = new Map(choices.spots.map(({ id, name }) => [id, name]));
  /** The spots of each place you named, by the first of them. What you call the same and is close together is one place. */
  const together = new Map<string, number[]>();
  timeline.spots.forEach((spot, at) => {
    const name = names.get(spot.id);
    if (!name) return;
    const other = [...together].find(([, [first = -1]]) => {
      const there = timeline.spots[first];
      return there && norm(names.get(there.id) ?? "") === norm(name) && distance(spot, there) <= SAME_NAME_M;
    });
    if (other) other[1].push(at);
    else together.set(spotId(spot.id), [at]);
  });
  const partOf = new Map([...together].flatMap(([key, its]) => its.map((at) => [spotId(timeline.spots[at]?.id ?? ""), key])));

  const placeIn = (key: string): string => {
    const its = (together.get(key) ?? []).flatMap((at) => timeline.spots[at] ?? []);
    const [spot] = its;
    // One of yours goes by its id in the log.
    if (!spot) return key;
    const town = around.townOf[together.get(key)?.[0] ?? -1]?.town;
    const ids = its.flatMap(({ id }) => googleId(id) ?? []);
    const address = its.find((one) => one.address)?.address;
    newThings.set(key, {
      type: "thing",
      id: key,
      kind: "place",
      name: names.get(spot.id) ?? "",
      data: { ...pointOn(spot), ...(address ? { address } : {}), ...(town ? { city: town.name } : {}), ...(town?.region ? { region: town.region } : {}), ...(town?.country ? { country: town.country } : {}) },
      ...(ids.length > 0 ? { ids: { [GOOGLE_PLACE]: ids } } : {}),
    });
    return key;
  };
  const townIn = (key: string): string => {
    const before = targets.get(townId(key));
    if (before && here.has(before)) return before;
    const seen = around.towns.get(key);
    const its = seen && townAmong(mine, seen.town);
    if (its) return its.id;
    if (seen) {
      const { name, region, country } = seen.town;
      newThings.set(townId(key), { type: "thing", id: townId(key), kind: "place", name, data: { category: "city", ...pointOn(seen.center), ...(region ? { region } : {}), ...(country ? { country } : {}) } });
    }
    return townId(key);
  };

  const spots = around.spots.filter(({ date }) => yearOf(date) >= choices.from).map((spot) => ({ ...spot, place: spot.place && (partOf.get(spot.place) ?? spot.place) }));
  const moments = momentsIn(spots, { people: [], towns: choices.towns, places: [...choices.places, ...together.keys()] }, known);
  const entries = moments.map(({ date, town, place }): ImportEntry => {
    // What it is known by from now on, so that one you deleted does not come back.
    const key = createHash("sha256").update(JSON.stringify([date, place ?? town])).digest("hex").slice(0, 32);
    return { type: "entry", id: `day:${date}:${key}`, date, links: [{ thing: place === null ? townIn(town ?? "") : placeIn(place), role: "at" }] };
  });
  return checkImport([{ type: "header", format: 1, source: TIMELINE_SOURCE }, ...newThings.values(), ...entries].map((json, at) => ({ line: at + 1, json })));
}

const googleId = (id: string) => (id.startsWith("at:") ? null : id);
const pointOn = ({ latitude, longitude }: Point) => ({ latitude: Number(latitude.toFixed(5)), longitude: Number(longitude.toFixed(5)) });

/** The visits held against what is in the log. */
async function lookedAround(db: Db, ownerId: string, timeline: Timeline, decisions: Record<string, string>): Promise<{ around: Around; known: Known; mine: MyPlace[]; maybe: ReadonlyMap<number, string[]>; targets: ReadonlyMap<string, string> }> {
  const rows = await db
    .select({ id: things.id, name: things.name, aliases: things.aliases, placeId: things.placeId, data: things.data })
    .from(things)
    .where(and(eq(things.ownerId, ownerId), eq(things.kind, "place")))
    .orderBy(asc(things.name), asc(things.id));
  const mine = rows.map((row): MyPlace => ({ ...row, kind: "place" }));
  const { targets, has, as } = await daysKnown(db, ownerId, TIMELINE_SOURCE, decisions);
  const ids = await db
    .select({ thingId: thingIds.thingId, googleId: thingIds.externalId })
    .from(thingIds)
    .innerJoin(things, eq(things.id, thingIds.thingId))
    .where(and(eq(things.ownerId, ownerId), eq(thingIds.source, GOOGLE_PLACE)));
  const byGoogle = new Map(ids.map(({ googleId, thingId }) => [googleId, thingId]));
  const { inLog, maybe } = placesOf(timeline, mine, (id) => byGoogle.get(id) ?? targets.get(spotId(id)), new Set(byGoogle.values()));
  const routine = new Set(mine.flatMap(({ id, data }) => (data.routine === true ? [id] : [])));
  const around = lookAround(timeline, await openTowns(), (at) => {
    const id = inLog.get(at);
    return id && routine.has(id) ? null : (id ?? spotId(timeline.spots[at]?.id ?? ""));
  });
  const known: Known = {
    person: () => false,
    town: (date, key) => has(date, ...as(townId(key)), called(key.split(", ")[0] ?? key)),
    place: (date, id) => has(date, ...as(id)),
  };
  return { around, known, mine, maybe, targets };
}

/** A spot and a place of yours that it may be. */
interface Pair {
  at: number;
  place: MyPlace;
  away: number;
}

/**
 * Which of your places each spot is, by its number in the list: known from an
 * earlier import, or right there. The ones that are closest to each other find
 * each other first, and what they are called has no say in it. Where that could
 * be either of two, it is neither, and `maybe` has what it could be.
 */
function placesOf({ spots }: Timeline, mine: readonly MyPlace[], before: (id: string) => string | undefined, onMap: ReadonlySet<string>): { inLog: Map<number, string>; maybe: Map<number, string[]> } {
  const here = new Set(mine.map(({ id }) => id));
  const inLog = new Map<number, string>();
  spots.forEach(({ id }, at) => {
    const its = before(id);
    if (its && here.has(its)) inLog.set(at, its);
  });
  const settled = new Set(inLog.values());
  const isOpen = ({ at, place }: Pair) => !inLog.has(at) && !settled.has(place.id);

  const [named, unnamed] = [true, false].map((byName) =>
    mine.flatMap((place) => {
      const { latitude, longitude, category } = place.data;
      // A whole town has a point on the map too, but nobody is "at" it. And one that Google's map has is known by its number there, or by its name.
      if (category === "city" || typeof latitude !== "number" || typeof longitude !== "number" || (!byName && onMap.has(place.id))) return [];
      const names = [place.name, ...place.aliases].map(norm);
      return spots.flatMap((spot, at): Pair[] => {
        // Less than this apart in latitude alone, or it is not worth working out.
        if (byName !== (spot.name !== null) || Math.abs(spot.latitude - latitude) > 0.01) return [];
        const away = distance(spot, { latitude, longitude });
        const isIt = byName ? away <= SAME_NAME_M && names.includes(norm(spot.name ?? "")) : away <= RIGHT_THERE_M;
        return isIt ? [{ at, place, away }] : [];
      });
    }),
  ) as [Pair[], Pair[]];

  /** Finds those that nothing else comes near, until there are no more. One that is found makes room for others. */
  function settle(pairs: readonly Pair[], byName: boolean) {
    for (let [left, count] = [pairs.filter(isOpen), -1]; left.length !== count; ) {
      count = left.length;
      const [ofSpot, ofPlace] = [Map.groupBy(left, ({ at }) => at), Map.groupBy(left, ({ place }) => place.id)];
      const sure = left.filter((one) => {
        const apart = one.away <= ON_THE_SPOT_M ? ON_THE_SPOT_M : NEXT_DOOR_M;
        return (
          (ofSpot.get(one.at) ?? []).every((other) => other === one || other.away - one.away >= apart) &&
          // Two spots with the name of a place are both called right. It is the closer one.
          (ofPlace.get(one.place.id) ?? []).every((other) => other === one || other.away - one.away >= (byName ? 0 : apart))
        );
      });
      for (const { at, place } of sure) {
        inLog.set(at, place.id);
        settled.add(place.id);
      }
      left = left.filter(isOpen);
    }
  }
  settle(named, true);
  settle(unnamed, false);
  // Home and work are never said, so nobody is asked whether it was there.
  const either = Map.groupBy(unnamed.filter((one) => isOpen(one) && one.place.data.routine !== true).sort((a, b) => a.away - b.away), ({ at }) => at);
  return { inLog, maybe: new Map([...either].map(([at, its]) => [at, [...new Set(its.map(({ place }) => place.name))]])) };
}
