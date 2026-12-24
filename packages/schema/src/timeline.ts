import { z } from "zod";
import type { SeenOnDays, SeenPlace, SeenTown } from "./photoHistory.ts";

/**
 * Google's Timeline: where a phone was over the years. Nobody but the phone
 * has it any more, so it comes as the file the phone exports. It is read where
 * it is picked, and only the places you stayed at go on from there, not the
 * ways between them.
 */

/** The source of what comes in this way. */
export const TIMELINE_SOURCE = "google-timeline";

const latitude = z.number().min(-90).max(90);
const longitude = z.number().min(-180).max(180);

/** A place on the map where you stayed, however many times. */
export const timelineSpot = z.strictObject({
  /** Google's own id for the place, or else where it is. The same in every export. */
  id: z.string().min(1).max(190),
  latitude,
  longitude,
  /** Only older exports say what a place is called and its address. */
  name: z.string().min(1).max(300).nullable(),
  address: z.string().min(1).max(500).nullable(),
  /** What Google takes it for. */
  as: z.enum(["home", "work"]).nullable(),
});
export type TimelineSpot = z.infer<typeof timelineSpot>;

/**
 * The spot, by its number in the list, from when to when in seconds since 1970,
 * and how many minutes the clock there was ahead of the one in London. Null
 * when the file does not say.
 */
export const timelineVisit = z.tuple([z.number().int().min(0), z.number().int(), z.number().int(), z.number().int().min(-1080).max(1080).nullable()]);
export type TimelineVisit = z.infer<typeof timelineVisit>;

export const timeline = z
  .strictObject({ spots: z.array(timelineSpot).max(100_000), visits: z.array(timelineVisit).min(1).max(500_000) })
  .refine(({ spots, visits }) => visits.every(([spot]) => spot < spots.length), { message: "A visit to nowhere" });
export type Timeline = z.infer<typeof timeline>;

/** What you want from it. */
export const timelineChoices = z.strictObject({
  /** Nothing from before this year. */
  from: z.number().int().min(1).max(9999),
  /** Towns, by their key. */
  towns: z.array(z.string().min(1).max(300)).max(5000),
  /** Places in your log. */
  places: z.array(z.uuid().toLowerCase()).max(5000),
  /** Spots, by their id, with what you say they are. */
  spots: z.array(z.strictObject({ id: z.string().min(1).max(190), name: z.string().trim().min(1).max(300) })).max(5000),
});
export type TimelineChoices = z.infer<typeof timelineChoices>;

export const timelineLook = z.strictObject({
  timeline,
  /** The year to start with. Null for the first there is. */
  from: z.number().int().min(1).max(9999).nullable().default(null),
});

/** A spot that is no place in your log, with what may help you to know it again. */
export interface SeenSpot extends SeenOnDays {
  id: string;
  /** What the file calls it. */
  name: string | null;
  address: string | null;
  /** "Naperville, Illinois". */
  town: string | null;
  latitude: number;
  longitude: number;
  /** Google's id, for its page on Google Maps. */
  placeId: string | null;
  /** Places of yours that are right there, the nearest first, when it could be any of them or the spot next to it. */
  maybe: string[];
  usually: {
    /** The day of the week it mostly was, 0 for Sunday. Null when there is no such day. */
    weekday: number | null;
    /** When you mostly came, "18:30". */
    from: string;
    /** How long you mostly stayed. */
    minutes: number;
  };
}

export interface FoundInTimeline {
  /** How many visits there are, from the year it starts with. */
  visits: number;
  years: number[];
  from: number;
  /** Where you lived, going by the nights. Days in or around there say nothing about where you were. */
  homes: { name: string; from: number; to: number }[];
  /** Whatever is on most days first. */
  towns: SeenTown[];
  places: SeenPlace[];
  /** Spots the file has a name for. */
  named: SeenSpot[];
  /** Spots without one that you came back to. */
  unnamed: SeenSpot[];
}

