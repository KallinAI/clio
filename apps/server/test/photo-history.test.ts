import { randomUUID } from "node:crypto";
import type { EntryDTO, EntrySave, ImportReport, ImportUndoneDTO, PhotoChoices, PhotoHistoryDTO, ThingDTO } from "@forget-me-not/schema";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { type Known, lookThrough, momentsIn, tally } from "../src/connect/history.ts";
import type { ImmichPhoto, Town } from "../src/connect/immich.ts";
import { createUser } from "../src/users.ts";
import { type FakeImmich, type FakePhoto, startFakeImmich } from "./fake-immich.ts";
import { BASE_URL, createTestContext, type TestContext } from "./helpers.ts";

type Spot = [number, number];
const AUSTIN = { name: "Austin", state: "Texas", spot: [30.2672, -97.7431] as Spot };
const ROUND_ROCK = { name: "Round Rock", state: "Texas", spot: [30.5083, -97.6789] as Spot };
const CHICAGO = { name: "Chicago", state: "Illinois", spot: [41.8781, -87.6298] as Spot };
const EVANSTON = { name: "Evanston", state: "Illinois", spot: [42.0451, -87.6877] as Spot };
const DENVER = { name: "Denver", state: "Colorado", spot: [39.7392, -104.9903] as Spot };
type Place = typeof AUSTIN;

/** "2018-01-01" and so many days on. */
const after = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

