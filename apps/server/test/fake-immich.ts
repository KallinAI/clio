import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { crc32, deflateSync } from "node:zlib";
import { z } from "zod";

/**
 * A stand-in for an Immich server, modelled on what v3.4.2 really answers. It is as strict
 * as the real one about what it is asked, so a request Immich would refuse fails here too.
 *
 * The tests start it from code. On its own it holds a few made-up photos from today and from the years before:
 *   npx tsx apps/server/test/fake-immich.ts 8796      (the key is "stand-in-key")
 */
export interface FakePhoto {
  id: string;
  name: string;
  /** The clock there: "2026-12-20T18:05:00". */
  local: string;
  /** The clock as Immich has it, for a file that does not say which timezone it is from. Null when that is the same. */
  clock: string | null;
  /** Hours ahead of London. */
  offset: number;
  spot: [number, number] | null;
  town: [string, string] | null;
  /** The make and model a camera writes into its photos. Null for a picture from a message or a download. */
  camera: [string, string] | null;
  people: { id: string; name: string; isHidden?: boolean }[];
  type: "IMAGE" | "VIDEO";
  ownerId: string;
  visibility: "timeline" | "archive" | "locked";
  isTrashed: boolean;
  /** How many bytes the file has. */
  size: number;
  /** What the real one reads in a picture, a line at a time. */
  text: string[];
}

export interface FakeAlbum {
  id: string;
  name: string;
  photoIds: string[];
}

/** What Immich may answer in place of the words in a picture: a fault, too busy, no, half of it, something else, or nothing read (any more). */
export type NoWords = 500 | 429 | 400 | 403 | "half" | "else" | "nothing";

const moment = z.iso.datetime({ offset: true });
const search = z.strictObject({
  filter: z.strictObject({
    takenAt: z.strictObject({ gte: moment.optional(), lt: moment.optional() }).optional(),
    albumIds: z.strictObject({ any: z.array(z.uuid()).min(1) }).optional(),
    type: z.strictObject({ in: z.array(z.enum(["IMAGE", "VIDEO", "AUDIO", "OTHER"])).min(1) }).optional(),
    visibility: z.strictObject({ eq: z.enum(["timeline", "archive", "hidden", "locked"]) }).optional(),
    trashedAt: z.strictObject({ eq: z.null() }).optional(),
  }),
  orderBy: z.strictObject({ field: z.enum(["fileCreatedAt", "localDateTime"]), direction: z.enum(["asc", "desc"]) }),
  size: z.number().int().min(1).max(1000),
  withExif: z.boolean().optional(),
  withPeople: z.boolean().optional(),
  cursor: z.string().min(1).optional(),
});

export const READ_ONLY = ["asset.read", "asset.view", "person.read", "user.read"];

