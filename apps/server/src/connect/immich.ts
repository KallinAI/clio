import { IMMICH_EXTRAS, IMMICH_PERMISSIONS, isScreenshotName, type PhotoRef } from "@forget-me-not/schema";
import { z } from "zod";
import { townAt, townName } from "./cities.ts";

/**
 * Reading from an Immich server with one person's key. Built against the
 * interface description of v3.4.2; the search it uses came with v3.2.
 * Nothing here can change anything in Immich.
 */

/** Something Immich said no to, or did not say at all, in words fit to show. */
export class ImmichProblem extends Error {
  /** refused: the key is not (or no longer) good. away: no answer. unexpected: an answer that is of no use here. */
  readonly reason: "refused" | "away" | "unexpected";
  constructor(reason: ImmichProblem["reason"], message: string) {
    super(message);
    this.reason = reason;
  }
}

/** A town with what it is in. */
export interface Town {
  name: string;
  region: string | null;
  country: string | null;
}

export interface ImmichPhoto extends PhotoRef {
  /** When it was taken as the clock read there, without a timezone: "2026-12-21T18:04:11". */
  takenLocal: string;
  /** The town, like "Austin, Texas". */
  area: string | null;
  town: Town | null;
  /** Taken with a camera. Pictures from messages and downloads have lost what one writes into a photo, and say nothing about where you were. */
  isFromCamera: boolean;
  /** People recognized in it who have a name in Immich. */
  people: { id: string; name: string }[];
  /** How large the file is, to know a photo again that is on a note too. */
  byteSize: number | null;
  /** What a screenshot was taken of, where the phone put that into its name: "Messages". */
  app: string | null;
}

export interface ImmichAlbum {
  id: string;
  name: string;
  /** Which of your photos are in it. */
  photoIds: string[];
}

export interface ImmichImage {
  body: ReadableStream<Uint8Array>;
  mimeType: string;
}

export interface Immich {
  /** Checks a key before it is kept. Throws an ImmichProblem that says what is wrong with it. */
  check(key: string): Promise<{ userId: string; name: string }>;
  /**
   * Your own photos and videos from one date or some in a row, as the date was where they were taken, oldest first.
   * Screenshots are among them only when asked for: they are what you looked at, not what happened.
   */
  photosOn(key: string, userId: string, from: string, to?: string, more?: { screenshots: boolean }): Promise<ImmichPhoto[]>;
  /** What is written in a picture, a line at a time. Empty when nothing is, or Immich has not read it (yet). Anything but a whole answer is a problem, and says nothing about the picture. */
  wordsIn(key: string, photoId: string): Promise<string[]>;
  /**
   * All your photos and videos from before a moment that a camera took.
   * Takes minutes for a large library, so `onRead` is told now and then how many were looked at.
   */
  history(key: string, userId: string, before: Date, onRead: (count: number) => void): Promise<ImmichPhoto[]>;
  /** Your albums, and those shared with you, with the photos of yours in each. Null when the key does not allow that. */
  albums(key: string, userId: string): Promise<ImmichAlbum[] | null>;
  /** A small or a screen-sized version of a photo. Null when it is not there, or not yours to see. */
  image(key: string, photoId: string, size: "small" | "large"): Promise<ImmichImage | null>;
}

const ANSWER_WITHIN_MS = 10_000;
const PAGE_SIZE = 500;
/** More than anyone takes in a day. Stops a run of pages that never ends. */
const MAX_PAGES = 8;
/** The same for a whole library: a million photos. */
const MAX_HISTORY_PAGES = 2000;
/** Nobody is looking at a page that waits for these, so a busy server gets its time. */
const HISTORY_ANSWER_WITHIN_MS = 60_000;
const HOUR = 3_600_000;

const AWAY = "Immich did not answer. Your photos show up here once it does.";
const REFUSED = "Immich no longer accepts the key. Connect it again with a new one.";
const UNEXPECTED = "Immich answered in a way the app does not understand.";

