import { IMMICH_PERMISSIONS, type PhotoRef } from "@clio/schema";
import { z } from "zod";

/**
 * Reading from an Immich server with one person's key. Built against the
 * interface description of v3.4.2; the search it uses came with v3.2.
 * Nothing here can change anything in Immich.
 */

/** Something Immich said no to, or did not say at all, in words fit to show. */
export class ImmichProblem extends Error {
  /** refused: the key is not (or no longer) good. away: no answer. unexpected: an answer Clio cannot use. */
  readonly reason: "refused" | "away" | "unexpected";
  constructor(reason: ImmichProblem["reason"], message: string) {
    super(message);
    this.reason = reason;
  }
}

export interface ImmichPhoto extends PhotoRef {
  /** When it was taken as the clock read there, without a timezone: "2026-12-21T18:04:11". */
  takenLocal: string;
  /** The town, like "Austin, Texas". */
  area: string | null;
  /** People recognized in it who have a name in Immich. */
  people: { id: string; name: string }[];
}

export interface ImmichImage {
  body: ReadableStream<Uint8Array>;
  mimeType: string;
}

export interface Immich {
  /** Checks a key before it is kept. Throws an ImmichProblem that says what is wrong with it. */
  check(key: string): Promise<{ userId: string; name: string }>;
  /** Your own photos and videos from one date, as the date was where they were taken, oldest first. */
  photosOn(key: string, userId: string, date: string): Promise<ImmichPhoto[]>;
  /** A small or a screen-sized version of a photo. Null when it is not there, or not yours to see. */
  image(key: string, photoId: string, size: "small" | "large"): Promise<ImmichImage | null>;
}

const ANSWER_WITHIN_MS = 10_000;
const PAGE_SIZE = 500;
/** More than anyone takes in a day. Stops a run of pages that never ends. */
const MAX_PAGES = 8;
const HOUR = 3_600_000;

const AWAY = "Immich did not answer. Your photos show up here once it does.";
const REFUSED = "Immich no longer accepts the key. Connect it again with a new one.";
const UNEXPECTED = "Immich answered in a way Clio does not understand.";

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
    })
    .nullish(),
  people: z.array(z.object({ id: z.uuid(), name: z.string(), isHidden: z.boolean().nullish() })).nullish(),
});
const found = z.object({ assets: z.object({ items: z.array(asset), nextCursor: z.string().nullish() }) });

/** A key that can only look. Immich names what a key may do "thing.action". */
const onlyLooks = (permission: string) => /\.(read|view|statistics)$/.test(permission);

function areaOf(exif: z.infer<typeof asset>["exifInfo"]): string | null {
  const parts = [exif?.city, exif?.state ?? exif?.country].map((part) => part?.trim()).filter((part) => part);
  return parts.length > 0 ? [...new Set(parts)].join(", ") : null;
}

function toPhoto(item: z.infer<typeof asset>): ImmichPhoto {
  const { latitude, longitude } = item.exifInfo ?? {};
  // Cameras without a fix write 0, 0, which is in the sea off Ghana.
  const located = typeof latitude === "number" && typeof longitude === "number" && !(latitude === 0 && longitude === 0);
  return {
    id: item.id.toLowerCase(),
    kind: item.type === "VIDEO" ? "video" : "photo",
    takenAt: new Date(item.fileCreatedAt).toISOString(),
    takenLocal: item.localDateTime.slice(0, 19),
    latitude: located ? latitude : null,
    longitude: located ? longitude : null,
    area: areaOf(item.exifInfo),
    people: (item.people ?? [])
      .filter((person) => !person.isHidden && person.name.trim() !== "")
      .map((person) => ({ id: person.id.toLowerCase(), name: person.name.trim() })),
  };
}

export function createImmich(address: string): Immich {
  const base = `${address.replace(/\/+$/, "").replace(/\/api$/, "")}/api`;

  async function ask(key: string | null, method: "GET" | "POST", path: string, body?: unknown): Promise<Response> {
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
        signal: AbortSignal.timeout(ANSWER_WITHIN_MS),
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

  return {
    async check(key) {
      // A key has no spaces or line breaks in it. Anything else cannot even be sent.
      if (!/^[\x21-\x7e]+$/.test(key)) throw new ImmichProblem("refused", "That does not look like an Immich key.");
      const { major, minor } = await read(version, await ask(null, "GET", "/server/version"));
      if (major < 3 || (major === 3 && minor < 2)) {
        throw new ImmichProblem("unexpected", `That Immich server is version ${major}.${minor}. Clio needs 3.2 or newer.`);
      }
      const answer = await ask(key, "GET", "/api-keys/me");
      if (answer.status === 401) throw new ImmichProblem("refused", "Immich did not accept that key. Check that you copied all of it.");
      const { permissions } = await read(keyInfo, answer);
      if (permissions.includes("all") || !permissions.every(onlyLooks)) {
        throw new ImmichProblem(
          "refused",
          `That key can also change things in Immich. Make one that only has ${listed(IMMICH_PERMISSIONS)}.`,
        );
      }
      const missing = IMMICH_PERMISSIONS.filter((permission) => !permissions.includes(permission));
      if (missing.length > 0) throw new ImmichProblem("refused", `That key is missing ${listed(missing)}. Make one with ${listed(IMMICH_PERMISSIONS)}.`);
      const { id, name } = await read(me, await ask(key, "GET", "/users/me"));
      return { userId: id, name };
    },

    async photosOn(key, userId, date) {
      // Immich searches by the moment a photo was taken. Somewhere on earth this date begins 14 hours
      // before it does in London, and somewhere it ends 12 hours after. The rest is sorted out below.
      const midnight = Date.parse(`${date}T00:00:00Z`);
      const filter = {
        takenAt: { gte: new Date(midnight - 14 * HOUR).toISOString(), lt: new Date(midnight + 36 * HOUR).toISOString() },
        type: { in: ["IMAGE", "VIDEO"] },
        // What you see on Immich's own timeline: nothing archived, hidden or locked, and nothing thrown away.
        visibility: { eq: "timeline" },
        trashedAt: { eq: null },
      };
      const photos: ImmichPhoto[] = [];
      let cursor: string | null | undefined;
      for (let page = 0; page < MAX_PAGES; page++) {
        const response = await ask(key, "POST", "/search/metadata", {
          filter,
          orderBy: { field: "fileCreatedAt", direction: "asc" },
          size: PAGE_SIZE,
          withExif: true,
          withPeople: true,
          ...(cursor ? { cursor } : {}),
        });
        const { assets } = await read(found, response);
        for (const item of assets.items) {
          // A partner's shared photos come along in a search, and say nothing about where you were.
          if (item.ownerId !== userId || item.isTrashed) continue;
          if (item.localDateTime.slice(0, 10) !== date) continue;
          // Something you looked at on the phone, not something that happened.
          if (/^screenshot/i.test(item.originalFileName)) continue;
          photos.push(toPhoto(item));
        }
        cursor = assets.nextCursor;
        if (!cursor) break;
      }
      return photos;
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
