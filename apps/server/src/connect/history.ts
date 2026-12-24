import type { FoundInPhotos, PhotoChoices, PhotoRef, SeenOnDays } from "@forget-me-not/schema";
import { townName } from "./cities.ts";
import type { ImmichPhoto, Town } from "./immich.ts";
import { distance, groupStops, middle, mostCommon, type Point, pointOf } from "./stops.ts";

/**
 * What years of photos say about where you were and with whom, by rules alone:
 * no database and no network. A town counts only when it was away from where you
 * lived at the time, because being at home is no news.
 */

/** Towns this close together on one day are one: a suburb, or the airport. */
export const ONE_TOWN_M = 30_000;
/** Within this distance of where you lived you were not away. */
export const AT_HOME_M = 50_000;
/** You lived where most of a year's days with photos are, when there are at least this many of them there. */
const LIVED_DAYS = 10;
/** With fewer photos than this in a town you only passed through it, when there are more from another one that day. */
const STAYED = 3;
/** On more days than this someone is part of your days, and each of them would be an entry of little worth. */
export const OFTEN_DAYS = 100;
/** Enough photos to know a day by. The rest is in Immich. */
export const MOST_PHOTOS = 24;

/** Photos taken at one place around one time, on one of your days. */
export interface Spot {
  date: string;
  photos: ImmichPhoto[];
  /** The town, by its key, when you were away from home. */
  town: string | null;
  /** A place in your log that is right there. */
  place: string | null;
}

/** A town with the middle of where you were in it. */
export interface TownSeen {
  town: Town;
  center: Point;
}

export interface SeenTowns {
  /** Every town there was, by its key. */
  towns: Map<string, TownSeen>;
  homes: FoundInPhotos["homes"];
}

/** Tells two towns of the same name apart, and stays the same for good. */
export const townKey = ({ name, region, country }: Town) => [name, region, country].filter((part) => part !== null).join(", ");

interface Day {
  date: string;
  stops: { photos: ImmichPhoto[]; center: Point | null; town: string | null }[];
}

/** `placeAt` says which place in the log is at a point. */
export function lookThrough(photos: readonly ImmichPhoto[], placeAt: (spot: Point) => string | null): SeenTowns & { spots: Spot[] } {
  const days = [...Map.groupBy(photos, ({ takenLocal }) => takenLocal.slice(0, 10))]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([date, its]): Day => ({ date, stops: stopsWithTowns(its) }));
  const towns = new Map(
    [...Map.groupBy(photos.filter(({ town }) => town !== null), ({ town }) => townKey(town as Town))].flatMap(([key, its]) => {
      const center = middle(its.flatMap((photo) => pointOf(photo) ?? []));
      return center && its[0]?.town ? [[key, { town: its[0].town, center }] as const] : [];
    }),
  );
  const { homes, isAway } = livedIn(
    days.map(({ date, stops }) => ({ date, towns: new Set(stops.flatMap(({ town }) => town ?? [])) })),
    towns,
  );

  const spots = days.flatMap(({ date, stops }) => {
    const counts = new Map<string, number>();
    for (const { town, photos: its } of stops) if (town !== null && isAway(date, town)) counts.set(town, (counts.get(town) ?? 0) + its.length);
    const most = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
    const stayed = (key: string) => key === most || (counts.get(key) ?? 0) >= STAYED;
    return stops.map(({ town, center, photos: its }) => ({ date, photos: its, town: town !== null && stayed(town) ? town : null, place: center && placeAt(center) }));
  });
  return { spots, towns, homes };
}

/** The towns there were on one of your days. */
export interface TownsOn {
  date: string;
  towns: ReadonlySet<string>;
}

