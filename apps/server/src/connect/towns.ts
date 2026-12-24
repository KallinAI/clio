import { readFile } from "node:fs/promises";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";
import { isBigCity, townAt } from "./cities.ts";
import type { Town } from "./immich.ts";
import { distance, type Point } from "./stops.ts";

/**
 * Says which town a spot on the map is in and which timezone it has, and what
 * the name of a town can mean, from a list on this machine: where you were is
 * nobody else's business. A photo has its town from Immich, which goes by the
 * same list.
 */

/** Further than this from any town, a spot is in none. Immich looks about as far. */
const NEAR_M = 40_000;

interface Entry extends Point {
  town: Town;
  timezone: string;
  isPart?: true;
}

export interface Somewhere {
  town: Town | null;
  timezone: string;
}

export type Towns = (spot: Point) => Somewhere;

const name = (latitude: number, longitude: number) => `${latitude} ${((longitude + 540) % 360) - 180}`;

/** The regions, each with its country and timezone, and the lines of each square under its corner. */
function open(text: string): { regions: string[][]; squares: string[] } {
  const [head = "", ...squares] = text.split("\n#");
  return { regions: head.trim().split("\n").map((line) => line.split("|")), squares };
}

/** A line that ends like this is a part of a town, which is only there for its name. */
const PART = "|";

/** The towns of a square whose lines `isWanted`. */
function townsOf(square: string, regions: readonly string[][], isWanted: (line: string) => boolean): Entry[] {
  const [corner = "", ...lines] = square.split("\n");
  const [latitude = 0, longitude = 0] = corner.split(" ").map(Number);
  return lines.filter(isWanted).map((line): Entry => {
    const [called = "", up, across, at = ""] = line.split("|");
    const [country = "", region = "", timezone = "UTC"] = regions[Number.parseInt(at, 36)] ?? [];
    return {
      town: { name: called, region: region || null, country: country || null },
      timezone,
      latitude: latitude + Number(up) / 1000,
      longitude: longitude + Number(across) / 1000,
      ...(line.endsWith(PART) ? { isPart: true as const } : {}),
    };
  });
}

function readList(text: string): Towns {
  const { regions, squares: all } = open(text);
  /** Read only when something is looked up there. */
  const squares = new Map(all.map((square) => [square.slice(0, square.indexOf("\n")), square]));
  const read = new Map<string, Entry[]>();
  function townsIn(key: string): Entry[] {
    const its = read.get(key) ?? townsOf(squares.get(key) ?? "", regions, (line) => !line.endsWith(PART));
    read.set(key, its);
    return its;
  }

  return (spot) => {
    const [up, across] = [Math.floor(spot.latitude), Math.floor(spot.longitude)];
    let nearest: { entry: Entry; away: number } | null = null;
    for (const latitude of [up - 1, up, up + 1]) {
      for (const longitude of [across - 1, across, across + 1]) {
        for (const entry of townsIn(name(latitude, longitude))) {
          const away = distance(spot, entry);
          if (nearest === null || away < nearest.away) nearest = { entry, away };
        }
      }
    }
    const town = townAt(spot, nearest && nearest.away <= NEAR_M ? nearest.entry.town : null);
    // Out at sea the clock goes by the sun.
    const hours = Math.round(spot.longitude / 15);
    return { town, timezone: nearest?.entry.timezone ?? (hours === 0 ? "UTC" : `Etc/GMT${hours > 0 ? "-" : "+"}${Math.abs(hours)}`) };
  };
}

/** The build puts the list next to the server's own file. */
const theList = async () => (await promisify(gunzip)(await readFile(new URL("./towns.txt.gz", import.meta.url)))).toString("utf8");

let list: Promise<Towns> | null = null;

/** The list is read once, when it is first needed. */
export function openTowns(): Promise<Towns> {
  list ??= theList().then(readList);
  // One that could not be read is tried again the next time.
  list.catch(() => {
    list = null;
  });
  return list;
}

