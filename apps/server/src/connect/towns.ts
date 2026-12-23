import { readFile } from "node:fs/promises";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";
import { townAt } from "./cities.ts";
import type { Town } from "./immich.ts";
import { distance, type Point } from "./stops.ts";

/**
 * Says which town a spot on the map is in and which timezone it has, from a
 * list on this machine: where you were is nobody else's business. A photo has
 * its town from Immich, which goes by the same list.
 */

/** Further than this from any town, a spot is in none. Immich looks about as far. */
const NEAR_M = 40_000;

interface Entry extends Point {
  town: Town;
  timezone: string;
}

export interface Somewhere {
  town: Town | null;
  timezone: string;
}

export type Towns = (spot: Point) => Somewhere;

const name = (latitude: number, longitude: number) => `${latitude} ${((longitude + 540) % 360) - 180}`;

function readList(text: string): Towns {
  const [head = "", ...rest] = text.split("\n#");
  const regions = head.trim().split("\n").map((line) => line.split("|"));
  /** The lines of each square, which are read when something is looked up there. */
  const squares = new Map(rest.map((square) => [square.slice(0, square.indexOf("\n")), square]));
  const read = new Map<string, Entry[]>();
  function townsIn(key: string): Entry[] {
    const before = read.get(key);
    if (before) return before;
    const [corner = "", ...lines] = (squares.get(key) ?? "").split("\n");
    const [latitude = 0, longitude = 0] = corner.split(" ").map(Number);
    const its = lines.map((line): Entry => {
      const [called = "", up, across, at = ""] = line.split("|");
      const [country = "", region = "", timezone = "UTC"] = regions[Number.parseInt(at, 36)] ?? [];
      return { town: { name: called, region: region || null, country: country || null }, timezone, latitude: latitude + Number(up) / 1000, longitude: longitude + Number(across) / 1000 };
    });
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

let list: Promise<Towns> | null = null;

/** The list is read once, when it is first needed. The build puts it next to the server's own file. */
export function openTowns(): Promise<Towns> {
  list ??= readFile(new URL("./towns.txt.gz", import.meta.url))
    .then(promisify(gunzip))
    .then((text) => readList(text.toString("utf8")));
  // One that could not be read is tried again the next time.
  list.catch(() => {
    list = null;
  });
  return list;
}