describe("years of photos", () => {
  const NOTHING: Known = { person: () => false, town: () => false, place: () => false };
  const GRANDMA = { id: randomUUID(), name: "Grandma" };
  const SAM = { id: randomUUID(), name: "Sam" };
  const nowhere = () => null;

  const photo = (date: string, time: string, at: Place | null, people: ImmichPhoto["people"] = []): ImmichPhoto => ({
    id: randomUUID(),
    kind: "photo",
    takenAt: `${date}T${time}:00.000Z`,
    takenLocal: `${date}T${time}:00`,
    latitude: at?.spot[0] ?? null,
    longitude: at?.spot[1] ?? null,
    area: null,
    town: at && ({ name: at.name, region: at.state, country: "United States" } satisfies Town),
    isFromCamera: true,
    byteSize: null,
    app: null,
    people,
  });
  /** One photo at noon, on so many days, each `step` days after the one before. */
  const daysAt = (at: Place, first: string, count: number, step = 1) => Array.from({ length: count }, (_, n) => photo(after(first, n * step), "12:00", at));
  const townsIn = (photos: ImmichPhoto[]) => [...tally(lookThrough(photos, nowhere).spots, NOTHING).towns].map(([key, { days }]) => `${key}: ${days}`);
  const chosen = (photos: ImmichPhoto[], choices: Partial<PhotoChoices>, known = NOTHING) => momentsIn(lookThrough(photos, nowhere).spots, { people: [], towns: [], places: [], ...choices }, known);
  const key = ({ name, state }: Place) => `${name}, ${state}, United States`;

  it("know a trip from being at home", () => {
    const photos = [...daysAt(AUSTIN, "2018-01-01", 40, 5), ...daysAt(ROUND_ROCK, "2018-02-02", 5, 7), ...daysAt(CHICAGO, "2018-08-10", 3)];
    expect(townsIn(photos)).toEqual(["Chicago, Illinois, United States: 3"]);
    expect(lookThrough(photos, nowhere).homes).toEqual([{ name: "Austin, Texas", from: 2018, to: 2018 }]);
  });

  it("know when you moved, and a visit to where you lived before", () => {
    const photos = [
      ...daysAt(AUSTIN, "2017-01-01", 60, 6),
      ...daysAt(AUSTIN, "2018-01-01", 45, 6),
      // The move, at the end of September. More days of 2018 were spent in Austin.
      ...daysAt(CHICAGO, "2018-09-29", 25, 3),
      ...daysAt(CHICAGO, "2019-01-02", 60, 6),
      ...daysAt(AUSTIN, "2019-11-27", 3),
      ...daysAt(CHICAGO, "2018-04-01", 2),
    ];
    const { homes, spots } = lookThrough(photos, nowhere);
    expect(homes).toEqual([
      { name: "Austin, Texas", from: 2017, to: 2018 },
      { name: "Chicago, Illinois", from: 2018, to: 2019 },
    ]);
    const away = spots.flatMap(({ date, town }) => (town ? [`${date} ${town.split(",")[0]}`] : []));
    expect(away).toEqual(["2018-04-01 Chicago", "2018-04-02 Chicago", "2019-11-27 Austin", "2019-11-28 Austin", "2019-11-29 Austin"]);
  });

  it("know no home with only a few of them, so everywhere counts", () => {
    expect(townsIn([...daysAt(AUSTIN, "2018-01-01", 4), ...daysAt(CHICAGO, "2018-08-10", 2)])).toEqual([`${key(AUSTIN)}: 4`, `${key(CHICAGO)}: 2`]);
  });

  it("take a suburb for the town, and leave out where you only passed through", () => {
    const home = daysAt(AUSTIN, "2018-01-01", 20);
    const day = (...photos: [Place | null, number][]) => photos.flatMap(([at, count], stop) => Array.from({ length: count }, (_, n) => photo("2018-08-10", `${10 + stop * 3}:${10 + n}`, at)));
    expect(townsIn([...home, ...day([EVANSTON, 2], [CHICAGO, 4])])).toEqual([`${key(CHICAGO)}: 1`]);
    expect(townsIn([...home, ...day([DENVER, 2], [CHICAGO, 4])])).toEqual([`${key(CHICAGO)}: 1`]);
    expect(townsIn([...home, ...day([DENVER, 3], [CHICAGO, 4])]).sort()).toEqual([`${key(CHICAGO)}: 1`, `${key(DENVER)}: 1`]);
    // One photo of a day is enough when it is the only one from away.
    expect(townsIn([...home, ...day([AUSTIN, 5], [CHICAGO, 1])])).toEqual([`${key(CHICAGO)}: 1`]);
  });

  it("put a camera that does not know where it is into the town of that day", () => {
    const photos = [...daysAt(AUSTIN, "2018-01-01", 20), photo("2018-08-10", "09:00", CHICAGO), photo("2018-08-10", "15:00", null, [GRANDMA])];
    expect(chosen(photos, { towns: [key(CHICAGO)], people: [GRANDMA.id] })).toMatchObject([{ date: "2018-08-10", town: key(CHICAGO), people: [GRANDMA.id] }]);
  });

  it("become one moment for each place of a day, with who was there", () => {
    const [breakfast, museum, dinner] = [photo("2018-08-10", "09:00", CHICAGO, [GRANDMA]), photo("2018-08-10", "12:00", CHICAGO), photo("2018-08-10", "20:00", DENVER, [SAM])];
    const photos = [...daysAt(AUSTIN, "2018-01-01", 20), photo("2018-03-01", "12:00", AUSTIN, [GRANDMA, SAM]), photo("2018-03-01", "18:00", AUSTIN), breakfast, museum, dinner];
    const ids = (moment: { photos: { id: string }[] } | undefined) => moment?.photos.map(({ id }) => id);

    const all = chosen(photos, { towns: [key(CHICAGO), key(DENVER)], people: [GRANDMA.id, SAM.id] });
    expect(all.map(({ date, town, people }) => [date, town?.split(",")[0] ?? null, people.length])).toEqual([
      ["2018-03-01", null, 2],
      // Denver was only one photo, on a day with more of them in Chicago, so who was there was just there.
      ["2018-08-10", "Chicago", 1],
      ["2018-08-10", null, 1],
    ]);
    // Away, all of them belong to it. At home, only the ones with someone in them.
    expect(ids(all[1])).toEqual([breakfast.id, museum.id]);
    expect(all[0]?.photos).toHaveLength(1);

    // Without the town it is only about her.
    expect(chosen(photos, { people: [GRANDMA.id] }).map(({ date, town }) => [date, town])).toEqual([["2018-03-01", null], ["2018-08-10", null]]);
    expect(ids(chosen(photos, { people: [GRANDMA.id] })[1])).toEqual([breakfast.id]);
  });

  it("say only what the log does not know", () => {
    const photos = [...daysAt(AUSTIN, "2018-01-01", 20), photo("2018-08-10", "09:00", CHICAGO, [GRANDMA, SAM])];
    const choices = { towns: [key(CHICAGO)], people: [GRANDMA.id, SAM.id] };
    const knows = (known: Partial<Known>) => ({ ...NOTHING, ...known });
    expect(chosen(photos, choices, knows({ person: (_, id) => id === GRANDMA.id }))).toMatchObject([{ town: key(CHICAGO), people: [SAM.id] }]);
    expect(chosen(photos, choices, knows({ town: () => true }))).toMatchObject([{ town: null, people: [GRANDMA.id, SAM.id] }]);
    expect(chosen(photos, choices, knows({ town: () => true, person: () => true }))).toEqual([]);
  });

  it("are thinned out, the ones with someone in them first", () => {
    const many = Array.from({ length: 60 }, (_, n) => photo("2018-08-10", `${10 + Math.floor(n / 10)}:${10 + (n % 10) * 5}`, CHICAGO, n % 6 === 0 ? [GRANDMA] : []));
    const [moment] = chosen([...daysAt(AUSTIN, "2018-01-01", 20), ...many], { towns: [key(CHICAGO)], people: [GRANDMA.id] });
    expect(moment?.photos).toHaveLength(24);
    const kept = new Set(moment?.photos.map(({ id }) => id));
    expect(many.filter(({ people }) => people.length > 0).every(({ id }) => kept.has(id))).toBe(true);
    expect(moment?.photos.map(({ takenAt }) => takenAt)).toEqual(moment?.photos.map(({ takenAt }) => takenAt).sort());
  });

  it("say so when someone is on too many days to log each one", () => {
    const photos = Array.from({ length: 101 }, (_, n) => photo(after("2018-01-01", n), "12:00", AUSTIN, n < 100 ? [GRANDMA, SAM] : [SAM]));
    const { people } = tally(lookThrough(photos, nowhere).spots, NOTHING);
    expect(people.get(GRANDMA.id)).toEqual({ name: "Grandma", days: 100, first: "2018-01-01", last: "2018-04-10", often: false });
    expect(people.get(SAM.id)).toMatchObject({ days: 101, often: true });
  });
});

