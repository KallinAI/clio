import { randomUUID } from "node:crypto";
import type { ConnectionsDTO, DayDTO, DayPhotosDTO, EntryDTO, EntrySave, StopDTO, ThingDTO } from "@forget-me-not/schema";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { distance, groupStops, middle } from "../src/connect/stops.ts";
import { createVault } from "../src/secrets.ts";
import { createUser } from "../src/users.ts";
import { type FakeImmich, type FakePhoto, READ_ONLY, startFakeImmich } from "./fake-immich.ts";
import { BASE_URL, createTestContext, type TestContext } from "./helpers.ts";

const OWNER = "owner@example.com";
const OTHER = "other@example.com";
const KEY = "stand-in-key";
const JOES: [number, number] = [30.2672, -97.7431];
const HOME: [number, number] = [30.3005, -97.7201];
const AUSTIN: [string, string] = ["Austin", "Texas"];
/** So many metres north of a spot. */
const north = ([lat, lng]: [number, number], metres: number): [number, number] => [lat + metres / 111_195, lng];

let immich: FakeImmich;
let ctx: TestContext;
let cookie: string;
let otherCookie: string;

beforeAll(async () => {
  immich = await startFakeImmich();
  ctx = await createTestContext({ IMMICH_URL: immich.url });
  await createUser(ctx.db, { email: OWNER, name: "Owner" });
  await createUser(ctx.db, { email: OTHER, name: "Other" });
  cookie = await ctx.login(OWNER);
  otherCookie = await ctx.login(OTHER);
});

afterAll(async () => {
  await ctx.cleanup();
  await immich.close();
});

