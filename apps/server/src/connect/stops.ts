import type { ImmichPhoto } from "./immich.ts";

/**
 * Turns a day's photos into stops: photos taken at one place around one time,
 * like "four photos here between 6 and 8 pm".
 */
export interface Stop {
  /** Never empty, oldest first. */
  photos: ImmichPhoto[];
  /** The middle of where they were taken. Null when none of them says where. */
  center: Point | null;
}

export interface Point {
  latitude: number;
  longitude: number;
}

/** Photos within this distance of a stop's middle are at the same place. Wide enough for a poor fix indoors. */
export const SAME_SPOT_M = 250;
/** Back at the same place after longer than this, it is another stop. */
const SAME_STAY_MS = 3 * 3_600_000;
/** How long a photo that does not say where it was taken still belongs with the ones around it. */
const SAME_MOMENT_MS = 45 * 60_000;

const EARTH_M = 6_371_000;
const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** Metres between two points on earth. */
export function distance(a: Point, b: Point): number {
  const dLat = radians(b.latitude - a.latitude);
  const dLng = radians(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function pointOf(photo: { latitude: number | null; longitude: number | null }): Point | null {
  return photo.latitude !== null && photo.longitude !== null ? { latitude: photo.latitude, longitude: photo.longitude } : null;
}

/**
 * The middle of some points that lie close together. Longitudes are taken as
 * steps from the first one, so a spot on the line where the date changes does
 * not end up on the other side of the world.
 */
export function middle(points: readonly Point[]): Point | null {
  const first = points[0];
  if (!first) return null;
  const step = (longitude: number) => ((longitude - first.longitude + 540) % 360) - 180;
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const longitude = first.longitude + mean(points.map((point) => step(point.longitude)));
  return {
    latitude: mean(points.map((point) => point.latitude)),
    longitude: ((longitude + 540) % 360) - 180,
  };
}

/** `photos` in the order they were taken. After a break longer than `stayMs`, one at the same place is another stop. */
export function groupStops(photos: readonly ImmichPhoto[], stayMs: number = SAME_STAY_MS): Stop[] {
  const stops: Stop[] = [];
  for (const photo of photos) {
    const stop = stops.at(-1);
    const last = stop?.photos.at(-1);
    const here = pointOf(photo);
    if (stop && last) {
      const since = Date.parse(photo.takenAt) - Date.parse(last.takenAt);
      const together =
        here && stop.center ? since <= stayMs && distance(here, stop.center) <= SAME_SPOT_M : since <= Math.min(stayMs, SAME_MOMENT_MS);
      if (together) {
        stop.photos.push(photo);
        stop.center = middle(stop.photos.map(pointOf).filter((point) => point !== null));
        continue;
      }
    }
    stops.push({ photos: [photo], center: here });
  }
  return stops;
}

/** What there is most of, and of two that are even the first one. */
export function mostCommon(values: readonly (string | null)[]): string | null {
  const counts = new Map<string, number>();
  for (const value of values) if (value !== null) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}