const version = z.object({ major: z.number(), minor: z.number() });
const keyInfo = z.object({ permissions: z.array(z.string()) });
const me = z.object({ id: z.uuid(), name: z.string() });
const asset = z.object({
  id: z.uuid(),
  ownerId: z.string(),
  type: z.string(),
  originalFileName: z.string(),
  fileCreatedAt: z.string(),
  localDateTime: z.string(),
  isTrashed: z.boolean(),
  exifInfo: z
    .object({
      latitude: z.number().nullish(),
      longitude: z.number().nullish(),
      city: z.string().nullish(),
      state: z.string().nullish(),
      country: z.string().nullish(),
      make: z.string().nullish(),
      model: z.string().nullish(),
      fileSizeInByte: z.number().nullish(),
    })
    .nullish(),
  people: z.array(z.object({ id: z.uuid(), name: z.string(), isHidden: z.boolean().nullish() })).nullish(),
});
type Asset = z.infer<typeof asset>;
const found = z.object({ assets: z.object({ items: z.array(asset), nextCursor: z.string().nullish() }) });
const readInIt = z.array(z.object({ text: z.string(), isVisible: z.boolean().nullish() }));
const albumList = z.array(z.object({ id: z.uuid(), albumName: z.string(), assetCount: z.number() }));

/** A key that can only look. Immich names what a key may do "thing.action". */
const onlyLooks = (permission: string) => /\.(read|view|statistics)$/.test(permission);

const isScreenshot = ({ type, originalFileName }: Asset) => type !== "VIDEO" && isScreenshotName(originalFileName);

/** "Screenshot_20261221_180411_Maps.jpg", "Screenshot 2026-12-21 at 6.04.11 PM.png". */
const CLOCK_IN_NAME = /(20\d\d)[-.]?([01]\d)[-.]?([0-3]\d)(?:[ _-]|\sat\s|-at-){1,2}(\d{1,2})[-.:]?([0-5]\d)[-.:]?([0-5]\d)(?:\s?([ap])\.?m\b)?/iu;
const [MINUTE, QUARTER] = [60_000, 15 * 60_000];

/**
 * When a screenshot was taken, by the clock of the phone. Few of them say in the
 * file which timezone that was, and then Immich may be some hours off. The phone
 * wrote it into the name, too. A name that says something else altogether is of
 * a copy, or of a picture that came from another phone.
 */
function clockOf({ originalFileName, localDateTime }: Asset): string {
  const clock = localDateTime.slice(0, 19);
  const [, year, month, day, hour, minute, second, half] = CLOCK_IN_NAME.exec(originalFileName) ?? [];
  if (!year) return clock;
  const hours = half ? (Number(hour) % 12) + (half.toLowerCase() === "p" ? 12 : 0) : Number(hour);
  const written = Date.parse(`${year}-${month}-${day}T${String(hours).padStart(2, "0")}:${minute}:${second}Z`);
  const apart = Math.abs(written - Date.parse(`${clock}Z`));
  const isTimezone = apart <= 14 * HOUR && Math.min(apart % QUARTER, QUARTER - (apart % QUARTER)) <= MINUTE;
  return isTimezone ? new Date(written).toISOString().slice(0, 19) : clock;
}

/** "Screenshot_20261221_180411_Messages.jpg", and with other phones "…_com.whatsapp.jpg". */
const APP_IN_NAME = /\d_(?:[a-z\d]+\.)*(\p{L}[^_.]*)\.\w+$/u;

/** Where there is no town around it, it is somewhere in this. */
const largerOf = (exif: Asset["exifInfo"]) => (exif?.state ?? exif?.country)?.trim() || null;

/** As Immich names it from its map. */
function townOf(exif: Asset["exifInfo"]): Town | null {
  const [name, region, country] = [exif?.city, exif?.state, exif?.country].map((part) => part?.trim() || null);
  return name ? { name, region: region ?? null, country: country ?? null } : null;
}

function toPhoto(item: Asset): ImmichPhoto {
  const { latitude, longitude } = item.exifInfo ?? {};
  // Cameras without a fix write 0, 0, which is in the sea off Ghana.
  const located = typeof latitude === "number" && typeof longitude === "number" && !(latitude === 0 && longitude === 0);
  const called = townOf(item.exifInfo);
  const town = located ? townAt({ latitude, longitude }, called) : null;
  const near = town ?? called;
  const photo: ImmichPhoto = {
    id: item.id.toLowerCase(),
    kind: item.type === "VIDEO" ? "video" : "photo",
    takenAt: new Date(item.fileCreatedAt).toISOString(),
    takenLocal: item.localDateTime.slice(0, 19),
    latitude: located ? latitude : null,
    longitude: located ? longitude : null,
    area: near ? townName(near) : largerOf(item.exifInfo),
    town,
    isFromCamera: Boolean(located || item.exifInfo?.make?.trim() || item.exifInfo?.model?.trim()),
    people: (item.people ?? [])
      .filter((person) => !person.isHidden && person.name.trim() !== "")
      .map((person) => ({ id: person.id.toLowerCase(), name: person.name.trim() })),
    byteSize: item.exifInfo?.fileSizeInByte ?? null,
    app: null,
  };
  // Whoever is in one was not there with you, and where the phone was says nothing about what is on it.
  if (!isScreenshot(item)) return photo;
  return { ...photo, kind: "screenshot", takenLocal: clockOf(item), latitude: null, longitude: null, area: null, town: null, people: [], app: APP_IN_NAME.exec(item.originalFileName)?.[1] ?? null };
}