export async function startFakeImmich(port = 0) {
  const userId = randomUUID();
  const keys = new Map<string, string[]>([["stand-in-key", READ_ONLY]]);
  const photos: FakePhoto[] = [];
  const albums: FakeAlbum[] = [];
  /** Paths asked for, with the key each came with. */
  const seen: { path: string; key: string | null }[] = [];
  const state = {
    down: false,
    garbled: false,
    /** What it says when it is asked for the words in a picture, or in this one only. */
    noWords: null as NoWords | null,
    noWordsIn: null as string | null,
    version: { major: 3, minor: 4, patch: 2 },
    userName: "Pat Tester",
  };

  const taken = (photo: FakePhoto) => new Date(Date.parse(`${photo.local}Z`) - photo.offset * 3_600_000).toISOString();
  const written = (photo: FakePhoto) => ({
    id: photo.id,
    ownerId: photo.ownerId,
    type: photo.type,
    originalFileName: photo.name,
    fileCreatedAt: taken(photo),
    localDateTime: `${photo.clock ?? photo.local}.000Z`,
    isTrashed: photo.isTrashed,
    visibility: photo.visibility,
    duration: photo.type === "VIDEO" ? 2000 : null,
    exifInfo: {
      latitude: photo.spot?.[0] ?? null,
      longitude: photo.spot?.[1] ?? null,
      city: photo.town?.[0] ?? null,
      state: photo.town?.[1] ?? null,
      country: photo.town ? "United States" : null,
      make: photo.camera?.[0] ?? null,
      model: photo.camera?.[1] ?? null,
      fileSizeInByte: photo.size,
      timeZone: `UTC${photo.offset < 0 ? "-" : "+"}${Math.abs(photo.offset)}`,
    },
    people: photo.people.map((person) => ({ birthDate: null, thumbnailPath: "", isHidden: false, ...person })),
  });

  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const url = new URL(req.url ?? "/", "http://immich");
      const key = req.headers["x-api-key"];
      const allowed = typeof key === "string" ? keys.get(key) : undefined;
      seen.push({ path: url.pathname, key: typeof key === "string" ? key : null });
      const send = (status: number, body: unknown) => {
        res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
      };
      if (state.down) return send(503, { message: "down" });
      if (state.garbled) return send(200, { surprise: true });
      if (url.pathname === "/api/server/version") return send(200, { ...state.version, prerelease: null, featureLevel: 2 });
      if (!allowed) return send(401, { message: "Invalid API key" });
      const may = (permission: string) => allowed.includes("all") || allowed.includes(permission);
      if (url.pathname === "/api/api-keys/me") return send(200, { id: randomUUID(), name: "Forget Me Not", permissions: allowed });
      if (url.pathname === "/api/users/me") {
        return may("user.read") ? send(200, { id: userId, name: state.userName, email: "pat@example.test" }) : send(403, { message: "no" });
      }
      if (req.method === "POST" && url.pathname === "/api/search/metadata") {
        if (!may("asset.read")) return send(403, { message: "no" });
        const body = search.safeParse(JSON.parse(Buffer.concat(chunks).toString("utf8") || "null"));
        if (!body.success) return send(400, { message: "Validation failed", errors: body.error.issues });
        const { filter, size, cursor } = body.data;
        const start = cursor ? Number(Buffer.from(cursor, "base64").toString("utf8")) : 0;
        const { gte, lt } = filter.takenAt ?? {};
        const within = filter.albumIds?.any.map((id) => albums.find((album) => album.id === id));
        if (within?.some((album) => !album)) return send(400, { message: "Not found or no album.read access" });
        const matching = photos
          .filter((photo) => !within || within.some((album) => album?.photoIds.includes(photo.id)))
          .filter((photo) => (!gte || taken(photo) >= new Date(gte).toISOString()) && (!lt || taken(photo) < new Date(lt).toISOString()))
          .filter((photo) => !filter.type || filter.type.in.includes(photo.type))
          .filter((photo) => photo.visibility === (filter.visibility?.eq ?? photo.visibility))
          .filter((photo) => !filter.trashedAt || !photo.isTrashed)
          .sort((a, b) => taken(a).localeCompare(taken(b)));
        const items = matching.slice(start, start + size).map(written);
        const more = matching.length > start + size;
        const nextCursor = more ? Buffer.from(String(start + size)).toString("base64") : null;
        return send(200, { albums: { items: [] }, assets: { total: items.length, count: items.length, items, facets: [], nextPage: null, nextCursor } });
      }
      if (req.method === "GET" && url.pathname === "/api/albums") {
        if (!may("album.read")) return send(403, { message: "Missing required permission: album.read", error: "Forbidden", statusCode: 403 });
        const owner = { user: { id: userId, email: "pat@example.test", name: state.userName, profileImagePath: "", avatarColor: "purple", profileChangedAt: "2026-12-22T13:12:41.891699+00:00" }, role: "owner" };
        const about = { description: "", albumThumbnailAssetId: null, createdAt: "2026-12-23T11:20:35.702Z", updatedAt: "2026-12-23T11:20:35.702Z", albumUsers: [owner], shared: false, hasSharedLink: false, isActivityEnabled: true, order: "desc" };
        return send(200, albums.map(({ id, name, photoIds }) => ({ ...about, id, albumName: name, assetCount: photoIds.length })));
      }
      const reading = /^\/api\/assets\/([0-9a-f-]{36})\/ocr$/.exec(url.pathname);
      if (req.method === "GET" && reading) {
        const photo = photos.find((other) => other.id === reading[1]);
        if (!photo || !may("asset.read")) return send(400, { message: "Not found or no asset.read access" });
        const box = { x1: 0.1, y1: 0.1, x2: 0.9, y2: 0.1, x3: 0.9, y3: 0.2, x4: 0.1, y4: 0.2, boxScore: 0.9, textScore: 0.98, isVisible: true, updateId: randomUUID(), updatedAt: "2026-12-23T11:20:35.702Z" };
        const words = photo.text.map((text) => ({ ...box, id: randomUUID(), assetId: photo.id, text }));
        const { noWords } = state;
        if (noWords === null || (state.noWordsIn !== null && state.noWordsIn !== photo.id)) return send(200, words);
        if (typeof noWords === "number") return send(noWords, { message: "No" });
        if (noWords !== "half") return send(200, noWords === "nothing" ? [] : { surprise: true });
        const whole = JSON.stringify(words);
        res.writeHead(200, { "content-type": "application/json", "content-length": Buffer.byteLength(whole) }).write(whole.slice(0, whole.length / 2), () => res.destroy());
        return;
      }
      const image = /^\/api\/assets\/([0-9a-f-]{36})\/thumbnail$/.exec(url.pathname);
      if (image) {
        const photo = photos.find((other) => other.id === image[1]);
        if (!photo || !may("asset.view")) return send(400, { message: "Not found or no asset.view access" });
        const side = url.searchParams.get("size") === "preview" ? 720 : 240;
        res.writeHead(200, { "content-type": "image/png" }).end(photo.text.length > 0 ? chat(photo.id, side, photo.text) : picture(photo.id, side));
        return;
      }
      send(404, { message: "Cannot find that" });
    });
  });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));

  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    userId,
    keys,
    seen,
    state,
    /** Adds a photo. What is left out: a photo of your own on the timeline, six hours behind London, with no location. */
    add(local: string, extra: Partial<FakePhoto> = {}): FakePhoto {
      const photo: FakePhoto = {
        id: randomUUID(),
        name: "PXL_1.jpg",
        local,
        clock: null,
        offset: -6,
        spot: null,
        town: null,
        camera: ["Google", "Pixel 9"],
        people: [],
        type: "IMAGE",
        ownerId: userId,
        visibility: "timeline",
        isTrashed: false,
        // No two are the same size, as with real ones.
        size: 2_000_000 + photos.length,
        text: [],
        ...extra,
      };
      photos.push(photo);
      return photo;
    },
    addAlbum(name: string, its: readonly FakePhoto[]): FakeAlbum {
      const album = { id: randomUUID(), name, photoIds: its.map(({ id }) => id) };
      albums.push(album);
      return album;
    },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