/** Where you lived over the years, and whether a town was away from there at the time. `days` in their order. */
export function livedIn(days: readonly TownsOn[], towns: SeenTowns["towns"]): { homes: SeenTowns["homes"]; isAway: (date: string, key: string) => boolean } {
  const homes = homesOver(days);
  const last = Number(days.at(-1)?.date.slice(0, 4) ?? 0);
  return {
    homes: homes.flatMap(({ key, from }, at) => {
      const town = towns.get(key)?.town;
      return town ? [{ name: townName(town), from, to: homes[at + 1]?.from ?? last }] : [];
    }),
    isAway(date, key) {
      const home = towns.get(homes.findLast(({ since }) => since <= date)?.key ?? "");
      const here = towns.get(key);
      return !home || !here || distance(home.center, here.center) > AT_HOME_M;
    },
  };
}

/** A day's stops, each with its town. Of two towns next to each other it is the one with more photos. */
function stopsWithTowns(photos: readonly ImmichPhoto[]): Day["stops"] {
  const stops = groupStops(photos.toSorted((a, b) => (a.takenAt < b.takenAt ? -1 : 1)));
  const towns = [...Map.groupBy(photos.filter(({ town }) => town !== null), ({ town }) => townKey(town as Town))]
    .map(([key, its]) => ({ key, count: its.length, center: middle(its.flatMap((photo) => pointOf(photo) ?? [])) }))
    .sort((a, b) => b.count - a.count || (a.key < b.key ? -1 : 1));
  const kept: typeof towns = [];
  const partOf = new Map<string, string>();
  for (const town of towns) {
    const near = kept.find(({ center }) => center && town.center && distance(center, town.center) <= ONE_TOWN_M);
    if (!near) kept.push(town);
    partOf.set(town.key, (near ?? town).key);
  }
  return stops.map(({ photos: its, center }) => {
    const town = mostCommon(its.map((photo) => photo.town && townKey(photo.town)));
    // A camera that does not know where it is was most likely where the phone was.
    const nearby = center === null && kept.length === 1 ? (kept[0]?.key ?? null) : null;
    return { photos: its, center, town: town === null ? nearby : (partOf.get(town) ?? town) };
  });
}

/** Where you lived, from the first day on and after each move. */
function homesOver(days: readonly TownsOn[]): { key: string; since: string; from: number }[] {
  const townsOn = days.map((day) => ({ ...day, year: Number(day.date.slice(0, 4)) }));
  const lived = [...Map.groupBy(townsOn, ({ year }) => year)].flatMap(([year, its]) => {
    const key = mostCommon(its.flatMap(({ towns }) => [...towns]));
    return key !== null && its.filter(({ towns }) => towns.has(key)).length >= LIVED_DAYS ? [{ year, key }] : [];
  });
  const homes: { key: string; since: string; from: number }[] = [];
  lived.forEach(({ year, key }, at) => {
    const before = homes.at(-1);
    if (!before) homes.push({ key, since: "", from: year });
    else if (before.key !== key) {
      const since = movedOn(townsOn.filter((day) => day.year >= (lived[at - 1]?.year ?? year) && day.year <= year), before.key, key);
      homes.push({ key, since, from: Number(since.slice(0, 4)) });
    }
  });
  return homes;
}

/** The first day in the new town: the one that leaves the fewest days on the wrong side of the move. */
function movedOn(days: readonly TownsOn[], from: string, to: string): string {
  let wrong = days.filter(({ towns }) => towns.has(from)).length;
  let best = { wrong: Number.POSITIVE_INFINITY, date: days[0]?.date ?? "" };
  for (const { date, towns } of days) {
    if (towns.has(to) && wrong < best.wrong) best = { wrong, date };
    if (towns.has(from)) wrong -= 1;
    if (towns.has(to)) wrong += 1;
  }
  return best.date;
}

/** What the log knows about a day already. */
export interface Known {
  person(date: string, immichId: string): boolean;
  town(date: string, key: string): boolean;
  place(date: string, id: string): boolean;
}

export interface Tally {
  people: Map<string, SeenOnDays & { name: string }>;
  towns: Map<string, SeenOnDays>;
  places: Map<string, SeenOnDays>;
}