/** What Immich says, or this when it says something nobody expected. That it cannot be reached is a problem all the same. */
async function orElse<T>(answer: Promise<T>, other: T): Promise<T> {
  try {
    return await answer;
  } catch (problem) {
    if (problem instanceof ImmichProblem && problem.reason === "unexpected") return other;
    throw problem;
  }
}

export function createImmich(address: string): Immich {
  const base = `${address.replace(/\/+$/, "").replace(/\/api$/, "")}/api`;

  async function ask(key: string | null, method: "GET" | "POST", path: string, body?: unknown, within = ANSWER_WITHIN_MS): Promise<Response> {
    try {
      return await fetch(`${base}${path}`, {
        method,
        headers: {
          ...(key === null ? {} : { "x-api-key": key }),
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        // Immich has no reason to send the key anywhere else.
        redirect: "error",
        signal: AbortSignal.timeout(within),
      });
    } catch {
      throw new ImmichProblem("away", AWAY);
    }
  }

  async function read<T>(shape: z.ZodType<T>, response: Response): Promise<T> {
    if (response.status === 401 || response.status === 403) throw new ImmichProblem("refused", REFUSED);
    if (response.status >= 500) throw new ImmichProblem("away", AWAY);
    const parsed = shape.safeParse(response.ok ? await response.json().catch(() => null) : null);
    if (!parsed.success) {
      // Which request and which field, never what was in it.
      const where = response.ok ? parsed.error.issues[0]?.path.join(".") : `status ${response.status}`;
      console.error(`Immich: unexpected answer to ${new URL(response.url).pathname} (${where})`);
      throw new ImmichProblem("unexpected", UNEXPECTED);
    }
    return parsed.data;
  }

  /** Your own photos and videos from a stretch of time or an album, oldest first, a page at a time. */
  async function* timeline(key: string, userId: string, which: { takenAt: { gte?: string; lt: string } } | { albumIds: { any: string[] } }, { most, within }: { most: number; within: number }) {
    const filter = {
      ...which,
      type: { in: ["IMAGE", "VIDEO"] },
      // What you see on Immich's own timeline: nothing archived, hidden or locked, and nothing thrown away.
      visibility: { eq: "timeline" },
      trashedAt: { eq: null },
    };
    let cursor: string | null | undefined;
    for (let page = 0; page < most; page++) {
      // Of an album it only matters which photos are in it.
      const more = "takenAt" in which ? { withExif: true, withPeople: true } : {};
      const body = { filter, orderBy: { field: "fileCreatedAt", direction: "asc" }, size: PAGE_SIZE, ...more, ...(cursor ? { cursor } : {}) };
      const { assets } = await read(found, await ask(key, "POST", "/search/metadata", body, within));
      yield {
        count: assets.items.length,
        // A partner's shared photos come along in a search, and say nothing about where you were.
        items: assets.items.filter((item) => item.ownerId === userId && !item.isTrashed),
      };
      cursor = assets.nextCursor;
      if (!cursor) return;
    }
  }

  return {
    async check(key) {
      // A key has no spaces or line breaks in it. Anything else cannot even be sent.
      if (!/^[\x21-\x7e]+$/.test(key)) throw new ImmichProblem("refused", "That does not look like an Immich key.");
      const { major, minor } = await read(version, await ask(null, "GET", "/server/version"));
      if (major < 3 || (major === 3 && minor < 2)) {
        throw new ImmichProblem("unexpected", `That Immich server is version ${major}.${minor}. Forget Me Not needs 3.2 or newer.`);
      }
      const answer = await ask(key, "GET", "/api-keys/me");
      if (answer.status === 401) throw new ImmichProblem("refused", "Immich did not accept that key. Check that you copied all of it.");
      const { permissions } = await read(keyInfo, answer);
      if (permissions.includes("all") || !permissions.every(onlyLooks)) {
        throw new ImmichProblem(
          "refused",
          `That key can also change things in Immich. Make one that only has ${listed([...IMMICH_PERMISSIONS, ...IMMICH_EXTRAS])}.`,
        );
      }
      const missing = IMMICH_PERMISSIONS.filter((permission) => !permissions.includes(permission));
      if (missing.length > 0) throw new ImmichProblem("refused", `That key is missing ${listed(missing)}. Make one with ${listed([...IMMICH_PERMISSIONS, ...IMMICH_EXTRAS])}.`);
      const { id, name } = await read(me, await ask(key, "GET", "/users/me"));
      return { userId: id, name };
    },

    async photosOn(key, userId, from, to = from, { screenshots } = { screenshots: false }) {
      // Immich searches by the moment a photo was taken. Somewhere on earth a date begins 14 hours
      // before it does in London, and somewhere it ends 12 hours after. The rest is sorted out below.
      const [first, last] = [Date.parse(`${from}T00:00:00Z`), Date.parse(`${to}T00:00:00Z`)];
      const takenAt = { gte: new Date(first - 14 * HOUR).toISOString(), lt: new Date(last + 36 * HOUR).toISOString() };
      const most = MAX_PAGES * ((last - first) / (24 * HOUR) + 1);
      const photos: ImmichPhoto[] = [];
      for await (const { items } of timeline(key, userId, { takenAt }, { most, within: ANSWER_WITHIN_MS })) {
        const its = items.filter((item) => screenshots || !isScreenshot(item)).map(toPhoto);
        photos.push(...its.filter(({ takenLocal }) => takenLocal.slice(0, 10) >= from && takenLocal.slice(0, 10) <= to));
      }
      return photos;
    },

    async wordsIn(key, photoId) {
      const answer = await ask(key, "GET", `/assets/${photoId}/ocr`);
      // This Immich cannot read pictures at all.
      if (answer.status === 404) {
        await answer.body?.cancel();
        return [];
      }
      return (await read(readInIt, answer)).filter(({ isVisible }) => isVisible !== false).map(({ text }) => text);
    },

    async history(key, userId, before, onRead) {
      // By id, because a photo that arrives meanwhile can move another onto the next page.
      const photos = new Map<string, ImmichPhoto>();
      let count = 0;
      for await (const page of timeline(key, userId, { takenAt: { lt: before.toISOString() } }, { most: MAX_HISTORY_PAGES, within: HISTORY_ANSWER_WITHIN_MS })) {
        for (const item of page.items) {
          const photo = toPhoto(item);
          if (photo.isFromCamera && photo.kind !== "screenshot") photos.set(photo.id, photo);
        }
        count += page.count;
        onRead(count);
      }
      return [...photos.values()];
    },

    async albums(key, userId) {
      const answer = await ask(key, "GET", "/albums", undefined, HISTORY_ANSWER_WITHIN_MS);
      if (answer.status === 403) {
        await answer.body?.cancel();
        return null;
      }
      const photosIn = async (id: string) => {
        const photoIds: string[] = [];
        for await (const { items } of timeline(key, userId, { albumIds: { any: [id] } }, { most: MAX_HISTORY_PAGES, within: HISTORY_ANSWER_WITHIN_MS })) photoIds.push(...items.filter((item) => !isScreenshot(item)).map((item) => item.id.toLowerCase()));
        return photoIds;
      };
      const albums: ImmichAlbum[] = [];
      for (const { id, albumName, assetCount } of await orElse(read(albumList, answer), [])) {
        if (assetCount === 0 || albumName.trim() === "") continue;
        // One that was deleted a moment ago, or is not shared with you any more, has nothing in it.
        const photoIds = await orElse(photosIn(id), []);
        if (photoIds.length > 0) albums.push({ id: id.toLowerCase(), name: albumName.trim(), photoIds });
      }
      return albums;
    },

    async image(key, photoId, size) {
      const response = await ask(key, "GET", `/assets/${photoId}/thumbnail?size=${size === "small" ? "thumbnail" : "preview"}`);
      if (response.ok && response.body) {
        const mimeType = response.headers.get("content-type")?.split(";")[0]?.trim() ?? "";
        // Pictures only, and not the one kind that can carry a script.
        if (/^image\/(?!svg)[a-z0-9.+-]+$/i.test(mimeType)) return { body: response.body, mimeType };
      }
      await response.body?.cancel();
      if (response.status === 401) throw new ImmichProblem("refused", REFUSED);
      if (response.status >= 500) throw new ImmichProblem("away", AWAY);
      return null;
    },
  };
}

function listed(names: readonly string[]): string {
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}
