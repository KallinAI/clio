import { BIG_CITIES } from "./bigCities.ts";
import type { Town } from "./immich.ts";
import { distance, type Point } from "./stops.ts";

/**
 * Immich names a photo after the nearest town on its map, whatever its size:
 * Times Square is "Weehawken, New Jersey" there. Whoever was in New York says
 * so, and looks for it under that name.
 */

interface City extends Point {
  town: Town;
  /** How far it reaches, in metres. */
  reach: number;
}

/** A degree of latitude is 111 km, and no city reaches that far. So whatever reaches a point is in its square or in one next to it. */
const square = (latitude: number, longitude: number) => `${Math.floor(latitude)} ${((Math.floor(longitude) + 540) % 360) - 180}`;

const squares = new Map<string, City[]>();
const names = new Set<string>();
const fullName = ({ name, region, country }: Town) => [name, region, country].join("|");
for (const line of BIG_CITIES.trim().split("\n")) {
  const [name = "", region, country, latitude, longitude, reach] = line.split("|");
  const city: City = { town: { name, region: region || null, country: country || null }, latitude: Number(latitude), longitude: Number(longitude), reach: Number(reach) * 1000 };
  names.add(fullName(city.town));
  for (const up of [-1, 0, 1]) {
    for (const across of [-1, 0, 1]) {
      const key = square(city.latitude + up, city.longitude + across);
      squares.set(key, [...(squares.get(key) ?? []), city]);
    }
  }
}

/** "Chicago, Illinois". */
export const townName = ({ name, region, country }: Town) => [...new Set([name, region ?? country].filter((part) => part !== null))].join(", ");

export const isBigCity = (town: Town) => names.has(fullName(town));

/** The town a photo was taken in: the big city that reaches this far, or else what Immich calls it. */
export function townAt(spot: Point, called: Town | null): Town | null {
  let best: { town: Town; share: number } | null = null;
  for (const { town, reach, ...middle } of squares.get(square(spot.latitude, spot.longitude)) ?? []) {
    const share = distance(spot, middle) / reach;
    // The Vatican is no part of Rome, nor is a town across the border part of the city on this side.
    const isAbroad = called?.country != null && called.country !== town.country;
    if (share <= 1 && !isAbroad && (best === null || share < best.share)) best = { town, share };
  }
  return best?.town ?? called;
}
