import { TAG_STARTERS } from "@forget-me-not/schema";
import { AT_HOME_M, ONE_TOWN_M } from "../connect/history.ts";
import type { Town } from "../connect/immich.ts";
import { distance, type Point } from "../connect/stops.ts";

/**
 * Finds the trips in a log: some days away from home, one after the other. By
 * rules alone, no database and no network. Each is only offered, so what is not
 * sure is left out: a trip nobody made is worse than one you make yourself.
 */

/** A town, or a whole country or state when that is all that was said. That one is nowhere on the map. */
export interface Where extends Town {
  center: Point | null;
  /** What most people mean by its name, when there are others called that. */
  isWellKnown?: boolean;
  /** Only a part of a town that is called like another one: there is a Pilsen in Chicago. */
  isPart?: true;
  /** All that its name can mean, as long as that is open. */
  mayBe?: readonly Where[];
}

/** An entry with a date, and what it says about where you were. */
export interface Told {
  id: string;
  date: string;
  /** Towns away from where you lived then, as the import of your photos or your Timeline found. */
  away: Where[];
  /** Spots on the map: one of your places, a photo, the phone when you wrote the note. */
  at: Where[];
  /** Towns that are only known by their name, each with all there are of that name. */
  named: Where[][];
  /** Those of them you set out from or came back to: "Chicago to Madison", "train back to Chicago". */
  base: Where[][];
  /** It says that you came home from somewhere. Maybe, when that could be from work. */
  isHomeward: boolean | "maybe";
  /** How you got around: "car". */
  ways: string[];
  tags: string[];
}

export interface Trip {
  /** What to call it: "Duluth 2018". */
  name: string;
  from: string;
  to: string;
  /** Where you were, the most days first. */
  towns: string[];
  /** All the entries of these days, but for the ones at home. */
  entries: string[];
}

const DAY_MS = 86_400_000;
/** You live where something of yours is in at least this many weeks, of the half year on either side. */
const HOME_WEEKS = 4;
const HOME_REACH = 26;
/** Where you are in half as many weeks as at home, you are at home as well: the town you work in, or the one you moved from. */
const HOME_SHARE = 0.5;
/** Days in a row without a word about where you were. In the same town there can be more of them. */
const GAP = 2;
const SAME_TOWN_GAP = 4;
const DRIVE_HOME_GAP = 1;
/** Somewhere you go more often than this in a year, a weekend is no trip. A longer stay is one. */
const OFTEN = 6;
const LONG_STAY = 5;
/** Without a home to go by, what is said to be travel says it for the town it names, for some days, and so does an import. */
const TRAVEL = "travel";
const TRAVEL_REACH = 10;
/** A trip is called after a town when this much of it was there, and after a state or a country the same. */
const MOST_OF = 2 / 3;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const norm = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
const dayOf = (date: string) => Date.parse(date) / DAY_MS;
/** How many days lie between two dates. */
const between = (from: string, to: string) => dayOf(to) - dayOf(from) - 1;
const weekOf = (date: string) => Math.floor(dayOf(date) / 7);

/** The same town, or two next to each other. */
const areOne = (a: Where, b: Where) => (a.center && b.center ? distance(a.center, b.center) <= ONE_TOWN_M : norm(a.name) === norm(b.name));

const isNear = (home: Where) => (where: Where) =>
  where.center && home.center ? distance(where.center, home.center) <= AT_HOME_M : where.country === home.country && (where.region === null || where.region === home.region);

/** What one day says about where you were. */
interface Day {
  date: string;
  away: Where[];
  isHome: boolean;
  isHomeward: boolean;
  /** How you may have come home, and how you got around. */
  homeBy: string[];
  ways: string[];
}

interface Run {
  days: [Day, ...Day[]];
  /** You were home again after it. */
  isOver: boolean;
}

interface TownOfTrip {
  town: Where;
  days: Set<string>;
}

