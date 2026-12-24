import { randomUUID } from "node:crypto";
import type {
  DayDTO,
  EntryDTO,
  EntrySave,
  ListDTO,
  ListItemAdd,
  ListItemChange,
  ListPageDTO,
  ListSave,
  LogDTO,
  NewThing,
  SameNameProblem,
  ThingChange,
  ThingDTO,
  ThingPageDTO,
} from "@forget-me-not/schema";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createUser } from "../src/users.ts";
import { BASE_URL, createTestContext, type TestContext } from "./helpers.ts";

const OWNER = "owner@example.com";
const OTHER = "other@example.com";

let ctx: TestContext;
let cookie: string;
let otherCookie: string;

beforeAll(async () => {
  ctx = await createTestContext();
  await createUser(ctx.db, { email: OWNER, name: "Owner" });
  await createUser(ctx.db, { email: OTHER, name: "Other" });
  cookie = await ctx.login(OWNER);
  otherCookie = await ctx.login(OTHER);
});
afterAll(() => ctx.cleanup());

const send = (method: string, path: string, body?: unknown, as: string = cookie) =>
  ctx.app.request(path, {
    method,
    headers: { "content-type": "application/json", origin: BASE_URL, cookie: as },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
async function ok<T>(res: Response | Promise<Response>): Promise<T> {
  const answer = await res;
  const text = await answer.text();
  expect(answer.status, text).toBeLessThan(300);
  return JSON.parse(text) as T;
}
async function refusal(res: Response | Promise<Response>): Promise<{ status: number } & Partial<SameNameProblem>> {
  const answer = await res;
  return { status: answer.status, ...((await answer.json()) as Partial<SameNameProblem>) };
}

const newList = async (save: ListSave, as = cookie) => ok<ListPageDTO>(send("PUT", `/api/lists/${randomUUID()}`, save, as));
const put = (list: { id: string }, item: ListItemAdd, id = randomUUID(), as = cookie) => send("PUT", `/api/lists/${list.id}/items/${id}`, item, as);
const change = (list: { id: string }, item: string, body: ListItemChange, as = cookie) => send("PATCH", `/api/lists/${list.id}/items/${item}`, body, as);
const open = (list: { id: string }, as = cookie) => ok<ListPageDTO>(ctx.get(`/api/lists/${list.id}`, { cookie: as }));
const fresh = (kind: NewThing["kind"], name: string, more: Partial<NewThing> = {}): NewThing => ({
  id: randomUUID(),
  kind,
  name,
  ...(kind === "work" ? { data: { medium: "movie" } } : {}),
  ...more,
});
/** Puts something new on a list and gives back its line there. */
async function add(list: { id: string }, thing: NewThing, more: Partial<ListItemAdd> = {}) {
  const page = await ok<ListPageDTO>(put(list, { thingId: thing.id, newThings: [thing], ...more }));
  const item = page.items.find((one) => one.thing.id === thing.id);
  if (!item) throw new Error(`${thing.name} is not on the list`);
  return item;
}
const save = (entry: EntrySave, as = cookie) => ok<EntryDTO>(send("PUT", `/api/entries/${randomUUID()}`, entry, as));
const names = (page: ListPageDTO) => page.items.map((item) => item.thing.name);
const search = (q: string) => ok<LogDTO>(ctx.get(`/api/log?${new URLSearchParams({ q })}`, { cookie }));

describe("lists", () => {
  it("are made, changed and deleted, and say how many things are on them", async () => {
    const id = randomUUID();
    const made = await ok<ListPageDTO>(send("PUT", `/api/lists/${id}`, { name: "Favorite books", ranked: true, suggests: { kind: "work", medium: "book" } }));
    expect(made).toMatchObject({ id, name: "Favorite books", ranked: true, ticksOff: false, suggests: { kind: "work", medium: "book" }, count: 0, items: [] });
    // Sent twice because the first answer was lost.
    await ok(send("PUT", `/api/lists/${id}`, { name: "Favorite books", ranked: true }));
    await add(made, fresh("work", "Stoner", { data: { medium: "book" } }));
    const changed = await ok<ListPageDTO>(send("PUT", `/api/lists/${id}`, { name: "Best books", description: "Of all time" }));
    expect(changed).toMatchObject({ name: "Best books", description: "Of all time", ranked: false, suggests: null, count: 1 });

    const all = await ok<ListDTO[]>(ctx.get("/api/lists", { cookie }));
    expect(all.filter((list) => list.id === id)).toHaveLength(1);
    expect((await send("DELETE", `/api/lists/${id}`)).status).toBe(200);
    expect((await ctx.get(`/api/lists/${id}`, { cookie })).status).toBe(404);
    // What was on it is still in the log.
    expect((await ok<ThingDTO[]>(ctx.get("/api/things", { cookie }))).some((thing) => thing.name === "Stoner")).toBe(true);
  });

  it("do not share a name", async () => {
    await newList({ name: "To read" });
    expect(await refusal(send("PUT", `/api/lists/${randomUUID()}`, { name: " to READ " }))).toEqual({ status: 409, error: 'You already have a list called "To read".' });
    // Someone else can have one of that name.
    await newList({ name: "To read" }, otherCookie);
  });

  it("refuse what makes no sense", async () => {
    const id = randomUUID();
    expect((await send("PUT", `/api/lists/${id}`, { name: "  " })).status).toBe(400);
    expect((await send("PUT", `/api/lists/${id}`, { name: "x", suggests: { kind: "place", medium: "book" } })).status).toBe(400);
    expect((await send("PUT", `/api/lists/${id}`, { name: "x\u0000" })).status).toBe(400);
    expect((await send("PUT", "/api/lists/one", { name: "x" })).status).toBe(400);
    expect((await ctx.get("/api/lists")).status).toBe(401);
  });

  it("belong to one person", async () => {
    const mine = await newList({ name: "Only mine", ticksOff: true });
    const item = await add(mine, fresh("work", "Mine alone"));
    expect((await ctx.get(`/api/lists/${mine.id}`, { cookie: otherCookie })).status).toBe(404);
    expect((await send("PUT", `/api/lists/${mine.id}`, { name: "Taken over" }, otherCookie)).status).toBe(404);
    expect((await send("DELETE", `/api/lists/${mine.id}`, undefined, otherCookie)).status).toBe(404);
    expect((await change(mine, item.id, { note: "hello" }, otherCookie)).status).toBe(404);
    expect((await send("DELETE", `/api/lists/${mine.id}/items/${item.id}`, undefined, otherCookie)).status).toBe(404);
    expect((await put(mine, { thingId: item.thing.id }, randomUUID(), otherCookie)).status).toBe(404);
    // Nor can someone put another person's things on a list of their own, or have them suggest something.
    const theirs = await newList({ name: "Theirs" }, otherCookie);
    expect(await refusal(put(theirs, { thingId: item.thing.id }, randomUUID(), otherCookie))).toMatchObject({ status: 400 });
    const film = fresh("work", "Their film");
    expect((await put(theirs, { thingId: film.id, newThings: [film], suggestedBy: item.thing.id }, randomUUID(), otherCookie)).status).toBe(400);
    expect((await open(mine)).name).toBe("Only mine");
    expect((await ok<ListDTO[]>(ctx.get("/api/lists", { cookie: otherCookie }))).map((list) => list.name)).not.toContain("Only mine");
  });
});

describe("what is on a list", () => {
  it("may be something that was never logged", async () => {
    const list = await newList({ name: "To watch", ticksOff: true, suggests: { kind: "work", medium: "movie" } });
    const sam = fresh("person", "Sam Rivera");
    const heat = fresh("work", "Heat", { data: { medium: "movie", year: 1995 } });
    const page = await ok<ListPageDTO>(put(list, { thingId: heat.id, newThings: [heat, sam], note: "The long one", suggestedBy: sam.id }));
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({
      thing: { name: "Heat", medium: "movie", last: null, times: 0, lists: [{ id: list.id, name: "To watch", done: false }] },
      data: { year: 1995 },
      note: "The long one",
      suggestedBy: { name: "Sam Rivera" },
      done: null,
      maybeDone: null,
    });
    // Its page says so, and nothing was logged for it.
    const heatPage = await ok<ThingPageDTO>(ctx.get(`/api/things/${heat.id}`, { cookie }));
    expect(heatPage).toMatchObject({ times: 0, last: null, entries: [], lists: [{ id: list.id, name: "To watch", ticksOff: true, done: null, rank: null }] });
  });

  it("is put there once, however often it is sent", async () => {
    const list = await newList({ name: "Once" });
    const dune = fresh("work", "Dune (once)");
    const item = randomUUID();
    for (let i = 0; i < 2; i++) await ok(put(list, { thingId: dune.id, newThings: [dune] }, item));
    expect(await refusal(put(list, { thingId: dune.id }))).toEqual({ status: 409, error: '"Dune (once)" is already on this list.' });
    expect((await open(list)).items).toHaveLength(1);
  });

  it("raises the question about a name that is in the log already", async () => {
    const list = await newList({ name: "Places to try", suggests: { kind: "place", category: "restaurant" } });
    await add(list, fresh("place", "Noma"));
    const again = fresh("place", "noma");
    const asked = await refusal(put(list, { thingId: again.id, newThings: [again] }));
    expect(asked).toMatchObject({ status: 409, sameName: [{ id: again.id, existing: [{ name: "Noma" }] }] });
    expect((await open(list)).items).toHaveLength(1);
    await ok(put(list, { thingId: again.id, newThings: [{ ...again, allowSameName: true }] }));
    expect((await open(list)).items).toHaveLength(2);
  });

  it("goes on top, and at the end of a ranked list", async () => {
    const plain = await newList({ name: "Plain" });
    const ranked = await newList({ name: "Ranked", ranked: true });
    for (const name of ["one", "two", "three"]) {
      const thing = fresh("dish", `${name} dumpling`);
      await add(plain, thing);
      await ok(put(ranked, { thingId: thing.id }));
    }
    expect(names(await open(plain))).toEqual(["three dumpling", "two dumpling", "one dumpling"]);
    expect(names(await open(ranked))).toEqual(["one dumpling", "two dumpling", "three dumpling"]);
  });

  it("can be moved anywhere in the order", async () => {
    const list = await newList({ name: "Ranked too", ranked: true });
    const [a, b, c, d] = [await add(list, fresh("place", "Spot A")), await add(list, fresh("place", "Spot B")), await add(list, fresh("place", "Spot C")), await add(list, fresh("place", "Spot D"))];
    const order = async (res: Response | Promise<Response>) => names(await ok<ListPageDTO>(res)).map((name) => name.at(-1)).join("");
    expect(await order(change(list, d.id, { before: a.id }))).toBe("DABC");
    expect(await order(change(list, a.id, { before: null }))).toBe("DBCA");
    expect(await order(change(list, b.id, { before: a.id }))).toBe("DCBA");
    expect(await order(change(list, b.id, { before: b.id }))).toBe("DCBA");
    expect((await change(list, b.id, { before: randomUUID() })).status).toBe(409);
    const page = await ok<ThingPageDTO>(ctx.get(`/api/things/${c.thing.id}`, { cookie }));
    expect(page.lists).toMatchObject([{ name: "Ranked too", rank: 2 }]);
  });

  it("keeps what a change does not mention", async () => {
    const list = await newList({ name: "Notes" });
    const pal = fresh("person", "Dana Okafor");
    const item = await add(list, fresh("place", "The Loft"), { note: "Ask for the roof" });
    await ok(change(list, item.id, { suggestedBy: pal.id, newThings: [pal] }));
    let [now] = (await open(list)).items;
    expect(now).toMatchObject({ note: "Ask for the roof", suggestedBy: { name: "Dana Okafor" } });
    await ok(change(list, item.id, { note: "" }));
    [now] = (await open(list)).items;
    expect(now).toMatchObject({ note: null, suggestedBy: { name: "Dana Okafor" } });
    await ok(change(list, item.id, { suggestedBy: null }));
    expect((await open(list)).items[0]?.suggestedBy).toBeNull();
    // Only a person can suggest something.
    expect((await change(list, item.id, { suggestedBy: item.thing.id })).status).toBe(400);
  });

  it("can be taken off, and stays in the log", async () => {
    const list = await newList({ name: "Short stay" });
    const item = await add(list, fresh("dish", "Laksa"));
    for (let i = 0; i < 2; i++) expect((await ok<ListPageDTO>(send("DELETE", `/api/lists/${list.id}/items/${item.id}`))).items).toHaveLength(0);
    expect((await search("laksa")).things).toMatchObject([{ name: "Laksa", lists: [] }]);
  });
});

describe("ticking off", () => {
  const DAY = "2026-11-03";
  const day = (date = DAY) => ok<DayDTO>(ctx.get(`/api/days/${date}`, { cookie }));

  it("is offered when an entry may have done it, and never happens on its own", async () => {
    const list = await newList({ name: "Films to see", ticksOff: true });
    const film = fresh("work", "Paris, Texas");
    const item = await add(list, film);
    const entry = await save({ date: DAY, title: "Movie night", links: [{ thingId: film.id, role: "watched", detail: {} }] });
    expect((await day()).ticks).toEqual([{ list: { id: list.id, name: "Films to see" }, itemId: item.id, thing: { id: film.id, kind: "work", name: "Paris, Texas" }, entryId: entry.id }]);
    expect((await open(list)).items[0]).toMatchObject({ done: null, maybeDone: { date: DAY, entryId: entry.id } });

    const ticked = await ok<ListPageDTO>(change(list, item.id, { done: { entryId: entry.id, date: "2020-01-01" } }));
    // The entry knows when it was.
    expect(ticked).toMatchObject({ count: 0, done: 1, items: [{ done: { date: DAY, entryId: entry.id }, maybeDone: null }] });
    expect((await day()).ticks).toEqual([]);
    expect((await ok<ThingPageDTO>(ctx.get(`/api/things/${film.id}`, { cookie }))).lists).toMatchObject([{ done: DAY }]);

    // Put back, the same entry is not asked about again. Seeing it once more is.
    expect((await ok<ListPageDTO>(change(list, item.id, { done: null }))).items[0]).toMatchObject({ done: null, maybeDone: null });
    const later = await save({ date: "2026-11-20", title: "Saw it again", links: [{ thingId: film.id, role: "watched", detail: {} }] });
    expect((await open(list)).items[0]?.maybeDone).toEqual({ date: "2026-11-20", entryId: later.id });
    expect((await ok<ListPageDTO>(change(list, item.id, { notBy: later.id }))).items[0]?.maybeDone).toBeNull();
    expect((await day("2026-11-20")).ticks).toEqual([]);
  });

  it("is not offered for a chapter, an episode, a mention or a call", async () => {
    const list = await newList({ name: "Still to do", ticksOff: true });
    const book = fresh("work", "Middlemarch", { data: { medium: "book" } });
    const show = fresh("work", "The Wire", { data: { medium: "tv" } });
    const place = fresh("place", "Lucali");
    const friend = fresh("person", "Old friend");
    for (const thing of [book, show, place, friend]) await add(list, thing);
    const DATE = "2026-11-04";
    await save({
      date: DATE,
      title: "A bit of everything",
      links: [
        { thingId: book.id, role: "read", detail: { progress: "started" } },
        { thingId: show.id, role: "watched", detail: { season: 1 } },
        { thingId: place.id, role: "mentioned", detail: {} },
        { thingId: friend.id, role: "with", detail: { medium: "call" } },
      ],
    });
    expect((await day(DATE)).ticks).toEqual([]);
    await save({
      date: DATE,
      title: "All of it",
      links: [
        { thingId: book.id, role: "read", detail: { progress: "finished" } },
        { thingId: show.id, role: "watched", detail: { progress: "finished" } },
        { thingId: place.id, role: "at", detail: {} },
        { thingId: friend.id, role: "with", detail: { medium: "in_person" } },
      ],
    });
    expect((await day(DATE)).ticks.map((tick) => tick.thing.name)).toEqual(["Lucali", "Middlemarch", "Old friend", "The Wire"]);
  });

  it("is not offered for what happened before it was put on the list, or for a suggestion", async () => {
    const DATE = "2026-11-05";
    const film = fresh("work", "Ran");
    await save({ date: DATE, title: "Ran", links: [{ thingId: film.id, role: "watched", detail: {} }], newThings: [film] });
    const list = await newList({ name: "See again", ticksOff: true });
    const item = await ok<ListPageDTO>(put(list, { thingId: film.id }));
    await save({ date: DATE, title: "Maybe", status: "proposed", links: [{ thingId: film.id, role: "watched", detail: {} }] });
    expect((await day(DATE)).ticks).toEqual([]);
    expect(item.items[0]?.maybeDone).toBeNull();
    // Nor on a list that does not tick off.
    const plain = await newList({ name: "Just films" });
    await ok(put(plain, { thingId: film.id }));
    await save({ date: DATE, title: "Ran again", links: [{ thingId: film.id, role: "watched", detail: {} }] });
    expect((await day(DATE)).ticks.map((tick) => tick.list.name)).toEqual(["See again"]);
  });

  it("works by hand, with a date known only roughly", async () => {
    const list = await newList({ name: "By hand", ticksOff: true });
    const item = await add(list, fresh("work", "Playtime"));
    expect((await ok<ListPageDTO>(change(list, item.id, { done: { date: "2019-05" } }))).items[0]?.done).toEqual({ date: "2019-05", entryId: null });
    expect((await change(list, item.id, { done: { date: "last May" } })).status).toBe(400);
    expect((await change(list, item.id, { done: { date: "2019", entryId: randomUUID() } })).status).toBe(400);
    // Added as done already, the way an old list would be.
    const old = await add(list, fresh("work", "Mon Oncle"), { done: { date: "2018" } });
    expect(old.done).toEqual({ date: "2018", entryId: null });
  });

  it("stays when the entry that did it is deleted, and follows it to another day", async () => {
    const list = await newList({ name: "Follows", ticksOff: true });
    const film = fresh("work", "Tampopo");
    const item = await add(list, film);
    const id = randomUUID();
    const entry: EntrySave = { date: "2026-11-06", title: "Tampopo", links: [{ thingId: film.id, role: "watched", detail: {} }] };
    await ok(send("PUT", `/api/entries/${id}`, entry));
    await ok(change(list, item.id, { done: { entryId: id, date: "2026-11-06" } }));
    await ok(send("PUT", `/api/entries/${id}`, { ...entry, date: "2026-11-07" }));
    expect((await open(list)).items[0]?.done).toEqual({ date: "2026-11-07", entryId: id });
    await ok(send("DELETE", `/api/entries/${id}`));
    expect((await open(list)).items[0]?.done).toEqual({ date: "2026-11-06", entryId: null });
  });
});

describe("plain words on a list", () => {
  const addLine = async (list: { id: string }, line: string, more: Partial<ListItemAdd> = {}) => {
    const page = await ok<ListPageDTO>(put(list, { line, ...more }));
    const item = page.items.find((one) => one.line === line.trim());
    if (!item) throw new Error(`${line} is not on the list`);
    return item;
  };

  it("need nothing in the log, and leave nothing there", async () => {
    const list = await newList({ name: "Packing", ticksOff: true });
    await addLine(list, "Passport", { note: "In the blue folder" });
    const charger = await addLine(list, "  Phone charger ");
    await ok(change(list, charger.id, { done: { date: "2026-12-21" } }));
    const page = await open(list);
    expect(page).toMatchObject({ count: 1, done: 1 });
    expect(page.items).toMatchObject([
      { line: "Phone charger", done: { date: "2026-12-21", entryId: null }, maybeDone: null },
      // An app that does not know plain words shows them as a name.
      { line: "Passport", note: "In the blue folder", done: null, data: {}, tags: [], thing: { id: page.items[1]?.id, name: "Passport", times: 0, last: null, lists: [] } },
    ]);
    expect((await ok<ThingDTO[]>(ctx.get("/api/things", { cookie }))).some((thing) => thing.name === "Passport")).toBe(false);
    expect((await search("passport")).things).toEqual([]);
    await add(list, fresh("work", "A book for the train"));
    expect((await open(list)).items.map(({ line }) => line)).toEqual([null, "Phone charger", "Passport"]);
  });

  it("are there once, whatever the capitals, and can be put right", async () => {
    const list = await newList({ name: "Gift ideas" });
    const item = randomUUID();
    for (let i = 0; i < 2; i++) await ok(put(list, { line: "Wool blanket" }, item));
    expect(await refusal(put(list, { line: "wool BLANKET" }))).toEqual({ status: 409, error: '"Wool blanket" is already on this list.' });
    const book = await add(list, fresh("work", "The Gift of Rain"));
    expect(await refusal(put(list, { line: "the gift of rain" }))).toMatchObject({ status: 409, error: '"The Gift of Rain" is already on this list.' });

    expect(names(await ok<ListPageDTO>(change(list, item, { line: "Wool blanket for Mom", note: "The green one" })))).toEqual(["The Gift of Rain", "Wool blanket for Mom"]);
    expect(names(await ok<ListPageDTO>(change(list, item, { line: "wool blanket for mom" })))).toEqual(["The Gift of Rain", "wool blanket for mom"]);
    expect((await change(list, item, { line: "The gift of rain" })).status).toBe(409);
    // What is in the log is called what it is called there.
    expect((await change(list, book.id, { line: "Another title" })).status).toBe(400);
    expect((await put(list, {})).status).toBe(400);
    expect((await put(list, { line: "Both", thingId: book.thing.id })).status).toBe(400);
    expect((await put(list, { line: "   " })).status).toBe(400);
  });

  it("have a place on a ranked list, and are never asked about", async () => {
    const list = await newList({ name: "Best walks", ranked: true });
    const [river, lake] = [await add(list, fresh("place", "River path"), { found: { reaction: "loved" } }), await add(list, fresh("place", "Lake loop"), { found: { reaction: "loved" } })];
    const alley = await addLine(list, "The alley behind the bakery");
    expect(names(await open(list)).at(-1)).toBe("The alley behind the bakery");
    await ok(change(list, alley.id, { before: (await open(list)).items[0]?.id ?? null }));
    const hill = await add(list, fresh("place", "Hill steps"), { found: { reaction: "loved" } });
    const page = await open(list);
    expect(page.items[0]).toMatchObject({ line: "The alley behind the bakery", against: [] });
    const asked = page.items.find(({ id }) => id === hill.id)?.against ?? [];
    expect(asked.length).toBeGreaterThan(0);
    expect(asked).not.toContain(alley.id);
    // Answers put things where they belong with the plain words in between.
    const after = await ok<ListPageDTO>(change(list, hill.id, { compared: { with: river.id, was: "better" } }));
    const at = (id: string) => after.items.findIndex((item) => item.id === id);
    expect(at(hill.id)).toBeLessThan(at(river.id));
    expect(after.items).toHaveLength(4);

    expect((await change(list, alley.id, { found: { reaction: "loved" } })).status).toBe(400);
    expect((await change(list, alley.id, { compared: { with: lake.id, was: "better" } })).status).toBe(400);
    expect((await change(list, lake.id, { compared: { with: alley.id, was: "better" } })).status).toBe(409);
    expect((await put(list, { line: "A stroll", found: { reaction: "loved" } })).status).toBe(400);
  });

  it("are found by the list they are on", async () => {
    const list = await newList({ name: "For the cabin" });
    await addLine(list, "Board games and candles");
    expect((await search("candle")).lists.map(({ name }) => name)).toEqual(["For the cabin"]);
    expect((await ok<LogDTO>(ctx.get("/api/log?q=candle", { cookie: otherCookie }))).lists).toEqual([]);
  });
});

describe("lists in the search", () => {
  it("are found by name, and a title says which lists it is on", async () => {
    const list = await newList({ name: "Rainy day films", ticksOff: true, description: "For when it pours" });
    const film = fresh("work", "Singin' in the Rain");
    await add(list, film);
    const found = await search("rain");
    expect(found.lists.map((one) => one.name)).toEqual(["Rainy day films"]);
    expect(found.things.find((thing) => thing.name === film.name)?.lists).toEqual([{ id: list.id, name: "Rainy day films", done: false }]);
    expect((await search("pours")).lists).toHaveLength(1);
    // Looking through one kind of thing, a list is in the way.
    const works = await ok<LogDTO>(ctx.get("/api/log?q=rain&kind=work", { cookie }));
    expect(works.lists).toEqual([]);
  });
});

describe("correcting something in the log", () => {
  const correct = (id: string, body: ThingChange, as = cookie) => send("PUT", `/api/things/${id}`, body, as);

  it("changes its name, its facts and its tags", async () => {
    const list = await newList({ name: "Chicago", suggests: { kind: "place" } });
    const { thing } = await add(list, fresh("place", "Lula Caffe"));
    const page = await ok<ThingPageDTO>(
      correct(thing.id, { name: "Lula Cafe", aliases: ["Lula", "lula", "LULA CAFE"], data: { category: "restaurant", city: "Chicago" }, tags: ["brunch"] }),
    );
    expect(page).toMatchObject({ thing: { name: "Lula Cafe", aliases: ["lula"], data: { category: "restaurant", city: "Chicago" } }, tags: ["brunch"] });
    // The list can be narrowed down by all of it, and the tag finds it.
    expect((await open(list)).items[0]).toMatchObject({ thing: { name: "Lula Cafe" }, data: { city: "Chicago" }, tags: ["brunch"] });
    expect((await search("brunch")).things.map((one) => one.name)).toEqual(["Lula Cafe"]);
    expect((await ok<ThingPageDTO>(correct(thing.id, { name: "Lula Cafe" }))).tags).toEqual([]);
  });

  it("asks before it takes a name that someone else goes by", async () => {
    const list = await newList({ name: "People" });
    const kim = await add(list, fresh("person", "Kim Park"));
    const typo = await add(list, fresh("person", "Kim Prak"));
    const asked = await refusal(correct(typo.thing.id, { name: "kim park" }));
    expect(asked).toMatchObject({ status: 409, sameName: [{ id: typo.thing.id, existing: [{ id: kim.thing.id, name: "Kim Park" }] }] });
    await ok(correct(typo.thing.id, { name: "Kim Park", allowSameName: true }));
    // Settled once, it is not asked again when something else about them changes.
    await ok(correct(typo.thing.id, { name: "Kim Park", data: { relationship: "neighbor" } }));
  });

  it("refuses facts that do not fit, and things of someone else", async () => {
    const list = await newList({ name: "Odd ones" });
    const { thing } = await add(list, fresh("person", "Ira"));
    expect(await refusal(correct(thing.id, { name: "Ira", data: { birthday: "someday" } }))).toMatchObject({ status: 400 });
    expect((await correct(thing.id, { name: "Ira", data: { city: "Rome" } })).status).toBe(400);
    expect((await correct(thing.id, { name: " " })).status).toBe(400);
    expect((await correct(thing.id, { name: "Mine now" }, otherCookie)).status).toBe(404);
  });

  it("lets go of the catalog when a book turns out to be a film", async () => {
    const list = await newList({ name: "Mixed up" });
    const book = fresh("work", "The Hours", { data: { medium: "book", cover: "openlibrary:12", year: 1998 }, catalog: { source: "openlibrary", id: "OL1W" } });
    await add(list, book);
    const same = await ok<ThingPageDTO>(correct(book.id, { name: "The Hours", data: { medium: "book", cover: "openlibrary:12", year: 1999 } }));
    expect(same).toMatchObject({ catalog: { id: "OL1W" }, thing: { data: { cover: "openlibrary:12", year: 1999 } } });
    const film = await ok<ThingPageDTO>(correct(book.id, { name: "The Hours", data: { medium: "movie", cover: "openlibrary:12", year: 2002 } }));
    expect(film.catalog).toBeNull();
    expect(film.thing.data).toEqual({ medium: "movie", year: 2002 });
  });
});
