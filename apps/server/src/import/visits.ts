import type { SeenSpot, Timeline } from "@forget-me-not/schema";
import { livedIn, ONE_TOWN_M, type SeenTowns, type Spot, townKey, type TownSeen } from "../connect/history.ts";
import { distance, middle } from "../connect/stops.ts";
import type { Towns } from "../connect/towns.ts";

/**
 * What the visits in a Timeline export say about your days, by rules alone: no
 * database and no network. What comes out are spots like the ones years of
 * photos give, only without photos, so everything after that is the same.
 */

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** An evening goes on past midnight, up to here. Whoever is somewhere at this hour sleeps there. */
const DAY_ENDS = 4 * HOUR;
/** Where you woke up, the day there begins with breakfast. */
const MORNING = 8 * HOUR;
/** And you spent it at the place itself when you were still there at this hour. */
const NOON = 12 * HOUR;
/** Less than this in a town and it was a stop on the way. */
const STAYED = 2 * HOUR;
/** So many nights of one year in one place, and you lived there. */
const LIVED_NIGHTS = 45;
/** One day of the week stands out when it is this share of all of them. */
const STANDS_OUT = 0.6;

/** One of your days at a spot. */
interface DayAt {
  date: string;
  /** Its number in the list. */
  spot: number;
  /** How long, getting up left out. */
  seconds: number;
  /** Whether you spent some of that day there, more than getting up and leaving. */
  counts: boolean;
}

export interface Around extends SeenTowns {
  spots: Spot[];
  /** The town each spot is in, by the spot's number in the list. */
  townOf: (TownSeen | null)[];
  /** When you mostly were at a spot, by its number in the list. */
  usually: Map<number, SeenSpot["usually"]>;
}

const dateOf = (day: number) => new Date(day * DAY * 1000).toISOString().slice(0, 10);

/** `placeAt` says what a spot is, by its number: a place in the log, the spot itself, or null for one that says nothing about a day. */
export function lookAround({ spots, visits }: Timeline, towns: Towns, placeAt: (spot: number) => string | null): Around {
  const where = spots.map(towns);
  const clock = clocks();
  const days: DayAt[] = [];
  /** Where you slept, by the date of the evening. */
  const nights = new Map<string, number>();
  const came = new Map<number, { weekday: number; at: number; stayed: number }[]>();
  for (const [spot, start, end, offset] of visits) {
    // A phone may write every time the way the clock at home had it. Next to the line between two timezones it knows better than the nearest town.
    const there = clock(where[spot]?.timezone ?? "UTC", start);
    const ahead = offset === null || Math.abs(offset * MINUTE - there) > HOUR ? there : offset * MINUTE;
    // The hands of a clock on the wall there, as if it were in London.
    const [from, to] = [start + ahead, end + ahead];
    const first = Math.floor((from - DAY_ENDS) / DAY);
    const last = Math.floor((to - DAY_ENDS - 1) / DAY);
    for (let day = first; day <= last; day += 1) {
      const [begins, ends] = [day === first ? from : day * DAY + MORNING, (day + 1) * DAY + DAY_ENDS];
      const date = dateOf(day);
      days.push({ date, spot, seconds: Math.max(0, Math.min(to, ends) - begins), counts: day === first || to >= day * DAY + NOON });
      if (to > ends) nights.set(date, spot);
    }
    came.set(spot, [...(came.get(spot) ?? []), { weekday: new Date(first * DAY * 1000).getUTCDay(), at: from - first * DAY, stayed: to - from }]);
  }

  const seen: SeenTowns["towns"] = new Map(
    [...Map.groupBy(spots.keys(), (at) => (where[at]?.town ? townKey(where[at].town) : ""))].flatMap(([key, its]) => {
      const town = where[its[0] ?? -1]?.town;
      const center = middle(its.flatMap((at) => spots[at] ?? []));
      return town && center ? [[key, { town, center }] as const] : [];
    }),
  );
  const townOf = where.map(({ town }) => (town ? (seen.get(townKey(town)) ?? null) : null));
  const keyOf = where.map(({ town }) => (town ? townKey(town) : null));

  const byDate = [...Map.groupBy(days, ({ date }) => date)].sort(([a], [b]) => (a < b ? -1 : 1));
  // Where you slept says where you lived. Only without that it is wherever you were.
  const { homes, isAway } = livedIn(
    byDate.map(([date, its]) => {
      const slept = nights.get(date);
      return { date, towns: new Set((slept === undefined ? its.map(({ spot }) => spot) : [slept]).flatMap((spot) => keyOf[spot] ?? [])) };
    }),
    seen,
  );
  const lived = homeSpots(nights);
  /** Home and work say nothing about a day. */
  const isRoutine = (spot: number) => spots[spot]?.as !== null || lived.has(spot);
  const sleptAtHome = (date: string) => {
    const spot = nights.get(date);
    const key = spot === undefined ? null : keyOf[spot];
    return key != null && !isAway(date, key);
  };

  const found = byDate.flatMap(([date, its]): Spot[] => {
    const partOf = townsOf(its, keyOf, seen);
    const spent = new Map<string, number>();
    for (const { spot, seconds } of its) {
      const key = partOf(spot);
      if (key !== null && isAway(date, key)) spent.set(key, (spent.get(key) ?? 0) + seconds);
    }
    const stayed = new Set([...spent].flatMap(([key, seconds]) => (seconds >= STAYED ? [key] : [])));
    // Out and back in a day, a walk in the hills is no visit, and the hour at the lodge says where that was. It is the town you turned around in.
    if (stayed.size === 0 && spent.size > 0 && sleptAtHome(date) && sleptAtHome(dayBefore(date))) {
      const home = seen.get(keyOf[nights.get(date) ?? -1] ?? "");
      const far = (key: string) => (home ? distance(home.center, seen.get(key)?.center ?? home.center) : 0);
      stayed.add([...spent.keys()].sort((a, b) => far(b) - far(a))[0] ?? "");
    }
    return its.map(({ spot, counts }) => {
      const key = partOf(spot);
      return { date, photos: [], town: key !== null && stayed.has(key) ? key : null, place: counts && !isRoutine(spot) ? placeAt(spot) : null };
    });
  });
  return { spots: found, towns: seen, homes, townOf, usually: new Map([...came].map(([spot, its]) => [spot, usually(its)])) };
}