export type FakeImmich = Awaited<ReturnType<typeof startFakeImmich>>;

type Color = readonly [number, number, number];
const colorOf = (id: string): Color => {
  const [r = 0, g = 0, b = 0] = createHash("sha256").update(id).digest();
  return [r, g, b];
};
const WHITE: Color = [250, 250, 250];
const GRAY: Color = [205, 205, 210];

/** A plain square in a colour of the photo's own, so two photos can be told apart on screen. */
const picture = (id: string, side: number) => png(side, Array<Color[]>(side).fill(Array<Color>(side).fill(colorOf(id))));

/** A screenshot of a chat, with something said on the left or the right for each line. One with a lot of them is much longer than any screen. */
function chat(id: string, width: number, lines: readonly string[]): Buffer {
  const [tall, gap] = [Math.round(width / 6), Math.round(width / 24)];
  const empty = Array<Color>(width).fill(WHITE);
  const said = (at: number): Color[] => {
    const [from, to] = at % 2 === 0 ? [gap, width * 0.7] : [width * 0.3, width - gap];
    return empty.map((color, x) => (x >= from && x < to ? (at % 2 === 0 ? GRAY : colorOf(id)) : color));
  };
  const rows = lines.flatMap((_, at) => [...Array<Color[]>(gap).fill(empty), ...Array<Color[]>(tall).fill(said(at))]);
  return png(width, [...rows, ...Array<Color[]>(Math.max(gap, width * 2 - rows.length)).fill(empty)]);
}