// ---------------------------------------------------------------------------
// Reading the file
// ---------------------------------------------------------------------------

/**
 * Which files of a zip file say where you stayed: what a phone exports, and in a
 * download from Google the one for each month, "2019_MAY.json". Next to those
 * can be every point the phone ever passed, in one huge file, and the notes on
 * each of your photos.
 */
export const isTimelineFile = (path: string): boolean => /(?:^|\/)(?:\d{4}_\p{L}+|(?:timeline|location-history)(?:[ _-]?\(?\d+\)?)?)\.json$/iu.test(path);

/** Anything shorter is a red light or a gas station. */
const SHORTEST_S = 10 * 60;

type Json = Record<string, unknown>;
const object = (value: unknown): Json => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Json) : {});
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const words = (value: unknown, most: number): string | null => (typeof value === "string" && value.trim() ? value.trim().replace(/\s*\n\s*/g, ", ").slice(0, most) : null);
/** An iPhone writes its numbers as words. */
const number = (value: unknown): number | null => {
  const its = typeof value === "string" && value.trim() ? Number(value) : value;
  return typeof its === "number" && Number.isFinite(its) ? its : null;
};

const point = (up: number | null, across: number | null) =>
  up !== null && across !== null && Math.abs(up) <= 90 && Math.abs(across) <= 180 && !(up === 0 && across === 0) ? { latitude: up, longitude: across } : null;

/** "41.8781°, -87.6298°", "geo:41.8781,-87.6298", or either of them one level down. */
function pointIn(value: unknown): { latitude: number; longitude: number } | null {
  const text = typeof value === "string" ? value : object(value).latLng;
  if (typeof text !== "string") return null;
  const [up, across, ...rest] = text.replace(/^geo:|°/g, "").split(",");
  return rest.length > 0 ? null : point(number(up), number(across));
}

/** Ten millionths of a degree, as older exports have them. Some went over the edge of what fits. */
function pointE7(up: unknown, across: unknown) {
  const degrees = (value: unknown, most: number) => {
    const its = number(value);
    return its === null ? null : (its > most * 1e7 ? its - 2 ** 32 : its) / 1e7;
  };
  return point(degrees(up, 90), degrees(across, 180));
}

/** A moment in seconds, and how far ahead the clock there was when the text says so. "Z" says only when it was. */
function moment(text: unknown, ms?: unknown): { at: number; ahead: number | null } | null {
  const at = typeof text === "string" ? Date.parse(text) : (number(ms) ?? Number.NaN);
  if (Number.isNaN(at)) return null;
  const zone = typeof text === "string" ? /([+-])(\d{2}):?(\d{2})$/.exec(text) : null;
  return { at: Math.round(at / 1000), ahead: zone ? (zone[1] === "-" ? -1 : 1) * (Number(zone[2]) * 60 + Number(zone[3])) : null };
}

const takenFor = (type: unknown): TimelineSpot["as"] => (typeof type !== "string" ? null : /home/i.test(type) ? "home" : /work/i.test(type) ? "work" : null);

interface Stay {
  placeId: string | null;
  where: { latitude: number; longitude: number };
  name: string | null;
  address: string | null;
  as: TimelineSpot["as"];
  from: number;
  to: number;
  ahead: number | null;
}

/** An item of what a phone exports today, an Android phone or an iPhone. */
function fromPhone(item: unknown): Stay[] {
  const { visit, startTime, endTime, startTimeTimezoneUtcOffsetMinutes: offset } = object(item);
  const place = object(object(visit).topCandidate);
  const where = pointIn(place.placeLocation);
  const [from, to] = [moment(startTime), moment(endTime)];
  if (!where || !from || !to) return [];
  return [
    {
      placeId: words(place.placeId ?? place.placeID, 180),
      where,
      name: words(place.name, 300),
      address: words(place.address, 500),
      as: takenFor(place.semanticType),
      from: from.at,
      to: to.at,
      // The time itself may be written the way the clock at home has it.
      ahead: number(offset) ?? from.ahead,
    },
  ];
}