/** The trips you have not said anything about yet, the last one first. `settled` are the days you did, `today` is where you are. */
export function tripsIn(told: readonly Told[], settled: ReadonlySet<string>, today: string): Trip[] {
  const homesAt = homesIn(told);
  const travels = told.filter(isTravel);
  const bases = basesIn(told);
  const places = new Map(told.map((one) => [one.id, placeOf(one, homesAt(one.date), travels, bases)] as const));
  const days = [...Map.groupBy(told, ({ date }) => date)]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .flatMap(([date, its]): Day[] => {
      const said = its.flatMap(({ id }) => places.get(id) ?? []);
      const day = { date, away: said.flatMap(({ away }) => away), isHome: said.some(({ isHome }) => isHome), isHomeward: its.some(({ isHomeward }) => isHomeward === true), homeBy: its.flatMap(({ isHomeward, ways }) => (isHomeward === "maybe" ? ways : [])), ways: its.flatMap(({ ways }) => ways) };
      return day.away.length > 0 || day.isHome || day.isHomeward || day.homeBy.length > 0 ? [day] : [];
    });

  const runs = runsIn(days).map((run) => {
    const [first] = run.days;
    const last = run.days.at(-1) ?? first;
    const its = told.filter(({ id, date }) => {
      const place = places.get(id);
      return date >= first.date && date <= last.date && !(place?.isHome && place.away.length === 0);
    });
    return { ...run, from: first.date, to: last.date, entries: its, towns: townsOf(run.days) };
  });
  const visits = (town: Where, year: string) => runs.filter(({ from, towns }) => from.startsWith(year) && towns.some((other) => areOne(other.town, town))).length;
  const trips = runs.filter(({ days: its, from, to, entries, towns: [main] }) => {
    if (its.length < 2 || entries.length < 2 || !main) return false;
    return between(from, to) + 2 >= LONG_STAY || visits(main.town, from.slice(0, 4)) <= OFTEN;
  });

  const names = namesFor(trips.map((trip) => ({ ...trip, called: calledAfter(trip.towns, trip.days.length, homesAt(trip.from)) })), told);
  return trips
    .map((trip, at) => ({ ...trip, name: names[at] ?? "" }))
    .filter((trip) => (trip.isOver || between(trip.to, today) > GAP) && trip.days.filter(({ date }) => settled.has(date)).length * 2 < trip.days.length && !isMade(trip, told))
    .map(({ name, from, to, towns, entries }) => ({ name, from, to, towns: towns.map(({ town }) => town.name), entries: entries.map(({ id }) => id) }))
    .reverse();
}

/** Where you lived at a date. More than one when you were as much in one as in the other, none when nothing says so. */
function homesIn(told: readonly Told[]): (date: string) => Where[] {
  const seen = new Map<string, { town: Where; weeks: Set<number> }>();
  for (const { date, away, at } of told) {
    if (away.length > 0) continue;
    for (const town of at) {
      const key = [town.name, town.region, town.country].join("|");
      const its = seen.get(key) ?? { town, weeks: new Set() };
      its.weeks.add(weekOf(date));
      seen.set(key, its);
    }
  }
  const towns: { town: Where; weeks: Set<number> }[] = [];
  for (const { town, weeks } of [...seen.values()].sort((a, b) => b.weeks.size - a.weeks.size)) {
    const near = towns.find((other) => areOne(other.town, town));
    if (near) for (const week of weeks) near.weeks.add(week);
    else towns.push({ town, weeks });
  }
  const livedIn = (counts: (weeks: ReadonlySet<number>) => number): Where[] => {
    const counted = towns.map(({ town, weeks }) => ({ town, weeks: counts(weeks) }));
    const most = Math.max(0, ...counted.map(({ weeks }) => weeks));
    return most < HOME_WEEKS ? [] : counted.filter(({ weeks }) => weeks >= most * HOME_SHARE).map(({ town }) => town);
  };
  const ever = livedIn((weeks) => weeks.size);
  const known = new Map<number, Where[]>();
  return (date) => {
    const at = weekOf(date);
    const before = known.get(at);
    if (before) return before;
    const then = livedIn((weeks) => [...weeks].filter((week) => Math.abs(week - at) <= HOME_REACH).length);
    const homes = then.length > 0 ? then : ever;
    known.set(at, homes);
    return homes;
  };
}

const isTravel = ({ away, tags }: Told) => away.length > 0 || tags.some((tag) => norm(tag) === TRAVEL);
const mayBeOne = (some: readonly Where[], others: readonly Where[]) => some.some((town) => others.some((other) => areOne(town, other)));
/** All the towns an entry names, each with what it may mean. */
const townsSaid = ({ away, at, named }: Told): Where[][] => [...[...away, ...at].map((town) => [town]), ...named];
/** The same without the one you set out from. */
const arrivedAt = (one: Told) => townsSaid(one).filter((all) => !one.base.some((base) => mayBeOne(base, all)));

interface Base {
  date: string;
  all: readonly Where[];
}

/**
 * Where you set out from, or came back to after being somewhere else. Not where
 * you had only just got to: "back in Lisbon" is said on a trip as well.
 */
