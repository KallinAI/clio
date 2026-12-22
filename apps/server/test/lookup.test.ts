import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import type { EntryDTO, EntrySave, FoundWork, LogDTO, LookupHit, SameNameProblem, ThingDTO, ThingPageDTO } from "@clio/schema";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { sameTitle } from "../src/lookup/catalogs.ts";
import { createUser } from "../src/users.ts";
import { type FakeCatalogs, startFakeCatalogs } from "./fake-catalogs.ts";
import { BASE_URL, createTestContext, type TestContext } from "./helpers.ts";

const OWNER = "owner@example.com";
const OTHER = "other@example.com";

let catalogs: FakeCatalogs;
let ctx: TestContext;
let cookie: string;
let otherCookie: string;

beforeAll(async () => {
  catalogs = await startFakeCatalogs();
  ctx = await createTestContext({ LOOKUP_STAND_IN: catalogs.url });
  await createUser(ctx.db, { email: OWNER, name: "Owner" });
  await createUser(ctx.db, { email: OTHER, name: "Other" });
  cookie = await ctx.login(OWNER);
  otherCookie = await ctx.login(OTHER);
});

afterAll(async () => {
  await ctx.cleanup();
  await catalogs.close();
});

beforeEach(() => {
  catalogs.seen.length = 0;
  Object.assign(catalogs.state, { tired: false, down: false, garbled: false, picturesFrom: null, pictures: null });
});