/** An item of an older export, from when Google still had it. A visit can have others in it, like the shops in a mall. */
function fromGoogle(placeVisit: unknown): Stay[] {
  const { location, duration, childVisits, centerLatE7, centerLngE7 } = object(placeVisit);
  const place = object(location);
  const its = object(duration);
  const where = pointE7(place.latitudeE7, place.longitudeE7) ?? pointE7(centerLatE7, centerLngE7);
  const [from, to] = [moment(its.startTimestamp, its.startTimestampMs), moment(its.endTimestamp, its.endTimestampMs)];
  const inside = list(childVisits).flatMap(fromGoogle);
  if (!where || !from || !to) return inside;
  return [
    { placeId: words(place.placeId, 180), where, name: words(place.name, 300), address: words(place.address, 500), as: takenFor(place.semanticType), from: from.at, to: to.at, ahead: from.ahead },
    ...inside,
  ];
}

function staysIn(file: unknown): Stay[] {
  if (Array.isArray(file)) return file.flatMap(fromPhone);
  const { semanticSegments, timelineObjects, userLocationProfile } = object(file);
  const labels = new Map(list(object(userLocationProfile).frequentPlaces).flatMap((place) => {
    const { placeId, label } = object(place);
    const as = takenFor(label);
    return typeof placeId === "string" && as ? [[placeId, as] as const] : [];
  }));
  return [
    ...list(semanticSegments).flatMap(fromPhone).map((stay) => ({ ...stay, as: stay.as ?? labels.get(stay.placeId ?? "") ?? null })),
    ...list(timelineObjects).flatMap((item) => fromGoogle(object(item).placeVisit)),
  ];
}

/** Where a place without an id is, to about ten metres. */
const idOf = ({ placeId, where }: Stay) => placeId ?? `at:${where.latitude.toFixed(4)},${where.longitude.toFixed(4)}`;

/** The places you stayed at in one or more files of an export. What is wrong with them is said in words for the page. */
export function readTimeline(texts: readonly string[]): { timeline: Timeline } | { problem: string } {
  const files = texts.flatMap((text): unknown[] => {
    try {
      return [JSON.parse(text)];
    } catch {
      return [];
    }
  });
  if (files.length === 0) return { problem: "That is no Timeline file, or only a part of one. Pick the one your phone exported, as it is." };
  const stays = files.flatMap(staysIn).filter(({ from, to }) => to - from >= SHORTEST_S);
  if (stays.length === 0) {
    return {
      problem: files.some((file) => Array.isArray(object(file).locations))
        ? "This file has only points on a map, not where you stayed. The other files of that download, in the folder “Semantic Location History”, do."
        : "There is no place in this file where you stayed. Pick the one your phone exported from Timeline.",
    };
  }

  const numbers = new Map<string, number>();
  const spots: TimelineSpot[] = [];
  const visits = new Map<string, TimelineVisit>();
  for (const stay of stays.sort((a, b) => a.from - b.from || a.to - b.to)) {
    const id = idOf(stay);
    let at = numbers.get(id);
    if (at === undefined) {
      at = spots.length;
      numbers.set(id, at);
      spots.push({ id, ...stay.where, name: null, address: null, as: null });
    }
    const spot = spots[at] as TimelineSpot;
    // Of several names the latest is the one it goes by, and once your home, it says nothing about a day.
    spot.name = stay.name ?? spot.name;
    spot.address = stay.address ?? spot.address;
    spot.as ??= stay.as;
    // The same visit can be in two files, or twice in one.
    visits.set(`${at} ${stay.from} ${stay.to}`, [at, stay.from, stay.to, stay.ahead]);
  }
  return { timeline: { spots, visits: [...visits.values()] } };
}