function basesIn(told: readonly Told[]): Base[] {
  return told.flatMap((one, at) =>
    one.base.flatMap((all): Base[] => {
      const isWithin = (days: number) => (other: Told, index: number) => index < at && dayOf(one.date) - dayOf(other.date) <= days;
      const hadGot = told.filter(isWithin(TRAVEL_REACH)).some((other) => isTravel(other) && arrivedAt(other).some((its) => mayBeOne(its, all)));
      const wasElsewhere = [one, ...told.filter(isWithin(SAME_TOWN_GAP))].some((other) => townsSaid(other).some((its) => !mayBeOne(its, all)));
      return !hadGot && wasElsewhere ? [{ date: one.date, all }] : [];
    }),
  );
}

/** Whether an entry was away, and in which towns, or at home. Neither when it does not say. */
function placeOf(one: Told, homes: readonly Where[], travels: readonly Told[], bases: readonly Base[]): { away: Where[]; isHome: boolean } {
  const isClose = (date: string) => Math.abs(dayOf(date) - dayOf(one.date)) <= TRAVEL_REACH;
  const wentTo = ([town]: readonly Where[]) => travels.some((travel) => isClose(travel.date) && townsSaid(travel).some(([other]) => town && other && norm(other.name) === norm(town.name)));
  // "Tacos in Pilsen" is in Chicago for whoever lives there. But Austin is the one in Texas, and Green Bay the one you drove up to.
  const towns = townsSaid({ ...one, away: [] }).map((all) => (all.some(({ isWellKnown }) => isWellKnown) || wentTo(all) ? all.filter(({ isPart }) => !isPart) : all));
  const isHome =
    homes.length > 0
      ? // Of several towns of a name, the one next door is meant.
        (all: readonly Where[]) => all.some((town) => homes.some((home) => isNear(home)(town)))
      : (all: readonly Where[]) => bases.some((base) => isClose(base.date) && mayBeOne(base.all, all));
  // When nothing says where home is, only you or an import can say that somewhere is not.
  const isAway = (all: readonly Where[]) => !isHome(all) && (homes.length > 0 || travels.some((travel) => isClose(travel.date) && townsSaid(travel).some((its) => mayBeOne(its, all))));
  const away = towns.filter(isAway);
  // "Madison to Minneapolis" is a day in Minneapolis.
  const ledTo = away.filter((all) => !one.base.some((base) => mayBeOne(base, all)));
  return { away: [...one.away, ...(ledTo.length > 0 ? ledTo : away).map(theOne)], isHome: one.away.length === 0 && towns.some(isHome) };
}

/** Which of several towns of a name it is. When that stays open, so does where it is. */
function theOne(all: readonly Where[]): Where {
  const towns = all.filter(({ isPart }) => !isPart);
  const known = towns.filter(({ isWellKnown }) => isWellKnown);
  const its = known.length > 0 ? known : towns;
  const [first = { name: "", region: null, country: null, center: null }] = its;
  // New York is a city, and the state it is in.
  const [town = first, another] = its.filter(({ center }) => center !== null);
  const isOne = !another && its.every((one) => one === town || (one.country === town.country && (one.region === null || one.region === town.region)));
  if (isOne && (all.length === 1 || (known.length > 0 && town.center))) return town;
  if (isOne) return { ...town, mayBe: all };
  return { name: first.name, region: null, country: its.every(({ country }) => country === first.country) ? first.country : null, center: null, mayBe: all };
}

/** Whether a day is the one you came back from a trip: it says so, or has "the drive home" soon after you drove there. */
function isWayBack(run: Run | null, day: Day): boolean {
  const last = run?.days.at(-1);
  if (!run || !last) return false;
  const gap = between(last.date, day.date);
  return day.isHomeward ? gap <= SAME_TOWN_GAP : gap <= DRIVE_HOME_GAP && day.homeBy.some((way) => run.days.some(({ ways }) => ways.includes(way)));
}

/** Days away that follow each other, with no day at home between them. */
function runsIn(days: readonly Day[]): Run[] {
  const runs: Run[] = [];
  let run: Run | null = null;
  for (const day of days) {
    const last = run?.days.at(-1);
    const isBack = isWayBack(run, day);
    if (day.away.length === 0) {
      // "The drive home" on any other day is from work.
      if (!day.isHome && !day.isHomeward && !isBack) continue;
      // "Flew home" does not say where from, and there is only one place it can be.
      if (run && last && isBack) run.days.push({ ...day, away: last.away });
      if (run) run.isOver = true;
      run = null;
      continue;
    }
    const isSameTown = last?.away.some((town) => day.away.some((other) => areOne(town, other))) ?? false;
    if (run && last && between(last.date, day.date) <= (isSameTown ? SAME_TOWN_GAP : GAP)) run.days.push(day);
    else {
      run = { days: [day], isOver: false };
      runs.push(run);
    }
    // At home on the first day is before leaving. On a later one it is the end.
    if (day.isHomeward || isBack || (day.isHome && run.days.length > 1)) {
      run.isOver = true;
      run = null;
    }
  }
  return runs;
}