function png(width: number, rows: readonly (readonly Color[])[]): Buffer {
  // Most rows are the same one over and over.
  const written = new Map<readonly Color[], Buffer>();
  const writtenAs = (row: readonly Color[]) => {
    const bytes = written.get(row) ?? Buffer.from([0, ...row.flat()]);
    written.set(row, bytes);
    return bytes;
  };
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const size = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(rows.length, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", head),
    chunk("IDAT", deflateSync(Buffer.concat(rows.map(writtenAs)))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const immich = await startFakeImmich(Number(process.argv[2] ?? 8796));
  immich.keys.set("stand-in-key", [...READ_ONLY, "album.read"]);
  const now = new Date();
  const two = (value: number) => String(value).padStart(2, "0");
  const daysAgo = (days: number) => {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days);
    return `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`;
  };
  const today = daysAgo(0);
  const here = { offset: -now.getTimezoneOffset() / 60, town: ["Austin", "Texas"] as [string, string] };
  const grandma = { id: randomUUID(), name: "Grandma" };
  const sam = { id: randomUUID(), name: "Sam" };
  const cafe: [number, number] = [30.2672, -97.7431];
  immich.add(`${today}T12:05:00`, { ...here, spot: cafe, people: [grandma] });
  immich.add(`${today}T12:20:00`, { ...here, spot: cafe, people: [grandma, sam] });
  immich.add(`${today}T13:10:00`, { ...here, spot: cafe, type: "VIDEO" });
  immich.add(`${today}T17:30:00`, { ...here, spot: [30.3005, -97.7201] });
  // Four years at home, with Riley there nearly always and Grandma now and then, and three trips.
  const riley = { id: randomUUID(), name: "Riley" };
  for (let days = 10; days < 1460; days += 5) immich.add(`${daysAgo(days)}T19:00:00`, { ...here, spot: cafe, people: days % 10 === 0 ? [riley] : [] });
  for (let days = 33; days < 1460; days += 90) immich.add(`${daysAgo(days)}T15:00:00`, { ...here, spot: [30.3005, -97.7201], people: [grandma] });
  const trips: [first: number, length: number, town: [string, string], spot: [number, number], people: FakePhoto["people"]][] = [
    [200, 4, ["Chicago", "Illinois"], [41.8781, -87.6298], [grandma, sam]],
    [700, 2, ["Denver", "Colorado"], [39.7392, -104.9903], [sam]],
    [1101, 3, ["Chicago", "Illinois"], [41.8781, -87.6298], [riley]],
  ];
  for (const [first, length, town, spot, people] of trips) {
    const taken: FakePhoto[] = [];
    for (let day = 0; day < length; day++) {
      for (const time of ["09:30", "13:00", "20:15"]) taken.push(immich.add(`${daysAgo(first - day)}T${time}:00`, { ...here, town, spot, people: time === "13:00" ? people : [] }));
    }
    // The first trip has an album, without its last evening.
    if (length === 4) immich.addAlbum("Chicago with Grandma", taken.slice(0, -1));
  }
  // A long chat about a tent and a short one, on a day without photos.
  const messages = { ...here, camera: null };
  immich.add(`${daysAgo(12)}T17:10:00`, { ...messages, name: "Screenshot_171000_Messages.jpg", text: ["5:10", "Dana", "Are we still going camping?", "Yes!!", "We can use my tent", "The orange one?", "That one. It is huge", "Perfect", "I will bring the stove", "And I the coffee", "Deal", "See you there", "Can't wait", "Me neither", "Bring socks", "Always", "Night!", "Night"] });
  immich.add(`${daysAgo(12)}T20:20:00`, { ...messages, name: "Screenshot_202000_Messages.jpg", text: ["8:20", "Theo", "haha"] });
  // A picture somebody sent, and an old one that was scanned.
  immich.add(`${daysAgo(300)}T12:00:00`, { ...here, people: [sam], camera: null });
  immich.add("1962-07-01T12:00:00", { people: [grandma], camera: ["EPSON", "Perfection V600"] });
  console.log(`stand-in Immich on ${immich.url}, with four photos from ${today} and the years before`);
}