const dayBefore = (date: string) => new Date(Date.parse(date) - DAY * 1000).toISOString().slice(0, 10);

/** The town each spot of a day is in. Of two next to each other it is the one you were in for longer. */
function townsOf(its: readonly DayAt[], keyOf: readonly (string | null)[], seen: SeenTowns["towns"]): (spot: number) => string | null {
  const spent = new Map<string, number>();
  for (const { spot, seconds } of its) {
    const key = keyOf[spot];
    if (key != null) spent.set(key, (spent.get(key) ?? 0) + seconds);
  }
  const kept: string[] = [];
  const partOf = new Map<string, string>();
  for (const [key] of [...spent].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))) {
    const here = seen.get(key)?.center;
    const near = kept.find((other) => {
      const there = seen.get(other)?.center;
      return here && there && distance(here, there) <= ONE_TOWN_M;
    });
    if (!near) kept.push(key);
    partOf.set(key, near ?? key);
  }
  return (spot) => partOf.get(keyOf[spot] ?? "") ?? null;
}

/** Homes the file has no label for, going by the nights. */
const homeSpots = (nights: ReadonlyMap<string, number>) =>
  new Set([...Map.groupBy(nights, ([date, spot]) => `${date.slice(0, 4)} ${spot}`).values()].flatMap((its) => (its.length >= LIVED_NIGHTS ? (its[0]?.[1] ?? []) : [])));

const median = (all: readonly number[]) => all.toSorted((a, b) => a - b)[Math.floor((all.length - 1) / 2)] ?? 0;

/** What the times you came have in common. */
function usually(its: readonly { weekday: number; at: number; stayed: number }[]): SeenSpot["usually"] {
  const [most] = [...Map.groupBy(its, ({ weekday }) => weekday)].sort((a, b) => b[1].length - a[1].length);
  // To the half hour. More than that nobody remembers.
  const at = (Math.round(median(its.map((one) => one.at)) / (HOUR / 2)) * (HOUR / 2)) % DAY;
  return {
    weekday: most && its.length >= 3 && most[1].length >= its.length * STANDS_OUT ? most[0] : null,
    from: new Date(at * 1000).toISOString().slice(11, 16),
    minutes: Math.round(median(its.map(({ stayed }) => stayed)) / MINUTE),
  };
}

/** How many seconds a clock in a timezone is ahead of London's at a moment. */
function clocks(): (timezone: string, at: number) => number {
  const known = new Map<string, Intl.DateTimeFormat>();
  return (timezone, at) => {
    const format = known.get(timezone) ?? new Intl.DateTimeFormat("en-US", { timeZone: timezone, timeZoneName: "longOffset" });
    known.set(timezone, format);
    const zone = /GMT([+-])(\d{2}):(\d{2})/.exec(format.format(at * 1000));
    return zone ? (zone[1] === "-" ? -1 : 1) * (Number(zone[2]) * HOUR + Number(zone[3]) * MINUTE) : 0;
  };
}