function send(method: string, path: string, body?: unknown, as: string | null = cookie, on = ctx) {
  return on.app.request(path, {
    method,
    headers: { "content-type": "application/json", origin: BASE_URL, ...(as ? { cookie: as } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function read<T>(path: string, as = cookie): Promise<T> {
  const res = await ctx.get(path, { cookie: as });
  expect(res.status).toBe(200);
  return (await res.json()) as T;
}

const connect = (key = KEY, as = cookie) => send("PUT", "/api/connections/immich", { key }, as);
const photosOn = (date: string, as = cookie) => read<DayPhotosDTO>(`/api/days/${date}/photos`, as);
const things = () => read<ThingDTO[]>("/api/things");
const named = async (name: string) => (await things()).find((thing) => thing.name === name);

async function save(entry: Partial<EntrySave> & { date: string }, id: string = randomUUID()) {
  const res = await send("PUT", `/api/entries/${id}`, { title: "Something", ...entry });
  const body = (await res.json()) as EntryDTO & { error?: string };
  return { status: res.status, entry: body, error: body.error };
}

/** Makes a person or a place the only way there is: with an entry that names it. */
async function make(kind: "person" | "place", name: string, extra: Partial<EntrySave> = {}, data?: Record<string, unknown>) {
  const id = randomUUID();
  const link = kind === "person" ? { thingId: id, role: "mentioned" as const } : { thingId: id, role: "at" as const };
  const saved = await save({ date: "2020-01-01", links: [link], newThings: [{ id, kind, name, data }], ...extra });
  expect(saved.error).toBeUndefined();
  return id;
}

const only = (day: DayPhotosDTO): StopDTO => {
  expect(day.stops).toHaveLength(1);
  return day.stops[0] as StopDTO;
};

describe("keys", () => {
  it("are locked, and open only for the account they were locked for", () => {
    const vault = createVault("a".repeat(40));
    const sealed = vault.seal("my key", "immich:one");
    expect(sealed).not.toContain("my key");
    expect(vault.seal("my key", "immich:one")).not.toBe(sealed);
    expect(vault.open(sealed, "immich:one")).toBe("my key");
    expect(vault.open(sealed, "immich:two")).toBeNull();
    expect(createVault("b".repeat(40)).open(sealed, "immich:one")).toBeNull();
    expect(vault.open(`${sealed.slice(0, -2)}AA`, "immich:one")).toBeNull();
    expect(vault.open("nonsense", "immich:one")).toBeNull();
  });
});

describe("connecting Immich", () => {
  it("needs a login", async () => {
    for (const [method, path] of [
      ["GET", "/api/connections"],
      ["PUT", "/api/connections/immich"],
      ["DELETE", "/api/connections/immich"],
      ["GET", "/api/days/2026-12-20/photos"],
      ["GET", `/api/photos/${randomUUID()}/image`],
      ["PUT", `/api/photo-people/${randomUUID()}`],
    ] as const) {
      expect((await send(method, path, method === "PUT" ? {} : undefined, null)).status, path).toBe(401);
    }
  });

  it("is off until a key is given, and the day says so without asking Immich anything", async () => {
    const before = immich.seen.length;
    expect(await read<ConnectionsDTO>("/api/connections")).toEqual({ immich: { available: true, connected: false, name: null, people: [] }, calendars: [] });
    expect(await photosOn("2026-12-20")).toEqual({ state: "off", problem: null, stops: [] });
    expect((await ctx.get(`/api/photos/${randomUUID()}/image`, { cookie })).status).toBe(404);
    expect(immich.seen.length).toBe(before);
  });

  it("turns away a key that is wrong, that can do too little, or that can do more than look", async () => {
    immich.keys.set("too-little", ["asset.read", "user.read"]);
    immich.keys.set("everything", ["all"]);
    immich.keys.set("can-delete", [...READ_ONLY, "asset.delete"]);
    const problem = async (key: string) => {
      const res = await connect(key);
      expect(res.status, key).toBe(400);
      return ((await res.json()) as { error: string }).error;
    };
    expect(await problem("nobody's")).toMatch(/did not accept that key/);
    expect(await problem("too-little")).toMatch(/missing asset\.view and person\.read/);
    expect(await problem("everything")).toMatch(/can also change things/);
    expect(await problem("can-delete")).toMatch(/can also change things/);
    expect(await problem("two words")).toMatch(/does not look like/);
    expect(await problem(" ")).toMatch(/Paste the key/);
    expect((await read<ConnectionsDTO>("/api/connections")).immich.connected).toBe(false);
  });

  it("says when Immich is too old or not answering, and keeps nothing", async () => {
    immich.state.version = { major: 3, minor: 1, patch: 0 };
    expect(((await (await connect()).json()) as { error: string }).error).toMatch(/version 3\.1\. Forget Me Not needs 3\.2/);
    immich.state.version = { major: 3, minor: 4, patch: 2 };
    immich.state.down = true;
    const res = await connect();
    expect(res.status).toBe(502);
    expect(((await res.json()) as { error: string }).error).toMatch(/did not answer/);
    immich.state.down = false;
    expect((await read<ConnectionsDTO>("/api/connections")).immich.connected).toBe(false);
  });

  it("keeps a good key locked, and never sends it back", async () => {
    const res = await connect(` ${KEY}\n`);
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(JSON.parse(body)).toEqual({ immich: { available: true, connected: true, name: "Pat Tester", people: [] }, calendars: [] });
    expect(body).not.toContain(KEY);
    const rows = await ctx.pool.query("select * from connector_accounts");
    expect(rows.rows).toHaveLength(1);
    expect(JSON.stringify(rows.rows)).not.toContain(KEY);
  });

  it("works without an Immich address: nothing to connect, nothing broken", async () => {
    const plain = await createTestContext();
    try {
      await createUser(plain.db, { email: OWNER, name: "Owner" });
      const own = await plain.login(OWNER);
      const shown = (await (await plain.get("/api/connections", { cookie: own })).json()) as ConnectionsDTO;
      expect(shown.immich).toEqual({ available: false, connected: false, name: null, people: [] });
      expect((await send("PUT", "/api/connections/immich", { key: KEY }, own, plain)).status).toBe(409);
      const day = (await (await plain.get("/api/days/2026-12-20/photos", { cookie: own })).json()) as DayPhotosDTO;
      expect(day.state).toBe("off");
    } finally {
      await plain.cleanup();
    }
  });
});

describe("a day's photos", () => {
  it("are grouped into stops by place and time, with the town and who is in them", async () => {
    const day = "2026-12-20";
    const grandma = { id: randomUUID(), name: "Grandma" };
    const priya = { id: randomUUID(), name: "Priya" };
    const at = { spot: JOES, town: AUSTIN };
    const first = immich.add(`${day}T18:05:00`, { ...at, people: [priya, { id: randomUUID(), name: "Hidden", isHidden: true }] });
    immich.add(`${day}T18:40:00`, { ...at, spot: north(JOES, 60), people: [grandma, { id: randomUUID(), name: "" }] });
    immich.add(`${day}T19:50:00`, { ...at, spot: north(JOES, -40), type: "VIDEO", people: [grandma, { id: randomUUID(), name: "Pat" }] });
    immich.add(`${day}T19:55:00`);
    immich.add(`${day}T21:30:00`, { spot: HOME, town: AUSTIN });

    const found = await photosOn(day);
    expect(found.state).toBe("ready");
    expect(found.stops.map((stop) => [stop.from.slice(11, 16), stop.to.slice(11, 16), stop.photos.length, stop.area])).toEqual([
      ["18:05", "19:55", 4, "Austin, Texas"],
      ["21:30", "21:30", 1, "Austin, Texas"],
    ]);
    const dinner = found.stops[0] as StopDTO;
    expect(dinner.id).toBe(first.id);
    expect(dinner.photos.map((photo) => photo.kind)).toEqual(["photo", "photo", "video", "photo"]);
    expect(dinner.photos[0]).toEqual({ id: first.id, kind: "photo", takenAt: "2026-12-21T00:05:00.000Z", latitude: JOES[0], longitude: JOES[1] });
    // Whoever is in most photos first. Nobody hidden, nobody without a name, and not yourself (the account is Pat Tester's).
    expect(dinner.people).toEqual([
      { immichId: grandma.id, name: "Grandma", person: null, candidates: [] },
      { immichId: priya.id, name: "Priya", person: null, candidates: [] },
    ]);
  });

  it("are your own, from the date where they were taken, and only what your timeline shows", async () => {
    const day = "2026-11-10";
    const kept = [
      immich.add(`${day}T09:00:00`, { offset: 9, name: "tokyo.jpg" }),
      immich.add(`${day}T00:00:00`, { offset: 14, name: "first-on-earth.jpg" }),
      immich.add(`${day}T23:59:59`, { offset: -12, name: "last-on-earth.jpg" }),
    ];
    immich.add("2026-11-09T23:59:00", {});
    immich.add("2026-11-11T00:01:00", {});
    immich.add(`${day}T12:00:00`, { ownerId: randomUUID(), name: "a-partners.jpg" });
    immich.add(`${day}T12:01:00`, { isTrashed: true });
    immich.add(`${day}T12:02:00`, { visibility: "archive" });
    const ids = (await photosOn(day)).stops.flatMap((stop) => stop.photos.map((photo) => photo.id));
    expect(ids.sort()).toEqual(kept.map((photo) => photo.id).sort());
  });

  it("are apart from its screenshots, which say nothing about who was there or where", async () => {
    const day = "2026-11-12";
    const at = { spot: JOES, town: AUSTIN, people: [{ id: randomUUID(), name: "Grandma" }] };
    const [lunch, map, chat, cake] = [
      immich.add(`${day}T12:00:00`, at),
      immich.add(`${day}T12:04:00`, { ...at, name: "Screenshot_20261112_120400_Maps.jpg" }),
      immich.add(`${day}T12:05:00`, { name: "Screen Shot 2026-11-12 at 12.05.00.png", camera: null }),
      immich.add(`${day}T12:30:00`, at),
    ];
    const its = (photos: FakePhoto[], kind: string) => photos.map(({ id }) => expect.objectContaining({ id, kind }));
    const { stops } = await photosOn(day);
    expect(stops).toMatchObject([
      { photos: its([lunch, cake], "photo"), area: "Austin, Texas", people: [{ name: "Grandma" }] },
      { photos: its([map, chat], "screenshot"), area: null, people: [], places: [], usedIn: [] },
    ]);
    // One of them goes on an entry like a photo.
    const { status, entry } = await save({ date: day, title: "How to get there", photos: stops[1]?.photos.slice(0, 1) });
    expect(status).toBe(201);
    expect(entry.sources.photos).toEqual([{ id: map.id, kind: "screenshot", takenAt: "2026-11-12T18:04:00.000Z", latitude: null, longitude: null }]);
    expect((await photosOn(day)).stops.map(({ usedIn }) => usedIn.map(({ id }) => id))).toEqual([[], [entry.id]]);
    await send("DELETE", `/api/entries/${entry.id}`);
  });

  it("are all there on a day with more than one page of them", async () => {
    const day = "2026-10-03";
    for (let i = 0; i < 620; i++) immich.add(`${day}T10:${String(Math.floor(i / 60)).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}`, { spot: HOME });
    expect(only(await photosOn(day)).photos).toHaveLength(620);
  });

  it("belong to the account whose key it is", async () => {
    expect((await photosOn("2026-12-20", otherCookie)).state).toBe("off");
    expect((await read<ConnectionsDTO>("/api/connections", otherCookie)).immich.connected).toBe(false);
  });

  it("are missed, not fatal, when Immich is away, answers oddly or drops the key", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    immich.state.down = true;
    expect(await photosOn("2026-12-20")).toMatchObject({ state: "problem", problem: expect.stringMatching(/did not answer/), stops: [] });
    expect((await read<DayDTO>("/api/days/2026-12-20")).date).toBe("2026-12-20");
    immich.state.down = false;
    immich.state.garbled = true;
    expect(await photosOn("2026-12-20")).toMatchObject({ state: "problem", problem: expect.stringMatching(/does not understand/) });
    immich.state.garbled = false;
    expect(quiet.mock.calls.flat().join(" ")).not.toContain(KEY);
    quiet.mockRestore();
    immich.keys.delete(KEY);
    expect(await photosOn("2026-12-20")).toMatchObject({ state: "problem", problem: expect.stringMatching(/no longer accepts the key/) });
    immich.keys.set(KEY, READ_ONLY);
    expect((await photosOn("2026-12-20")).state).toBe("ready");
  });
});

describe("a photo's picture", () => {
  it("comes through the server, for its owner only, and never as a page", async () => {
    const photo = immich.add("2026-09-01T10:00:00");
    const small = await ctx.get(`/api/photos/${photo.id}/image`, { cookie });
    expect(small.status).toBe(200);
    expect(small.headers.get("content-type")).toBe("image/png");
    expect(small.headers.get("cache-control")).toMatch(/^private/);
    expect(small.headers.get("content-security-policy")).toMatch(/sandbox/);
    const large = await ctx.get(`/api/photos/${photo.id}/image?size=large`, { cookie });
    expect((await large.arrayBuffer()).byteLength).toBeGreaterThan((await small.arrayBuffer()).byteLength);
    expect((await ctx.get(`/api/photos/${randomUUID()}/image`, { cookie })).status).toBe(404);
    expect((await ctx.get("/api/photos/..%2Fusers/image", { cookie })).status).toBe(400);
    expect((await ctx.get(`/api/photos/${photo.id}/image`, { cookie: otherCookie })).status).toBe(404);
  });
});

describe("an entry made from photos", () => {
  const day = "2026-08-14";

  it("remembers them, shows them in order, and the stop says where it was used", async () => {
    const later = immich.add(`${day}T18:30:00`, { spot: JOES });
    const earlier = immich.add(`${day}T18:00:00`, { spot: JOES });
    const stop = only(await photosOn(day));
    const { status, entry } = await save({ date: day, title: "Dinner", photos: [...stop.photos].reverse() });
    expect(status).toBe(201);
    expect(entry.sources.photos.map((photo) => photo.id)).toEqual([earlier.id, later.id]);
    expect(only(await photosOn(day)).usedIn).toEqual([{ id: entry.id, title: "Dinner", date: day }]);

    // Saving the same again changes nothing. Taking one out takes only that one out.
    const again = await save({ date: day, title: "Dinner", photos: stop.photos }, entry.id);
    expect(again.entry.sources.photos).toHaveLength(2);
    const fewer = await save({ date: day, title: "Dinner", photos: stop.photos.slice(0, 1) }, entry.id);
    expect(fewer.entry.sources.photos.map((photo) => photo.id)).toEqual([earlier.id]);
    // The entry still has it with Immich gone.
    immich.state.down = true;
    const shown = (await read<DayDTO>(`/api/days/${day}`)).entries.find((other) => other.id === entry.id);
    immich.state.down = false;
    expect(shown?.sources.photos).toEqual([{ id: earlier.id, kind: "photo", takenAt: "2026-08-15T00:00:00.000Z", latitude: JOES[0], longitude: JOES[1] }]);
    await send("DELETE", `/api/entries/${entry.id}`);
    expect(only(await photosOn(day)).usedIn).toEqual([]);
  });

  it("teaches a place where it is, once, and a later stop there suggests it", async () => {
    const place = randomUUID();
    await save({
      date: day,
      links: [{ thingId: place, role: "at" }],
      newThings: [{ id: place, kind: "place", name: "Joe's Diner", data: { category: "restaurant" } }],
      photos: only(await photosOn(day)).photos,
    });
    const learned = await named("Joe's Diner");
    expect(learned?.data).toEqual({ category: "restaurant", latitude: JOES[0], longitude: JOES[1] });

    immich.add("2026-08-20T12:00:00", { spot: north(JOES, 100) });
    immich.add("2026-08-21T12:00:00", { spot: north(JOES, 200) });
    expect(only(await photosOn("2026-08-20")).places).toEqual([{ id: place, kind: "place", name: "Joe's Diner" }]);
    expect(only(await photosOn("2026-08-21")).places).toEqual([]);

    // An entry there with photos from somewhere else does not move it.
    await save({ date: "2026-08-20", links: [{ thingId: place, role: "at" }], photos: [photo(HOME)] });
    expect((await named("Joe's Diner"))?.data).toEqual(learned?.data);
  });

  it("teaches a place nothing when the photos are from all over, or have no location", async () => {
    await make("place", "Road trip", { photos: [photo(JOES), photo(HOME)] });
    await make("place", "Nowhere yet", { photos: [photo(null)] });
    await make("place", "A town", { photos: [photo(JOES)] }, { category: "city" });
    expect((await named("Road trip"))?.data).toEqual({});
    expect((await named("Nowhere yet"))?.data).toEqual({});
    expect((await named("A town"))?.data).toEqual({ category: "city" });
  });

  it("lists every saved place at a stop, nearest first", async () => {
    const far = await make("place", "Bakery", { photos: [photo(north(JOES, 5120))] });
    const near = await make("place", "Bookshop", { photos: [photo(north(JOES, 5040))] });
    immich.add("2026-07-04T12:00:00", { spot: north(JOES, 5000) });
    expect(only(await photosOn("2026-07-04")).places.map((place) => place.id)).toEqual([near, far]);
  });

  it("refuses half a location and a photo id that is none", async () => {
    expect((await save({ date: day, photos: [{ ...photo(JOES), longitude: null }] })).status).toBe(400);
    expect((await save({ date: day, photos: [{ ...photo(JOES), id: "../../etc" }] })).status).toBe(400);
  });
});

describe("people Immich recognizes", () => {
  it("are asked about once: the answer sticks, can be changed, and can be taken back", async () => {
    const face = { id: randomUUID(), name: "Sam" };
    const rivera = await make("person", "Sam Rivera");
    const okafor = await make("person", "Sam Okafor");
    await make("person", "Samantha");
    immich.add("2026-06-01T12:00:00", { people: [face] });
    const who = async () => only(await photosOn("2026-06-01")).people;
    expect((await who())[0]).toMatchObject({ name: "Sam", person: null, candidates: [{ id: okafor }, { id: rivera }] });

    expect((await send("PUT", `/api/photo-people/${face.id}`, { personId: rivera })).status).toBe(200);
    expect(await who()).toEqual([{ immichId: face.id, name: "Sam", person: { id: rivera, kind: "person", name: "Sam Rivera" }, candidates: [] }]);
    await send("PUT", `/api/photo-people/${face.id}`, { personId: okafor });
    expect((await who())[0]?.person?.id).toBe(okafor);
    expect((await read<ConnectionsDTO>("/api/connections")).immich.people).toEqual([
      { immichId: face.id, person: { id: okafor, kind: "person", name: "Sam Okafor" } },
    ]);

    await send("PUT", `/api/photo-people/${face.id}`, { leaveOut: true });
    expect(await who()).toEqual([]);
    expect((await read<ConnectionsDTO>("/api/connections")).immich.people).toEqual([{ immichId: face.id, person: null }]);
    await send("DELETE", `/api/photo-people/${face.id}`);
    expect((await who())[0]?.person).toBeNull();
    expect((await read<ConnectionsDTO>("/api/connections")).immich.people).toEqual([]);
  });

  it("can only be someone in your own log", async () => {
    const place = await make("place", "Not a person");
    const mine = await make("person", "Mine alone");
    const face = randomUUID();
    expect((await send("PUT", `/api/photo-people/${face}`, { personId: place })).status).toBe(400);
    expect((await send("PUT", `/api/photo-people/${face}`, { personId: randomUUID() })).status).toBe(400);
    expect((await send("PUT", `/api/photo-people/${face}`, { personId: mine }, otherCookie)).status).toBe(400);
    expect((await send("PUT", `/api/photo-people/${face}`, { leaveOut: true }, otherCookie)).status).toBe(409);
    expect((await send("PUT", `/api/photo-people/${face}`, {})).status).toBe(400);
  });

  it("who are new join the log with the entry that names them, and are known from then on", async () => {
    const face = { id: randomUUID(), name: "Lena" };
    immich.add("2026-05-05T12:00:00", { people: [face] });
    const lena = randomUUID();
    const entry = {
      date: "2026-05-05",
      links: [{ thingId: lena, role: "with" as const, detail: { medium: "in_person" as const } }],
      newThings: [{ id: lena, kind: "person" as const, name: "Lena Park" }],
      photoPeople: [{ immichId: face.id, personId: lena }],
    };
    const id = randomUUID();
    expect((await save(entry, id)).status).toBe(201);
    expect((await save(entry, id)).status).toBe(200);
    expect(only(await photosOn("2026-05-05")).people[0]?.person).toEqual({ id: lena, kind: "person", name: "Lena Park" });

    // Only someone the entry is really with.
    const stray = await save({ date: "2026-05-05", photoPeople: [{ immichId: face.id, personId: lena }] });
    expect(stray.status).toBe(400);
  });

  it("stay known through a new key, and through disconnecting", async () => {
    const before = (await read<ConnectionsDTO>("/api/connections")).immich.people;
    expect(before.length).toBeGreaterThan(0);
    immich.keys.set("second-key", READ_ONLY);
    expect((await connect("second-key")).status).toBe(200);
    expect((await read<ConnectionsDTO>("/api/connections")).immich.people).toEqual(before);

    const gone = (await (await send("DELETE", "/api/connections/immich")).json()) as ConnectionsDTO;
    expect(gone.immich).toEqual({ available: true, connected: false, name: null, people: [] });
    expect((await ctx.pool.query("select 1 from connector_accounts")).rows).toHaveLength(0);
    expect((await photosOn("2026-12-20")).state).toBe("off");
    await connect();
    expect((await read<ConnectionsDTO>("/api/connections")).immich.people).toEqual(before);
  });
});

describe("stops", () => {
  const taken = (time: string, spot: [number, number] | null) => ({
    ...photo(spot),
    takenAt: `2026-12-20T${time}:00.000Z`,
    takenLocal: `2026-12-20T${time}:00`,
    area: null,
    town: null,
    isFromCamera: true,
    byteSize: null,
    app: null,
    people: [],
  });
  const sizes = (...photos: ReturnType<typeof taken>[]) => groupStops(photos).map((stop) => stop.photos.length);

  it("part when you move on, when hours go by, and not when one photo has no location", () => {
    expect(sizes()).toEqual([]);
    expect(sizes(taken("10:00", JOES), taken("10:05", HOME), taken("10:10", JOES))).toEqual([1, 1, 1]);
    expect(sizes(taken("08:00", HOME), taken("10:59", HOME), taken("14:00", HOME))).toEqual([2, 1]);
    expect(sizes(taken("10:00", JOES), taken("10:40", null), taken("11:20", JOES))).toEqual([3]);
    expect(sizes(taken("10:00", JOES), taken("10:50", null))).toEqual([1, 1]);
    // A photo with no location gets one from the next that has it.
    const center = groupStops([taken("10:00", null), taken("10:20", JOES)])[0]?.center;
    expect(center?.latitude).toBeCloseTo(JOES[0], 9);
    expect(center?.longitude).toBeCloseTo(JOES[1], 9);
  });

  it("measure the same way on both sides of the date line", () => {
    const a = { latitude: -16.8, longitude: 179.9995 };
    const b = { latitude: -16.8, longitude: -179.9995 };
    expect(distance(a, b)).toBeLessThan(120);
    expect(Math.abs(middle([a, b])?.longitude ?? 0)).toBeCloseTo(180, 5);
    expect(distance({ latitude: 0, longitude: 0 }, { latitude: 1, longitude: 0 })).toBeCloseTo(111_195, -1);
  });
});

function photo(spot: [number, number] | null) {
  return { id: randomUUID(), kind: "photo" as const, takenAt: "2026-12-20T12:00:00.000Z", latitude: spot?.[0] ?? null, longitude: spot?.[1] ?? null };
}