/** Something a name can mean: a town, or a whole country or state, which is nowhere on the map. */
export interface TownCalled extends Town {
  center: Point | null;
  /** A big city, a country, a state or a region like Tuscany is what most people mean by its name. */
  isWellKnown: boolean;
  /** No town at all, but a part of one that is called like another: there is a Pilsen in Chicago. */
  isPart?: true;
}

/** What people say, and what the list says for it. */
const SAID_FOR: Record<string, string> = {
  nyc: "New York",
  "new york city": "New York",
  la: "Los Angeles",
  sf: "San Francisco",
  dc: "Washington",
  "washington dc": "Washington",
  philly: "Philadelphia",
  vegas: "Las Vegas",
  cologne: "Köln",
  hanover: "Hannover",
  seville: "Sevilla",
  lucerne: "Luzern",
  bruges: "Brugge",
  ghent: "Gent",
  saigon: "Ho Chi Minh City",
  "quebec city": "Quebec",
  uk: "United Kingdom",
  "great britain": "United Kingdom",
  usa: "United States",
  holland: "The Netherlands",
  korea: "South Korea",
  "czech republic": "Czechia",
};

/** The same whatever the accents, capitals and dots, and without "the" in front. */
export const plainTown = (called: string) =>
  called
    .normalize("NFD")
    .replace(/[\p{M}.]/gu, "")
    .trim()
    .toLowerCase()
    .replace(/^the /, "")
    .replace(/^st /, "saint ");

/** One name for all that a town goes by. "Washington" by itself may be the state. */
function meantBy(called: string): string {
  const plain = plainTown(called);
  if (plain === "dc" || plain === "washington dc") return "washington dc";
  return Object.hasOwn(SAID_FOR, plain) ? plainTown(SAID_FOR[plain] ?? "") : plain;
}

/** Whether two names are of one town: NYC is New York. */
export const isSameTown = (one: string, other: string): boolean => meantBy(one) === meantBy(other);

/** What else a town goes by. "LA" is left out: in "La Palma" it is only a word. */
export const alsoCalled = (town: string): string[] =>
  [...new Set(Object.entries(SAID_FOR).flat())].filter((name) => name !== "la" && isSameTown(name, town) && plainTown(name) !== plainTown(town));

const meanings = new Map<string, TownCalled[]>();

/**
 * All that each of these names can mean, under the name as it was asked for:
 * "Duluth" is a town in Minnesota and one in Georgia. The whole list is gone
 * through for that, once for all new names, and what was found stays in memory.
 */
export async function townsCalled(names: readonly string[]): Promise<Map<string, TownCalled[]>> {
  const waysOf = (called: string) => [plainTown(called), ...(Object.hasOwn(SAID_FOR, plainTown(called)) ? [plainTown(SAID_FOR[plainTown(called)] ?? "")] : [])];
  const missing = new Set(names.flatMap(waysOf).filter((called) => called !== "" && !meanings.has(called)));
  if (missing.size > 0) {
    const { regions, squares } = open(await theList());
    const found = new Map([...missing].map((called) => [called, new Map<string, TownCalled>()]));
    const put = (called: string | null, town: TownCalled) => {
      const its = found.get(plainTown(called ?? ""));
      const key = [town.name, town.region, town.country, town.center?.latitude].join("|");
      if (its && !its.has(key)) its.set(key, town);
    };
    for (const [country = "", region = "", , isNamed] of regions) {
      put(country, { name: country, region: null, country, center: null, isWellKnown: true });
      put(region, { name: region, region, country, center: null, isWellKnown: isNamed !== undefined });
    }
    for (const square of squares) {
      for (const { town, latitude, longitude, isPart } of townsOf(square, regions, (line) => missing.has(plainTown(line.slice(0, line.indexOf("|")))))) {
        put(town.name, { ...town, center: { latitude, longitude }, isWellKnown: !isPart && isBigCity(town), ...(isPart ? { isPart } : {}) });
      }
    }
    for (const [called, its] of found) meanings.set(called, [...its.values()]);
  }
  return new Map(names.map((called) => [called, waysOf(called).flatMap((way) => meanings.get(way) ?? [])]));
}