/** The towns of some days, the ones with the most days first. Those next to each other are one, called after the bigger part of it. */
function townsOf(days: readonly Day[]): TownOfTrip[] {
  const sure = days.flatMap(({ away }) => away.filter(({ center, mayBe }) => center && !mayBe));
  /** "Dinner in Chelsea" on a trip to New York was in New York, whatever else is called that. */
  const meant = (town: Where) => sure.find((other) => town.mayBe?.some((one) => areOne(one, other))) ?? town;
  const seen = new Map<string, TownOfTrip>();
  for (const { date, away } of days) {
    for (const town of away.map(meant)) {
      const its = seen.get(norm(town.name)) ?? { town, days: new Set() };
      its.days.add(date);
      seen.set(norm(town.name), its);
    }
  }
  const towns: TownOfTrip[] = [];
  for (const { town, days: its } of [...seen.values()].sort((a, b) => b.days.size - a.days.size)) {
    const near = towns.find((other) => areOne(other.town, town));
    if (near) for (const date of its) near.days.add(date);
    else towns.push({ town, days: its });
  }
  return towns;
}

/** What it was a trip to: a town, or the country or state when it was in many towns there. */
function calledAfter(towns: readonly TownOfTrip[], days: number, homes: readonly Where[]): string {
  const [main] = towns;
  if (!main) return "";
  if (main.days.size >= days * MOST_OF) return main.town.name;
  const mostOf = (what: (town: Where) => string | null) => {
    const its = Map.groupBy(towns.flatMap(({ town, days: dates }) => [...dates].map((date) => ({ date, name: what(town) }))), ({ name }) => name);
    for (const [name, dates] of its) if (name && new Set(dates.map(({ date }) => date)).size >= days * MOST_OF) return name;
    return null;
  };
  const isAbroad = (country: string | null) => homes.length > 0 && homes.every((home) => home.country !== country);
  const abroad = mostOf(({ country }) => (isAbroad(country) ? country : null));
  return abroad ?? mostOf(({ region }) => region) ?? (homes.length === 0 ? mostOf(({ country }) => country) : null) ?? main.town.name;
}

interface Named {
  called: string;
  from: string;
  to: string;
  entries: readonly Told[];
}

/** "Duluth 2018", or with the month or the day when there is another one by that name. */
function namesFor(trips: readonly Named[], told: readonly Told[]): string[] {
  const ways = trips.map(({ called, from, to }) => {
    const year = mostlyIn(from, to);
    const month = MONTHS[Number(from.slice(5, 7)) - 1] ?? "";
    return [`${called} ${year}`, `${called} ${month} ${year}`, `${called} ${month.slice(0, 3)} ${Number(from.slice(8))} ${year}`];
  });
  return trips.map(({ entries }, at) => {
    const mine = ways[at] ?? [];
    const isFree = (name: string, how: number) => !ways.some((others, other) => other !== at && others[how] === name) && !isUsedElsewhere(name, entries, told);
    return mine.find(isFree) ?? mine.at(-1) ?? "";
  });
}

function mostlyIn(from: string, to: string): string {
  const [first, last] = [from.slice(0, 4), to.slice(0, 4)];
  return first !== last && dayOf(to) - dayOf(`${last}-01-01`) + 1 > dayOf(`${last}-01-01`) - dayOf(from) ? last : first;
}

/** Whether a tag of this name is there for something else. */
function isUsedElsewhere(name: string, entries: readonly Told[], told: readonly Told[]): boolean {
  const has = ({ tags }: Told) => tags.some((tag) => norm(tag) === norm(name));
  return entries.filter(has).length * 2 < told.filter(has).length;
}

const STARTERS = new Set(TAG_STARTERS.map(({ name }) => norm(name)));

/** Whether you have a tag for a trip already: one that is on most of it and hardly on anything else, or that is called like it. */
function isMade({ from, to, entries, towns }: { from: string; to: string; entries: readonly Told[]; towns: readonly TownOfTrip[] }, told: readonly Told[]): boolean {
  const names = [from.slice(0, 4), to.slice(0, 4), ...towns.map(({ town }) => norm(town.name))];
  const tags = new Set(entries.flatMap((entry) => entry.tags.map(norm)).filter((tag) => !STARTERS.has(tag)));
  return [...tags].some((tag) => {
    const has = (entry: Told) => entry.tags.some((its) => norm(its) === tag);
    const here = entries.filter(has).length;
    const isItsOwn = here * 2 >= told.filter(has).length;
    return isItsOwn && (here * 2 >= entries.length || names.some((name) => tag.includes(name)));
  });
}