/** On which days everyone and every place is that the log does not know about, the most first. */
export function tally(spots: readonly Spot[], known: Known): Tally {
  const days = { people: new Map<string, Set<string>>(), towns: new Map<string, Set<string>>(), places: new Map<string, Set<string>>() };
  const names = new Map<string, string>();
  const put = (into: Map<string, Set<string>>, id: string, date: string) => into.set(id, (into.get(id) ?? new Set()).add(date));
  for (const { date, photos, town, place } of spots) {
    for (const { id, name } of photos.flatMap(({ people }) => people)) {
      names.set(id, name);
      if (!known.person(date, id)) put(days.people, id, date);
    }
    if (town !== null && !known.town(date, town)) put(days.towns, town, date);
    if (place !== null && !known.place(date, place)) put(days.places, place, date);
  }
  const counted = (seen: Map<string, Set<string>>) =>
    [...seen]
      .map(([id, dates]) => {
        const sorted = [...dates].sort();
        return [id, { days: sorted.length, first: sorted[0] ?? "", last: sorted.at(-1) ?? "", often: sorted.length > OFTEN_DAYS }] as const;
      })
      .sort(([, a], [, b]) => b.days - a.days || (a.last > b.last ? -1 : 1));
  return {
    people: new Map(counted(days.people).map(([id, seen]) => [id, { ...seen, name: names.get(id) ?? "" }])),
    towns: new Map(counted(days.towns)),
    places: new Map(counted(days.places)),
  };
}

/** One entry's worth of photos: a day, where that was, and who was there. */
export interface Moment {
  date: string;
  town: string | null;
  place: string | null;
  /** By their id in Immich. */
  people: string[];
  photos: PhotoRef[];
}

/** What you picked, day by day: one moment for each place or town of a day, and one for everywhere else. */
export function momentsIn(spots: readonly Spot[], choices: Omit<PhotoChoices, "from">, known: Known): Moment[] {
  const [people, towns, places] = [new Set(choices.people), new Set(choices.towns), new Set(choices.places)];
  const together = Map.groupBy(spots, ({ date, town, place }) => {
    const where = place !== null && places.has(place) ? { place } : town !== null && towns.has(town) ? { town } : {};
    return JSON.stringify({ date, ...where });
  });
  return [...together].flatMap(([key, its]): Moment[] => {
    const { date, town = null, place = null } = JSON.parse(key) as { date: string; town?: string; place?: string };
    const photos = its.flatMap((spot) => spot.photos);
    const who = [...new Set(photos.flatMap((photo) => photo.people.map(({ id }) => id)))].filter((id) => people.has(id) && !known.person(date, id));
    const where = { town: town !== null && !known.town(date, town) ? town : null, place: place !== null && !known.place(date, place) ? place : null };
    const isSomewhere = where.town !== null || where.place !== null;
    if (who.length === 0 && !isSomewhere) return [];
    const isWith = (photo: ImmichPhoto) => photo.people.some(({ id }) => who.includes(id));
    const withThem = spread(photos.filter(isWith), MOST_PHOTOS);
    // Somewhere away, everything you took says what it was like. At home only the ones with them do.
    const others = isSomewhere ? spread(photos.filter((photo) => !isWith(photo)), MOST_PHOTOS - withThem.length) : [];
    return [{ date, ...where, people: who, photos: [...withThem, ...others].sort((a, b) => (a.takenAt < b.takenAt ? -1 : 1)).map(refTo) }];
  });
}

/** At most so many of them, from the first to the last. */
export const spread = <T>(all: readonly T[], most: number): T[] =>
  all.length <= most ? [...all] : Array.from({ length: most }, (_, at) => all[Math.round((at * (all.length - 1)) / Math.max(1, most - 1))] as T);

export const refTo = ({ id, kind, takenAt, latitude, longitude }: ImmichPhoto): PhotoRef => ({ id, kind, takenAt, latitude, longitude });