function send(method: string, path: string, body?: unknown, as: string | null = cookie) {
  return ctx.app.request(path, {
    method,
    headers: { "content-type": "application/json", origin: BASE_URL, ...(as ? { cookie: as } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function find(q: string, medium = "book", as = cookie): Promise<LookupHit[]> {
  const res = await ctx.get(`/api/lookup?${new URLSearchParams({ q, medium })}`, { cookie: as });
  expect(res.status).toBe(200);
  return (await res.json()) as LookupHit[];
}

/** The catalogs keep their answers for a day, so a test that wants to ask again needs words of its own. */
const problem = async (q: string, medium = "book") => {
  const res = await ctx.get(`/api/lookup?${new URLSearchParams({ q, medium })}`, { cookie });
  return { status: res.status, error: ((await res.json()) as { error: string }).error };
};

const titles = (hits: LookupHit[]) => hits.map((hit) => hit.title);
/** What the app sends back when one is picked. */
const picked = ({ catalog, title, medium, creators, year, cover }: LookupHit): FoundWork => ({ catalog, title, medium, creators, year, cover });

async function save(entry: Partial<EntrySave>, as = cookie) {
  const res = await send("PUT", `/api/entries/${randomUUID()}`, { date: "2026-12-20", title: "Reading", ...entry }, as);
  return { status: res.status, body: (await res.json()) as EntryDTO & SameNameProblem };
}

/** Logs reading or watching something new, the way the app does after a lookup. */
async function log(hit: LookupHit, more: { name?: string; allowSameName?: boolean } = {}, as = cookie) {
  const id = randomUUID();
  const data = { medium: hit.medium, creators: hit.creators, ...(hit.year ? { year: hit.year } : {}), ...(hit.cover ? { cover: hit.cover } : {}) };
  const result = await save({ newThings: [{ id, kind: "work", name: hit.title, data, catalog: hit.catalog, ...more }], links: [{ thingId: id, role: hit.medium === "tv" ? "watched" : "read" }] }, as);
  return { id, ...result };
}

const page = async (id: string, as = cookie) => (await (await ctx.get(`/api/things/${id}`, { cookie: as })).json()) as ThingPageDTO;
const cover = (ref: string, size?: string, as: string | null = cookie) => ctx.get(`/api/covers/${encodeURIComponent(ref)}${size ? `?size=${size}` : ""}`, as ? { cookie: as } : {});
const kept = async () => (existsSync(join(ctx.env.UPLOADS_DIR, "covers")) ? (await readdir(join(ctx.env.UPLOADS_DIR, "covers"))).sort() : []);

describe("looking up a book", () => {
  it("finds it with who wrote it, the year and its cover, and says what is asking but not who", async () => {
    const [first, ...others] = await find("medium raw");
    expect(first).toEqual({
      catalog: { source: "openlibrary", id: "OL14976409W" },
      title: "Medium Raw",
      medium: "book",
      creators: ["Anthony Bourdain"],
      year: 2010,
      cover: "openlibrary:6298208",
      note: null,
      inLog: null,
    });
    // The catalog has it twice. The one by someone else is another book.
    expect(others.map((hit) => [hit.title, hit.creators[0]])).toEqual([["Medium Raw", "Braden Pickering"], ["Medium Raw and other stories", undefined]]);
    expect(catalogs.seen).toHaveLength(1);
    expect(catalogs.seen[0]?.agent).toBe("title-lookup/1.0");
  });

  it("asks once for the same words", async () => {
    await find("Stoner");
    const asked = catalogs.seen.length;
    await find(" stoner ");
    await find("STONER", "book", otherCookie);
    expect(catalogs.seen).toHaveLength(asked);
  });

  it("puts the one with exactly that title first", async () => {
    expect(titles(await find("dune"))).toEqual(["Dune", "Dune Messiah"]);
    expect(catalogs.seen).toHaveLength(1);
  });

  it("looks everywhere when nothing has that title: half a title, or a title with its author", async () => {
    expect(await find("stoner williams")).toMatchObject([{ title: "Stoner", creators: ["John Williams"] }, { title: "John Williams' Stoner" }]);
    expect(catalogs.seen.map(({ path }) => new URL(path, catalogs.url).searchParams.get("q"))).toEqual(["alternative_title:(stoner williams)", "stoner williams"]);
  });

  it("makes do with the titles when the search in everything gives up", async () => {
    vi.spyOn(console, "error").mockImplementationOnce(() => undefined);
    catalogs.state.tired = true;
    expect(titles(await find("messiah"))).toEqual(["Dune Messiah"]);
  });

  it("calls a translated book what you call it, with that edition's cover", async () => {
    expect((await find("one hundred years of solitude"))[0]).toMatchObject({ title: "One Hundred Years of Solitude", year: 1967, cover: "openlibrary:10454740" });
    expect((await find("cien años de soledad"))[0]).toMatchObject({ title: "Cien años de soledad", cover: "openlibrary:12627383" });
    expect((await find("the little prince"))[0]).toMatchObject({ title: "The Little Prince" });
  });

  it("writes an author's name in letters you typed", async () => {
    expect((await find("crime and punishment"))[0]).toMatchObject({ title: "Crime and Punishment", creators: ["Fyodor Mikhaylovich Dostoyevsky"] });
    expect((await find("norwegian wood"))[0]).toMatchObject({ creators: ["Haruki Murakami"] });
    expect((await find("the art of war"))[0]).toMatchObject({ creators: ["Sun Tzu"] });
    expect((await find("преступление и наказание"))[0]).toMatchObject({ title: "Преступление и наказание", creators: ["Фёдор Достоевский"] });
  });

  it("takes signs and shouted words as nothing special", async () => {
    expect(titles(await find('"Dune" (1965)?'))).toEqual([]);
    expect(titles(await find("DUNE: AND/OR"))).toEqual([]);
    expect(titles(await find('  "Stoner"!  '))[0]).toBe("Stoner");
    expect(await find("???")).toEqual([]);
  });

  it("says so in plain words when the catalog does not answer, and asks again the next time", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    catalogs.state.down = true;
    expect(await problem("dune messiah")).toEqual({ status: 502, error: "Open Library did not answer. Try again in a moment." });
    expect(await problem("dune messiah", "tv")).toEqual({ status: 502, error: "TVmaze did not answer. Try again in a moment." });
    catalogs.state.down = false;
    catalogs.state.garbled = true;
    expect(await problem("dune messiah")).toMatchObject({ status: 502, error: "Open Library answered in a way Clio does not understand." });
    catalogs.state.garbled = false;
    expect(titles(await find("dune messiah"))).toEqual(["Dune Messiah"]);
    // What people look up is their own business.
    expect(log.mock.calls.flat().join(" ")).not.toMatch(/dune/i);
    log.mockRestore();
  });

  it("needs a login, some words, and a catalog for that kind", async () => {
    expect(await (await ctx.get("/api/lookup/media", { cookie })).json()).toEqual(["book", "tv"]);
    expect((await ctx.get("/api/lookup?q=dune&medium=book")).status).toBe(401);
    expect(await problem(" ")).toMatchObject({ status: 400 });
    expect(await problem("dune", "spoon")).toMatchObject({ status: 400 });
    expect(await problem("dune", "movie")).toMatchObject({ status: 409 });
    expect(catalogs.seen).toEqual([]);
  });
});

describe("looking up a show", () => {
  it("finds it with its year and its picture", async () => {
    expect((await find("the bear", "tv"))[0]).toEqual({
      catalog: { source: "tvmaze", id: "54198" },
      title: "The Bear",
      medium: "tv",
      creators: [],
      year: 2022,
      cover: "tvmaze:629-1574642",
      note: "Hulu",
      inLog: null,
    });
  });

  it("tells two of the same name apart", async () => {
    expect((await find("the office", "tv")).map(({ title, year, note }) => [title, year, note])).toEqual([
      ["The Office", 2005, "NBC"],
      ["The Office", 2001, "BBC Two"],
      ["The Office Cat", null, null],
    ]);
  });
});

describe("logging something you looked up", () => {
  it("keeps what the catalog says, and knows it the next time", async () => {
    const [dune] = await find("dune");
    if (!dune) throw new Error("no Dune");
    const { id, status } = await log(dune);
    expect(status).toBe(201);
    const { thing, catalog } = await page(id);
    expect(thing).toMatchObject({ name: "Dune", data: { medium: "book", creators: ["Frank Herbert"], year: 1965, cover: "openlibrary:11481354" } });
    expect(catalog).toEqual({ source: "openlibrary", id: "OL893414W" });
    expect((await find("dune"))[0]?.inLog).toEqual({ id, kind: "work", name: "Dune" });
    // Someone else's log is another matter.
    expect((await find("dune", "book", otherCookie))[0]?.inLog).toBeNull();
    // It can be found by who wrote it, and a list of books shows its cover.
    const found = (await (await ctx.get("/api/log?q=herbert", { cookie })).json()) as LogDTO;
    expect(found.things).toMatchObject([{ id, cover: "openlibrary:11481354" }]);
  });

  it("asks before making the same book twice, whatever you call it", async () => {
    const [messiah] = await find("dune messiah");
    if (!messiah) throw new Error("no Dune Messiah");
    const first = await log(messiah, { name: "The second Dune" });
    const again = await log(messiah);
    expect(again.status).toBe(409);
    expect(again.body.sameName).toEqual([{ id: again.id, kind: "work", name: "Dune Messiah", existing: [{ id: first.id, kind: "work", name: "The second Dune" }] }]);
    expect((await log(messiah, { allowSameName: true })).status).toBe(201);
    expect((await log(messiah, {}, otherCookie)).status).toBe(201);
  });

  it("does not take just anything for a catalog's id or a cover", async () => {
    const bad = async (thing: Record<string, unknown>) => {
      const id = randomUUID();
      return (await send("PUT", `/api/entries/${randomUUID()}`, { date: "2026-12-20", newThings: [{ id, name: "X", kind: "work", data: { medium: "book" }, ...thing }], links: [{ thingId: id, role: "mentioned" }] })).status;
    };
    expect(await bad({ catalog: { source: "openlibrary", id: "../../authors/OL1A" } })).toBe(400);
    expect(await bad({ catalog: { source: "immich_person", id: "1" } })).toBe(400);
    expect(await bad({ data: { medium: "book", cover: "https://example.com/x.jpg" } })).toBe(400);
    expect(await bad({ kind: "person", data: {}, catalog: { source: "tvmaze", id: "1" } })).toBe(400);
  });
});

describe("a work that is in your log already", () => {
  const add = async (name: string, medium = "book", as = cookie) => {
    const id = randomUUID();
    expect((await save({ newThings: [{ id, kind: "work", name, data: { medium }, allowSameName: true }], links: [{ thingId: id, role: "mentioned" }] }, as)).status).toBe(201);
    return id;
  };
  const identify = async (id: string, hit: LookupHit | undefined, as = cookie) => {
    if (!hit) throw new Error("nothing to pick");
    const res = await send("PUT", `/api/things/${id}/catalog`, picked(hit), as);
    return { status: res.status, body: (await res.json()) as ThingPageDTO & { error: string } };
  };

  it("gets its cover and author, and the title's own spelling", async () => {
    const id = await add("medium raw");
    const { status, body } = await identify(id, (await find("medium raw"))[0]);
    expect(status).toBe(200);
    expect(body.thing).toMatchObject({ name: "Medium Raw", data: { medium: "book", creators: ["Anthony Bourdain"], year: 2010, cover: "openlibrary:6298208" } });
    expect(body.catalog).toEqual({ source: "openlibrary", id: "OL14976409W" });
    // Its history is what it was.
    expect(body.entries).toHaveLength(1);
  });

  it("keeps a name of your own", async () => {
    const id = await add("That García Márquez book");
    expect((await identify(id, (await find("one hundred years of solitude"))[0])).body.thing).toMatchObject({ name: "That García Márquez book", data: { year: 1967 } });
  });

  it("leaves nothing of a wrong one behind, and can be taken back", async () => {
    const id = await add("The Office", "tv");
    const [american, british, cat] = await find("the office", "tv");
    await identify(id, american);
    await identify(id, british);
    expect(await page(id)).toMatchObject({ catalog: { id: "1292" }, thing: { data: { year: 2001, cover: "tvmaze:2-6078" } } });
    // One without a year and a picture.
    await identify(id, cat);
    expect((await page(id)).thing.data).toEqual({ medium: "tv" });
    await identify(id, british);
    const res = await send("DELETE", `/api/things/${id}/catalog`);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ catalog: null, thing: { name: "The Office", data: { medium: "tv" } } });
  });

  it("cannot be one that another in your log is", async () => {
    const id = await add("The spice book");
    expect(await identify(id, (await find("dune"))[0])).toMatchObject({ status: 409, body: { error: 'That is "Dune", which is already in your log.' } });
    expect((await page(id)).catalog).toBeNull();
  });

  it("is yours alone to change, and has to be a work", async () => {
    const [stoner] = await find("stoner");
    const id = await add("Stoner");
    expect((await identify(id, stoner, otherCookie)).status).toBe(404);
    expect((await page(id)).catalog).toBeNull();
    const person = randomUUID();
    await save({ newThings: [{ id: person, kind: "person", name: "Stoner" }], links: [{ thingId: person, role: "mentioned" }] });
    expect((await identify(person, stoner)).status).toBe(400);
    expect((await send("PUT", `/api/things/${id}/catalog`, { title: "Stoner" })).status).toBe(400);
    expect((await send("PUT", `/api/things/${id}/catalog`, null)).status).toBe(400);
    expect((await send("PUT", `/api/things/${id}/catalog`, picked(stoner as LookupHit), null)).status).toBe(401);
  });
});

describe("covers", () => {
  it("shows one while you are picking, without keeping it", async () => {
    const before = await kept();
    const res = await cover("openlibrary:980251");
    expect(res.status).toBe(404);
    const small = await cover("openlibrary:8302853", "small");
    expect(small.status).toBe(200);
    expect(small.headers.get("content-type")).toBe("image/jpeg");
    expect(small.headers.get("content-security-policy")).toContain("sandbox");
    expect(small.headers.get("cache-control")).toContain("private");
    expect(catalogs.seen.map(({ path }) => path)).toEqual(["/b/id/980251-L.jpg?default=false", "/b/id/8302853-M.jpg?default=false"]);
    expect(await kept()).toEqual(before);
  });

  it("keeps the large one of what is in your log, and shows it when the catalog is gone", async () => {
    const [bear] = await find("the bear", "tv");
    if (!bear) throw new Error("no bear");
    await log(bear);
    const first = Buffer.from(await (await cover("tvmaze:629-1574642")).arrayBuffer());
    expect(first.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
    expect(await kept()).toContain("tvmaze-629-1574642.jpg");
    catalogs.state.down = true;
    const again = await cover("tvmaze:629-1574642", "small");
    expect(again.status).toBe(200);
    expect(Buffer.from(await again.arrayBuffer())).toEqual(first);
    // Nothing half written lies around.
    expect((await kept()).filter((name) => name.startsWith("."))).toEqual([]);
  });

  it("takes only a picture, from where the catalog keeps its pictures", async () => {
    catalogs.state.pictures = Buffer.from("<svg onload='alert(1)'/>");
    expect((await cover("openlibrary:9105766")).status).toBe(404);
    catalogs.state.pictures = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(3_100_000)]);
    expect((await cover("openlibrary:9105766")).status).toBe(404);
    catalogs.state.pictures = null;
    for (const elsewhere of ["http://169.254.169.254/latest/meta-data", "https://archive.org.example.com/x.jpg", "http://archive.org/x.jpg", "file:///etc/passwd"]) {
      catalogs.state.picturesFrom = elsewhere;
      expect((await cover("openlibrary:9105766")).status, elsewhere).toBe(502);
    }
  });

  it("needs a login and a cover from a catalog", async () => {
    expect((await cover("openlibrary:6298208", "small", null)).status).toBe(401);
    for (const ref of ["openlibrary:../../etc/passwd", "elsewhere:1", "openlibrary:", "https://example.com/x.jpg", "tvmaze:1"]) expect((await cover(ref)).status, ref).toBe(400);
    expect(catalogs.seen).toEqual([]);
  });
});

describe("two spellings of a title", () => {
  it.each([
    ["medium raw", "Medium Raw", true],
    ["The Road", "road", true],
    ["Hitchhikers Guide", "Hitchhiker's Guide", true],
    ["Amelie", "Amélie", true],
    ["Dune", "Dune Messiah", false],
    ["The", "A", false],
    ["???", "!!!", false],
  ])("%s / %s", (a, b, same) => expect(sameTitle(a, b)).toBe(same));
});