describe("the photo history", () => {
  const OWNER = "owner@example.com";
  const OTHER = "other@example.com";
  const GRANDMA = { id: randomUUID(), name: "Grandma" };
  const SAM = { id: randomUUID(), name: "Sam Okafor" };
  const PAT = { id: randomUUID(), name: "Pat" };
  let immich: FakeImmich;
  let ctx: TestContext;
  let cookie: string;
  let otherCookie: string;

  function send(method: string, path: string, body?: unknown, as = cookie) {
    return ctx.app.request(path, { method, headers: { "content-type": "application/json", origin: BASE_URL, cookie: as }, body: body === undefined ? undefined : JSON.stringify(body) });
  }
  async function read<T>(path: string, as = cookie): Promise<T> {
    const res = await ctx.get(path, { cookie: as });
    expect(res.status).toBe(200);
    return (await res.json()) as T;
  }
  const history = (from?: number, as = cookie) => read<PhotoHistoryDTO>(`/api/imports/photos${from ? `?from=${from}` : ""}`, as);
  /** Reads the photos and waits until that is done. */
  async function look(again = true): Promise<NonNullable<PhotoHistoryDTO["found"]>> {
    expect((await send("POST", "/api/imports/photos", { again })).status).toBe(200);
    await vi.waitFor(async () => expect((await history()).state).toBe("ready"));
    const { found } = await history();
    if (!found) throw new Error("nothing was found");
    return found;
  }
  const picked = (found: NonNullable<PhotoHistoryDTO["found"]>, only: Partial<PhotoChoices> = {}): PhotoChoices => ({
    from: found.from,
    people: found.people.map(({ immichId }) => immichId),
    towns: found.towns.map(({ key }) => key),
    places: found.places.map(({ place }) => place.id),
    ...only,
  });
  async function would(choices: PhotoChoices, decisions: Record<string, string> = {}): Promise<ImportReport> {
    const res = await send("POST", "/api/imports/look", { format: "immich", choices, decisions });
    expect(res.status).toBe(200);
    return (await res.json()) as ImportReport;
  }
  async function bring(choices: PhotoChoices, decisions: Record<string, string> = {}): Promise<ImportReport> {
    const res = await send("PUT", `/api/imports/${randomUUID()}`, { format: "immich", choices, decisions });
    expect(res.status).toBe(200);
    return (await res.json()) as ImportReport;
  }
  const entries = async () => (await read<EntryDTO[]>("/api/entries?limit=500")).filter(({ sources }) => sources.photos.length > 0);
  const inWords = (all: EntryDTO[]) => all.map(({ date, links }) => `${date}: ${links.map(({ role, thing }) => `${role} ${thing.name}`).join(", ")}`).sort();
  const things = () => read<ThingDTO[]>("/api/things");
  async function save(entry: Partial<EntrySave> & { date: string }): Promise<void> {
    const res = await send("PUT", `/api/entries/${randomUUID()}`, { title: "Something", ...entry });
    expect(res.status).toBe(201);
  }
  const at = (place: Place, extra: Partial<FakePhoto> = {}): Partial<FakePhoto> => ({ spot: place.spot, town: [place.name, place.state], offset: -6, ...extra });

  beforeAll(async () => {
    immich = await startFakeImmich();
    // At home in Austin all through 2018 and 2019, with Grandma there now and then.
    for (let n = 0; n < 50; n++) immich.add(`${after("2018-01-03", n * 14)}T12:00:00`, at(AUSTIN));
    immich.add("2018-05-13T18:00:00", at(AUSTIN, { people: [GRANDMA, PAT] }));
    immich.add("2018-05-13T18:05:00", at(AUSTIN));
    // Three days in Chicago, with Sam on the second.
    for (const [day, people] of [["10", []], ["11", [SAM, GRANDMA]], ["12", []]] as const) {
      for (const time of ["10:00", "14:00", "19:00"]) immich.add(`2018-08-${day}T${time}:00`, at(CHICAGO, { people: [...people], offset: -5 }));
    }
    // What says nothing: a picture somebody sent, a screenshot, a partner's photo, and something thrown away.
    immich.add("2019-02-02T10:00:00", { people: [SAM], camera: null });
    immich.add("2019-02-03T10:00:00", at(DENVER, { name: "Screenshot_1.png" }));
    immich.add("2019-02-04T10:00:00", at(DENVER, { ownerId: randomUUID() }));
    immich.add("2019-02-05T10:00:00", at(DENVER, { isTrashed: true }));
    immich.add("2019-02-06T10:00:00", at(DENVER, { visibility: "archive" }));
    // An old picture that was scanned.
    immich.add("1962-07-01T12:00:00", { people: [GRANDMA], camera: ["EPSON", "Perfection V600"] });
  });
  beforeEach(async () => {
    await ctx?.cleanup();
    ctx = await createTestContext({ IMMICH_URL: immich.url });
    await createUser(ctx.db, { email: OWNER, name: "Owner" });
    await createUser(ctx.db, { email: OTHER, name: "Other" });
    cookie = await ctx.login(OWNER);
    otherCookie = await ctx.login(OTHER);
    expect((await send("PUT", "/api/connections/immich", { key: "stand-in-key" })).status).toBe(200);
  });
  afterAll(async () => {
    await ctx.cleanup();
    await immich.close();
  });

  it("is read in the background, and says who and where", async () => {
    expect((await history()).state).toBe("idle");
    const found = await look();
    expect(found).toMatchObject({ from: 2018, years: [1962, 2018, 2019], logSince: null, homes: [{ name: "Austin, Texas", from: 2018, to: 2019 }] });
    expect(found.people).toEqual([
      { immichId: GRANDMA.id, name: "Grandma", person: null, days: 2, first: "2018-05-13", last: "2018-08-11", often: false },
      { immichId: SAM.id, name: "Sam Okafor", person: null, days: 1, first: "2018-08-11", last: "2018-08-11", often: false },
    ]);
    expect(found.towns).toEqual([{ key: "Chicago, Illinois, United States", name: "Chicago, Illinois", days: 3, first: "2018-08-10", last: "2018-08-12", often: false }]);
    expect(found.places).toEqual([]);
    expect(found.photos).toBe(61);

    // The scan counts when you ask for years that long ago.
    const { found: all } = await history(1962);
    expect(all?.people[0]).toMatchObject({ name: "Grandma", days: 3, first: "1962-07-01" });
    // Read a moment ago, so not again.
    const asked = immich.seen.length;
    await look(false);
    expect(immich.seen).toHaveLength(asked);
  });

  it("comes in as entries, and is taken out again", async () => {
    const choices = picked(await look());
    const first = await would(choices);
    expect(first).toMatchObject({ ok: true, source: "immich", inserted: { things: 3, entries: 4 }, candidates: [], conflicts: [] });
    expect(first.entries).toEqual({
      dated: { first: "2018-05-13", last: "2018-08-12" },
      undated: 0,
      latest: [
        { date: "2018-08-12", title: "Chicago" },
        { date: "2018-08-11", title: "Chicago, with Sam Okafor and Grandma" },
        { date: "2018-08-10", title: "Chicago" },
        { date: "2018-05-13", title: "With Grandma" },
      ],
    });
    expect(await entries()).toEqual([]);

    const report = await bring(choices);
    expect(report).toMatchObject({ ok: true, inserted: { things: 3, entries: 4 } });
    const all = await entries();
    expect(inWords(all)).toEqual(["2018-05-13: with Grandma", "2018-08-10: at Chicago", "2018-08-11: at Chicago, with Sam Okafor, with Grandma", "2018-08-12: at Chicago"]);
    expect(all.map(({ title, status }) => [title, status])).toEqual(Array.from({ length: 4 }, () => [null, "confirmed"]));
    expect(all.flatMap(({ links }) => links.filter(({ role }) => role === "with").map(({ detail }) => detail))).toEqual(Array.from({ length: 3 }, () => ({ medium: "in_person" })));
    expect(all.find(({ date }) => date === "2018-05-13")?.sources.photos).toHaveLength(1);
    expect(all.find(({ date }) => date === "2018-08-11")?.sources.photos).toHaveLength(3);
    const chicago = (await things()).find(({ name }) => name === "Chicago");
    expect(chicago).toMatchObject({ kind: "place", data: { category: "city", region: "Illinois", country: "United States", latitude: 41.8781, longitude: -87.6298 } });

    // The day's own page knows them, and so does the next look.
    const day = await read<{ stops: { people: { name: string; person: { name: string } | null }[]; usedIn: unknown[] }[] }>("/api/days/2018-05-13/photos");
    expect(day.stops[0]?.people).toMatchObject([{ person: { name: "Grandma" } }]);
    expect(day.stops[0]?.usedIn).toHaveLength(1);
    expect(await history()).toMatchObject({ found: { people: [], towns: [] } });
    expect(await would(choices)).toMatchObject({ inserted: { things: 0, entries: 0 }, skipped: { things: 0, entries: 0 }, conflicts: [] });

    const undone = (await (await send("DELETE", `/api/imports/${report.batchId}`)).json()) as ImportUndoneDTO;
    expect(undone).toMatchObject({ removed: { things: 3, entries: 4 }, kept: [], imports: [] });
    expect(await things()).toEqual([]);
    expect((await would(choices)).inserted).toMatchObject({ things: 3, entries: 4 });
  });

  it("asks who someone is that the log may know, and remembers the face", async () => {
    const sam = randomUUID();
    await save({ date: "2026-01-01", links: [{ thingId: sam, role: "with", detail: { medium: "in_person" } }], newThings: [{ id: sam, kind: "person", name: "Sam" }] });
    const found = await look();
    const choices = picked(found, { towns: [] });
    const asked = await would(choices);
    expect(asked.candidates).toMatchObject([{ name: "Sam Okafor", existing: [{ id: sam }], likely: null, decided: null }]);
    const fileId = asked.candidates[0]?.id ?? "";
    expect((await bring(choices)).ok).toBe(false);

    const report = await bring(choices, { [fileId]: sam });
    expect(report).toMatchObject({ ok: true, inserted: { things: 1, entries: 2 }, matched: { things: 1 } });
    expect(inWords(await entries())).toEqual(["2018-05-13: with Grandma", "2018-08-11: with Sam, with Grandma"]);
    const faces = async () => (await read<{ immich: { people: { immichId: string; person: { name: string } | null }[] } }>("/api/connections")).immich.people.map(({ person }) => person?.name);
    expect(await faces()).toEqual(["Grandma", "Sam"]);
    // Undone, the question is open again, and the Sam who was there before is still there.
    await send("DELETE", `/api/imports/${report.batchId}`);
    expect(await faces()).toEqual([]);
    expect((await things()).map(({ name }) => name)).toEqual(["Sam"]);
    expect((await would(choices)).candidates).toHaveLength(1);
  });

  it("asks about everyone it could be, also next to one who goes by that name", async () => {
    const [okafor, rivera, samantha] = [randomUUID(), randomUUID(), randomUUID()];
    const known = [{ id: okafor, name: "Sam Okafor Jr." }, { id: rivera, name: "Sam Rivera" }, { id: samantha, name: "Samantha" }];
    await save({ date: "2026-01-01", links: known.map(({ id }) => ({ thingId: id, role: "with", detail: { medium: "in_person" } })), newThings: known.map((one) => ({ kind: "person" as const, ...one })) });
    expect((await send("PUT", `/api/things/${rivera}`, { name: "Sam Rivera", aliases: ["Sam Okafor"] })).status).toBe(200);
    const { candidates } = await would(picked(await look(), { towns: [] }));
    expect(candidates.map(({ name, existing, likely }) => [name, existing.map(({ id }) => id), likely])).toEqual([["Sam Okafor", [rivera, okafor], null]]);
  });

  it("leaves out what the log says about a day already, and brings a face that was named since", async () => {
    const [grandma, joes] = [randomUUID(), randomUUID()];
    await save({
      date: "2018-08-11",
      links: [{ thingId: grandma, role: "with", detail: { medium: "in_person" } }, { thingId: joes, role: "at" }],
      newThings: [{ id: grandma, kind: "person", name: "Grandma" }, { id: joes, kind: "place", name: "Joe's", data: { city: "Chicago" } }],
    });
    const found = await look();
    const file = `person:${GRANDMA.id}`;
    // She is the one you have, so her day in Chicago is written down. A call is not being there.
    await save({ date: "2018-05-13", links: [{ thingId: grandma, role: "with", detail: { medium: "call" } }] });
    const only = picked(found, { people: [GRANDMA.id] });
    await bring(only, { [file]: grandma });
    expect(inWords(await entries())).toEqual(["2018-05-13: with Grandma", "2018-08-10: at Chicago", "2018-08-12: at Chicago"]);

    // Sam is picked later: only his day is new, and Chicago is known for it.
    const later = await look();
    expect(later.people.map(({ name }) => name)).toEqual(["Sam Okafor"]);
    expect(later.towns).toEqual([]);
    await bring(picked(later));
    expect(inWords(await entries())).toEqual(["2018-05-13: with Grandma", "2018-08-10: at Chicago", "2018-08-11: with Sam Okafor", "2018-08-12: at Chicago"]);

    // What you delete does not come back.
    const day = (await entries()).find(({ date }) => date === "2018-08-12");
    await send("DELETE", `/api/entries/${day?.id}`);
    expect((await look()).towns).toEqual([]);
  });

  it("finds the places you have, but not home", async () => {
    const [joes, home] = [randomUUID(), randomUUID()];
    const [lat, lng] = CHICAGO.spot;
    await save({
      date: "2026-01-01",
      links: [{ thingId: joes, role: "at" }, { thingId: home, role: "at" }],
      newThings: [
        { id: joes, kind: "place", name: "Joe's", data: { latitude: lat + 0.0005, longitude: lng } },
        { id: home, kind: "place", name: "Home", data: { latitude: AUSTIN.spot[0], longitude: AUSTIN.spot[1], routine: true } },
      ],
    });
    const found = await look();
    expect(found.places).toMatchObject([{ place: { id: joes, name: "Joe's" }, days: 3 }]);
    await bring(picked(found, { people: [SAM.id] }));
    expect(inWords(await entries())).toEqual(["2018-08-10: at Joe's", "2018-08-11: at Joe's, with Sam Okafor", "2018-08-12: at Joe's"]);
  });

  it("ends where the log begins, whatever day the first note was about", async () => {
    const note = { capturedAt: "2018-08-12T03:00:00.000Z", timezone: "America/Chicago", text: "Hello" };
    for (const one of [note, { ...note, day: "2016-02-01" }]) expect((await send("PUT", `/api/notes/${randomUUID()}`, one)).status).toBeLessThan(300);
    const found = await look();
    expect(found).toMatchObject({ logSince: "2018-08-11", towns: [{ days: 1, last: "2018-08-10" }], people: [{ name: "Grandma", days: 1 }] });
  });

  it("is yours alone, and gone with the connection", async () => {
    const choices = picked(await look());
    expect((await history(undefined, otherCookie)).state).toBe("unconnected");
    expect((await send("POST", "/api/imports/photos", {}, otherCookie)).status).toBe(200);
    expect((await send("POST", "/api/imports/look", { format: "immich", choices }, otherCookie)).status).toBe(409);
    expect((await ctx.app.request("/api/imports/photos")).status).toBe(401);

    // Someone left out before is not offered.
    await send("PUT", `/api/photo-people/${SAM.id}`, { leaveOut: true });
    expect((await history()).found?.people.map(({ name }) => name)).toEqual(["Grandma"]);

    await send("DELETE", "/api/connections/immich");
    expect((await history()).state).toBe("unconnected");
    const gone = await send("PUT", `/api/imports/${randomUUID()}`, { format: "immich", choices });
    expect([gone.status, await gone.json()]).toEqual([409, { error: "Your photos are not at hand any more. Look through them again." }]);
  });

  it("says when Immich does not answer, and can be asked again", async () => {
    immich.state.down = true;
    try {
      await send("POST", "/api/imports/photos", {});
      await vi.waitFor(async () => expect(await history()).toMatchObject({ state: "problem", problem: expect.stringContaining("Immich did not answer") }));
    } finally {
      immich.state.down = false;
    }
    expect((await look(false)).towns).toHaveLength(1);
  });

  it("refuses choices that make no sense", async () => {
    for (const choices of [undefined, {}, { from: 2018, people: ["nobody"], towns: [], places: [] }]) {
      expect((await send("POST", "/api/imports/look", { format: "immich", choices })).status).toBe(400);
    }
  });
});
