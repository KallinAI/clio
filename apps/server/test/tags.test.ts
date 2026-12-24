import { randomUUID } from "node:crypto";
import { bySet, type EntryDTO, type EntrySave, linesOf, type ListDTO, type ListPageDTO, type ListSave, type LogDTO, type NewThing, type TagDTO, type TagPageDTO, type TagSave, type TagValueSave, type ThingDTO, type ThingPageDTO } from "@forget-me-not/schema";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { joinEntries } from "../src/assist/join.ts";
import { tagsInUse } from "../src/assist/known.ts";
import { entries, taggingValues, things, user } from "../src/db/schema.ts";
import { createUser } from "../src/users.ts";
import { BASE_URL, createTestContext, type TestContext } from "./helpers.ts";

const OWNER = "owner@example.com";
const OTHER = "other@example.com";

let ctx: TestContext;
let cookie: string;
let otherCookie: string;
let ownerId: string;

beforeAll(async () => {
  ctx = await createTestContext();
  await createUser(ctx.db, { email: OWNER, name: "Owner" });
  await createUser(ctx.db, { email: OTHER, name: "Other" });
  cookie = await ctx.login(OWNER);
  otherCookie = await ctx.login(OTHER);
  const [owner] = await ctx.db.select({ id: user.id }).from(user).where(eq(user.email, OWNER));
  ownerId = owner?.id ?? "";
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
async function refusal(res: Response | Promise<Response>): Promise<{ status: number; error?: string }> {
  const answer = await res;
  return { status: answer.status, ...((await answer.json()) as { error?: string }) };
}

const save = (entry: EntrySave, id: string = randomUUID(), as = cookie) => ok<EntryDTO>(send("PUT", `/api/entries/${id}`, entry, as));
const tagPage = (name: string, as = cookie) => ok<TagPageDTO>(send("GET", `/api/tags/${encodeURIComponent(name)}`, undefined, as));
const setTag = (name: string, details: TagSave["details"], as = cookie) => send("PUT", `/api/tags/${encodeURIComponent(name)}`, { details }, as);
const newList = (list: ListSave, id: string = randomUUID(), as = cookie) => send("PUT", `/api/lists/${id}`, list, as);
const fresh = (kind: NewThing["kind"], name: string, more: Partial<NewThing> = {}): NewThing => ({ id: randomUUID(), kind, name, ...more });
/** What an entry says, as short as it can be compared: "To: Mom". */
const said = ({ tagValues }: Pick<EntryDTO, "tagValues">) => tagValues.map(({ name, thing, words }) => `${name}: ${thing?.name ?? words}`);
const saidOf = (page: TagPageDTO) => page.items.map(({ values }) => said({ tagValues: values }));

/** The details of a tag by name. */
async function detailsOf(name: string, as = cookie): Promise<Record<string, string>> {
  const tag = (await ok<TagDTO[]>(send("GET", "/api/tags", undefined, as))).find((one) => one.name === name);
  if (!tag) throw new Error(`there is no tag ${name}`);
  return Object.fromEntries(tag.details.map((detail) => [detail.name, detail.id]));
}
const value = (tag: string, detail: string, what: Pick<TagValueSave, "thingId" | "words">): TagValueSave => ({ tag, detail, ...what });

describe("the details of a tag", () => {
  it("come with some tags, the first time something is tagged with one", async () => {
    await save({ date: "2026-12-01", title: "Got Mom a blanket", tags: ["gift", "family"] });
    const all = await ok<TagDTO[]>(send("GET", "/api/tags"));
    expect(all.find(({ name }) => name === "gift")).toMatchObject({
      entries: 1,
      details: [
        { name: "What it is", kind: "words" },
        { name: "From", kind: "person" },
        { name: "To", kind: "person" },
        { name: "Occasion", kind: "words" },
      ],
    });
    expect(all.find(({ name }) => name === "family")).toMatchObject({ entries: 1, details: [] });
  });

  it("belong to one tag, however it is written", async () => {
    const entry = await save({ date: "2026-12-02", title: "A scarf from Dana", tags: ["Gift", "GIFT"] });
    expect(entry.tags).toEqual(["gift"]);
    expect((await ok<TagDTO[]>(send("GET", "/api/tags"))).filter(({ name }) => name.toLowerCase() === "gift")).toHaveLength(1);
    expect((await tagPage("GIFT")).items.map(({ title }) => title)).toEqual(["A scarf from Dana", "Got Mom a blanket"]);
  });

  it("are chosen for any tag, and changed later", async () => {
    const [grape, place] = [randomUUID(), randomUUID()];
    const made = await ok<TagPageDTO>(
      setTag("wine", [
        { id: grape, name: "Grape", kind: "words" },
        { id: place, name: "Where", kind: "place" },
      ]),
    );
    expect(made).toMatchObject({ name: "wine", entries: 0, items: [], details: [{ id: grape, name: "Grape" }, { id: place, name: "Where" }] });

    const bar = fresh("place", "The Blue Door");
    const entry = await save({
      date: "2026-12-03",
      title: "That red",
      tags: ["wine"],
      newThings: [bar],
      tagValues: [value("Wine", "where", { thingId: bar.id }), value("wine", "Grape", { words: "Nebbiolo" })],
    });
    // In the order of the details, whatever order they came in.
    expect(said(entry)).toEqual(["Grape: Nebbiolo", "Where: The Blue Door"]);

    // The two trade names, and a third comes in between.
    const rating = randomUUID();
    const changed = await ok<TagPageDTO>(
      setTag("wine", [
        { id: grape, name: "Where", kind: "words" },
        { id: rating, name: "How it was", kind: "words" },
        { id: place, name: "Grape", kind: "place" },
      ]),
    );
    expect(changed.details.map(({ name }) => name)).toEqual(["Where", "How it was", "Grape"]);
    expect(saidOf(changed)).toEqual([["Where: Nebbiolo", "Grape: The Blue Door"]]);

    // A place becomes its name where only words can stand, and what is left out goes.
    const last = await ok<TagPageDTO>(setTag("wine", [{ id: place, name: "Where", kind: "words" }]));
    expect(saidOf(last)).toEqual([["Where: The Blue Door"]]);
    expect(last.items[0]?.values[0]).toMatchObject({ thing: null, words: "The Blue Door" });
  });

  it("are refused when two have one name, or when they belong to another tag", async () => {
    expect(
      await refusal(
        setTag("tea", [
          { id: randomUUID(), name: "Sort", kind: "words" },
          { id: randomUUID(), name: "sort", kind: "words" },
        ]),
      ),
    ).toMatchObject({ status: 400 });
    const gift = await detailsOf("gift");
    expect(await refusal(setTag("tea", [{ id: gift.From ?? "", name: "From", kind: "person" }]))).toMatchObject({ status: 400 });
    expect(await refusal(setTag("tea", [{ id: gift.From ?? "", name: "From", kind: "person" }], otherCookie))).toMatchObject({ status: 400 });
    expect((await tagPage("gift")).details.map(({ name }) => name)).toEqual(["What it is", "From", "To", "Occasion"]);
  });
});

describe("what an entry says for them", () => {
  it("can be said the first time a tag is used", async () => {
    const entry = await save({ date: "2026-11-01", title: "Saw The National", tags: ["concert"], tagValues: [value("concert", "Who played", { words: "The National" })] });
    expect(said(entry)).toEqual(["Who played: The National"]);
  });

  it("is someone from the log, or words", async () => {
    const mom = fresh("person", "Mom");
    const id = randomUUID();
    const entry = await save(
      {
        date: "2025-12-24",
        title: "Gave Mom a wool blanket",
        tags: ["gift"],
        newThings: [mom],
        tagValues: [
          value("gift", "From", { words: "me" }),
          value("gift", "From", { words: "Me" }),
          value("gift", "To", { thingId: mom.id }),
          value("gift", "What it is", { words: "Wool blanket" }),
          value("gift", "Occasion", { words: "Christmas" }),
        ],
      },
      id,
    );
    expect(said(entry)).toEqual(["What it is: Wool blanket", "From: me", "To: Mom", "Occasion: Christmas"]);
    expect(entry.tagValues[2]).toMatchObject({ tag: "gift", detailId: (await detailsOf("gift")).To, kind: "person", thing: { id: mom.id, kind: "person", name: "Mom" }, words: null });

    // An app that does not know of them changes the title and leaves them alone.
    expect(said(await save({ date: "2025-12-24", title: "A blanket for Mom", tags: ["gift", "family"] }, id))).toHaveLength(4);
    // With the tag they go.
    expect(said(await save({ date: "2025-12-24", title: "A blanket for Mom", tags: ["family"] }, id))).toEqual([]);
    expect(said(await save({ date: "2025-12-24", title: "A blanket for Mom", tags: ["family", "gift"] }, id))).toEqual([]);
    // Someone you added yourself stays in the log.
    expect((await ok<ThingDTO[]>(send("GET", "/api/things?kind=person"))).map(({ name }) => name)).toContain("Mom");
  });

  it("fits the detail, and something new has to be used", async () => {
    const place = fresh("place", "The Corner Shop");
    const entry = { date: "2026-12-04", title: "A lamp", tags: ["gift"] };
    expect(await refusal(send("PUT", `/api/entries/${randomUUID()}`, { ...entry, newThings: [place], tagValues: [value("gift", "From", { thingId: place.id })] }))).toMatchObject({
      status: 400,
      error: expect.stringContaining("The Corner Shop") as unknown,
    });
    expect(await refusal(send("PUT", `/api/entries/${randomUUID()}`, { ...entry, tagValues: [value("gift", "To", { thingId: randomUUID() })] }))).toMatchObject({ status: 400 });
    expect(await refusal(send("PUT", `/api/entries/${randomUUID()}`, { ...entry, newThings: [fresh("person", "Nobody")] }))).toMatchObject({ status: 400 });
    expect(await refusal(send("PUT", `/api/entries/${randomUUID()}`, { ...entry, tagValues: [{ tag: "gift", detail: "From" }] }))).toMatchObject({ status: 400 });
  });

  it("is left out for a tag it does not have, and for a detail that is gone", async () => {
    const without = await save({ date: "2026-12-05", title: "Lunch", tags: ["family"], tagValues: [value("gift", "Occasion", { words: "Christmas" })] });
    expect(said(without)).toEqual([]);
    const gone = await save({ date: "2026-12-05", title: "A mug", tags: ["gift"], tagValues: [value("gift", "Holiday", { words: "Christmas" })] });
    expect(said(gone)).toEqual([]);
  });

  it("is kept when several entries become one, each thing once", async () => {
    const [mom] = (await ok<ThingDTO[]>(send("GET", "/api/things?kind=person"))).filter(({ name }) => name === "Mom");
    const first = await save({ date: "2026-12-06", title: "Mom's present", tags: ["gift"], tagValues: [value("gift", "To", { thingId: mom?.id ?? "" }), value("gift", "What it is", { words: "a kettle" })] });
    const second = await save({
      date: "2026-12-06",
      title: "Wrapped the kettle",
      tags: ["gift"],
      tagValues: [value("gift", "To", { thingId: mom?.id ?? "" }), value("gift", "What it is", { words: "A kettle" }), value("gift", "Occasion", { words: "her birthday" })],
    });
    const joined = await ctx.db.transaction((tx) => joinEntries(tx, ownerId, [first.id, second.id]));
    expect(said(await ok<EntryDTO>(send("GET", `/api/entries/${joined}`)))).toEqual(["What it is: a kettle", "To: Mom", "Occasion: her birthday"]);
  });

  it("holds on to someone the assistant made for it, and lets go with it", async () => {
    const nora = randomUUID();
    await ctx.db.insert(things).values({ id: nora, ownerId, kind: "person", name: "Nora", source: "note" });
    const id = randomUUID();
    await save({ date: "2026-12-07", title: "Socks", tags: ["gift"], links: [{ thingId: nora, role: "mentioned" }], tagValues: [value("gift", "From", { thingId: nora })] }, id);
    const there = async () => (await ctx.db.select({ id: things.id }).from(things).where(eq(things.id, nora))).length === 1;
    await save({ date: "2026-12-07", title: "Socks", tags: ["gift"] }, id);
    expect(await there()).toBe(true);
    await save({ date: "2026-12-07", title: "Socks", tags: [] }, id);
    expect(await there()).toBe(false);
  });
});

describe("an entry that tells of several things with a tag", () => {
  const nameOf = async (name: string) => (await ok<ThingDTO[]>(send("GET", "/api/things?kind=person"))).find((one) => one.name === name)?.id ?? "";
  const scarf = [value("gift", "What it is", { words: "scarf" }), value("gift", "From", { words: "me" })];
  const record = [value("gift", "What it is", { words: "record" }), value("gift", "From", { words: "Theo" }), value("gift", "To", { words: "me" })];
  const inSet = (set: number, values: TagValueSave[]) => values.map((one) => ({ ...one, set }));
  /** What is said of each of them. */
  const sets = ({ tagValues }: EntryDTO) => bySet(tagValues).map((its) => [its[0]?.set, ...said({ tagValues: its })]);
  const day = { date: "2025-12-25", title: "Presents", tags: ["gift"] };

  it("says for each what goes with it", async () => {
    const to = value("gift", "To", { thingId: await nameOf("Mom") });
    const entry = await save({ ...day, tagValues: [...inSet(1, record), ...inSet(0, [...scarf, to])] });
    expect(sets(entry)).toEqual([[0, "What it is: scarf", "From: me", "To: Mom"], [1, "What it is: record", "From: Theo", "To: me"]]);
    expect((await tagPage("gift")).items.find(({ id }) => id === entry.id)?.values.map(({ set }) => set)).toEqual([0, 0, 0, 1, 1, 1]);
  });

  it("counts them without gaps, each tag by itself, and can say the same of two", async () => {
    const entry = await save({
      ...day,
      tags: ["gift", "concert"],
      tagValues: [...inSet(7, record), ...inSet(3, scarf), ...inSet(3, [value("gift", "From", { words: "ME" })]), value("concert", "Seats", { words: "Row F" }), { ...value("concert", "Who played", { words: "Low" }), set: 2 }],
    });
    expect(entry.tagValues.map(({ tag, name, words, set }) => `${tag} ${set} ${name}: ${words}`)).toEqual([
      "concert 0 Seats: Row F",
      "concert 1 Who played: Low",
      "gift 0 What it is: scarf",
      "gift 0 From: me",
      "gift 1 What it is: record",
      "gift 1 From: Theo",
      "gift 1 To: me",
    ]);
    const both = await save({ ...day, tagValues: [...inSet(0, scarf), ...inSet(1, [value("gift", "What it is", { words: "hat" }), value("gift", "From", { words: "me" })])] });
    expect(sets(both)).toEqual([[0, "What it is: scarf", "From: me"], [1, "What it is: hat", "From: me"]]);
  });

  it("keeps them apart when an app saves it that knows of none", async () => {
    const id = randomUUID();
    const hat = [value("gift", "What it is", { words: "hat" }), value("gift", "From", { words: "me" })];
    const all = [...inSet(0, scarf), ...inSet(1, record), ...inSet(2, hat)];
    const before = sets(await save({ ...day, tagValues: all }, id));
    /** The way such an app has them: a line for each detail, with everything said there. */
    const flat = ["What it is", "From", "To"].flatMap((detail) => all.filter((one) => one.detail === detail).map(({ set: _, ...one }) => one));
    expect(sets(await save({ ...day, title: "Presents!", tagValues: flat }, id))).toEqual(before);
    // One taken off there is off, and one put on goes with the first.
    const changed = [...flat.filter(({ words }) => words !== "Theo"), value("gift", "Occasion", { words: "Christmas" })];
    expect(sets(await save({ ...day, tagValues: changed }, id))).toEqual([[0, "What it is: scarf", "From: me", "Occasion: Christmas"], [1, "What it is: record", "To: me"], [2, "What it is: hat", "From: me"]]);
  });

  it("is as many lines of a list, and is counted that way everywhere", async () => {
    await save({ date: "2025-12-26", title: "Two bottles", tags: ["bottle"], tagValues: [] });
    await ok(setTag("bottle", [{ id: randomUUID(), name: "Name", kind: "words" }]));
    const id = randomUUID();
    expect((await ok<ListPageDTO>(newList({ name: "Bottles", tag: "bottle" }, id))).count).toBe(1);
    // What the entry says for another tag is no line of this one.
    const more = [0, 1, 2, 3, 4].map((set) => ({ ...value("gift", "To", { words: `Friend ${set}` }), set }));
    await save({ date: "2025-12-27", title: "Three more", tags: ["bottle", "gift"], tagValues: [...more, ...[0, 1, 1, 2].map((set, at) => ({ ...value("bottle", "Name", { words: ["Malbec", "Rioja", "Cava", "Port"][at] ?? "" }), set }))] });
    const list = await ok<ListPageDTO>(send("GET", `/api/lists/${id}`));
    expect([list.count, list.tagged?.items.length]).toEqual([4, 2]);
    expect((await ok<ListDTO[]>(send("GET", "/api/lists"))).find((one) => one.id === id)?.count).toBe(4);
    // The tag itself is on two entries.
    expect((await ok<TagDTO[]>(send("GET", "/api/tags"))).find(({ name }) => name === "bottle")?.entries).toBe(2);
    expect((await ok<ListDTO[]>(send("GET", "/api/lists", undefined, otherCookie))).map(({ name }) => name)).toEqual([]);
  });

  it("stays that way when entries become one, and what is one present in both is one still", async () => {
    const join = async (...all: TagValueSave[][]) => {
      const parts: EntryDTO[] = [];
      for (const tagValues of all) parts.push(await save({ ...day, date: "2026-12-06", tagValues }));
      const joined = await ctx.db.transaction((tx) => joinEntries(tx, ownerId, parts.map(({ id }) => id)));
      return sets(await ok<EntryDTO>(send("GET", `/api/entries/${joined}`)));
    };
    expect(await join(scarf, record)).toEqual([[0, "What it is: scarf", "From: me"], [1, "What it is: record", "From: Theo", "To: me"]]);
    const woolly = [value("gift", "What it is", { words: "wool scarf" }), value("gift", "To", { thingId: await nameOf("Mom") })];
    expect(await join([...inSet(0, record), ...inSet(1, scarf)], woolly)).toEqual([[0, "What it is: record", "From: Theo", "To: me"], [1, "What it is: wool scarf", "From: me", "To: Mom"]]);
    // A scarf from somebody else is not that one, however much more is said of it.
    expect(await join(scarf, [value("gift", "What it is", { words: "wool scarf" }), value("gift", "From", { words: "Theo" })])).toEqual([[0, "What it is: scarf", "From: me"], [1, "What it is: wool scarf", "From: Theo"]]);
    // Three of them: what the first two say together is what the third is held against.
    expect(await join(scarf, record, [value("gift", "What it is", { words: "record" }), value("gift", "Occasion", { words: "Christmas" })])).toEqual([[0, "What it is: scarf", "From: me"], [1, "What it is: record", "From: Theo", "To: me", "Occasion: Christmas"]]);
  });
});

describe("a list that fills itself", () => {
  const id = randomUUID();

  it("has everything with its tag, the newest first and what has no date last", async () => {
    await save({ date: "unknown", title: "A watch", tags: ["gift"], tagValues: [value("gift", "What it is", { words: "Watch" })] });
    const list = await ok<ListPageDTO>(newList({ name: "Gifts", tag: "gift" }, id));
    expect(list).toMatchObject({ name: "Gifts", tag: "gift", ranked: false, ticksOff: false, suggests: null, items: [], done: 0 });
    expect(list.count).toBe(list.tagged?.items.flatMap(linesOf).length);
    const dates = list.tagged?.items.map(({ date }) => date) ?? [];
    expect(dates.at(-1)).toBe("unknown");
    expect(dates.slice(0, -1)).toEqual([...dates.slice(0, -1)].sort().reverse());
    expect(list.tagged?.lists).toEqual([{ id, name: "Gifts" }]);

    await save({ date: "2026-12-20", title: "Got a book from Sam", tags: ["gift"] });
    const now = await ok<ListPageDTO>(send("GET", `/api/lists/${id}`));
    expect(now.count).toBe(list.count + 1);
    expect(now.tagged?.items[0]?.title).toBe("Got a book from Sam");
  });

  it("counts people and places with the tag too", async () => {
    const shop = fresh("place", "The Lamp Shop");
    await save({ date: "2026-12-20", title: "Looked at lamps", newThings: [shop], links: [{ thingId: shop.id, role: "at" }] });
    await ok(send("PUT", `/api/things/${shop.id}`, { name: shop.name, tags: ["Lamps"] }));
    await save({ date: "2026-12-20", title: "Bought one", tags: ["lamps"] });
    const list = await ok<ListPageDTO>(newList({ name: "Lamps", tag: "LAMPS" }));
    expect(list).toMatchObject({ tag: "Lamps", count: 2, tagged: { items: [{ title: "Bought one" }], things: [{ name: "The Lamp Shop" }] } });
  });

  it("takes nothing by hand, and has no order", async () => {
    expect(await refusal(send("PUT", `/api/lists/${id}/items/${randomUUID()}`, { line: "A blanket" }))).toMatchObject({ status: 400, error: expect.stringContaining("fills itself") as unknown });
    // An app from before renames it, and knows nothing of the tag.
    const renamed = await ok<ListPageDTO>(newList({ name: "All gifts", ranked: true, ticksOff: true, suggests: { kind: "work", medium: "book" } }, id));
    expect(renamed).toMatchObject({ name: "All gifts", tag: "gift", ranked: false, ticksOff: false, suggests: null });
    expect((await newList({ name: "Gifts", tag: "gift" }, id)).status).toBe(200);
  });

  it("is not made of one that has things on it, and makes a tag that is new", async () => {
    const other = await ok<ListPageDTO>(newList({ name: "Groceries" }));
    await ok(send("PUT", `/api/lists/${other.id}/items/${randomUUID()}`, { line: "Milk" }));
    expect(await refusal(newList({ name: "Groceries", tag: "food" }, other.id))).toMatchObject({ status: 409 });
    const hikes = await ok<ListPageDTO>(newList({ name: "Hikes", tag: "hike" }));
    expect(hikes).toMatchObject({ tag: "hike", count: 0, tagged: { name: "hike", details: [], items: [] } });
  });

  it("leaves everything in the log when it is deleted", async () => {
    const hikes = await ok<ListPageDTO>(newList({ name: "Walks", tag: "walk" }));
    await save({ date: "2026-12-20", title: "Around the lake", tags: ["walk"] });
    await ok(send("DELETE", `/api/lists/${hikes.id}`));
    expect((await tagPage("walk")).items).toHaveLength(1);
  });
});

describe("a tag of your own", () => {
  const put = (name: string, tag: TagSave, as = cookie) => send("PUT", `/api/tags/${encodeURIComponent(name)}`, tag, as);
  const names = async (as = cookie) => (await ok<TagDTO[]>(send("GET", "/api/tags", undefined, as))).map(({ name }) => name);

  it("can say what it is for before anything has it, and keeps that when only the details change", async () => {
    expect(await ok<TagPageDTO>(put("dream", { about: " dreams I had at night " }))).toMatchObject({ name: "dream", about: "dreams I had at night", details: [], entries: 0, others: 0 });
    const which = randomUUID();
    // An app from before sends the details alone.
    expect(await ok<TagPageDTO>(put("dream", { details: [{ id: which, name: "Who was in it", kind: "person" }] }))).toMatchObject({ about: "dreams I had at night", details: [{ id: which }] });
    // And one of the usual ones comes with its details, whatever it is for.
    expect((await ok<TagPageDTO>(put("concert", { about: "only ones I played at" }))).details.map(({ name }) => name)).toEqual(["Who played", "Seats"]);
    expect(await ok<TagPageDTO>(put("dream", { about: "" }))).toMatchObject({ about: null, details: [{ id: which }] });
    expect(await refusal(put("dream", { about: "x".repeat(201) }))).toMatchObject({ status: 400 });
  });

  it("is not looked for in older entries where there is no model to do that", async () => {
    await save({ date: "2026-12-02", title: "Sang in the rain" });
    await ok(send("PUT", "/api/tags/songs", { about: "songs I sang" }));
    expect(await ok(send("GET", "/api/tags/songs/older"))).toMatchObject({ of: 0, seen: 0, found: [], lookedAt: null });
    expect(await refusal(send("POST", "/api/tags/songs/older/look"))).toMatchObject({ status: 409, error: expect.stringContaining("no model to read with") });
    await ok(send("DELETE", "/api/tags/songs"));
  });

  it("can be left to you, and stays so until you say otherwise", async () => {
    expect((await ok<TagPageDTO>(put("money", { about: "what I spend too much on" }))).byHand).toBe(false);
    expect(await ok<TagPageDTO>(put("money", { byHand: true }))).toMatchObject({ byHand: true, about: "what I spend too much on" });
    expect((await ok<TagPageDTO>(put("money", { about: "taxes" }))).byHand).toBe(true);
    const known = async () => (await tagsInUse(ctx.db, ownerId)).find(({ name }) => name === "money");
    expect(await known()).toMatchObject({ byHand: true });
    await put("money", { byHand: false, about: null });
    expect(await known()).toBeUndefined();
    // Nothing has it and nothing is said about it, but that it is left to you still counts.
    await put("money", { byHand: true });
    expect(await known()).toMatchObject({ byHand: true, before: [] });
  });

  it("gets another name everywhere", async () => {
    const list = randomUUID();
    await ok(newList({ name: "Best noodles", ranked: true, suggests: { kind: "place", tag: "Noodles" } }, list));
    await save({ date: "2026-12-18", title: "Hand-pulled ones at the counter", tags: ["noodles"] });
    expect(await ok<TagPageDTO>(put("noodles", { name: "ramen & co" }))).toMatchObject({ name: "ramen & co", entries: 1 });
    expect((await send("GET", "/api/tags/noodles")).status).toBe(404);
    expect((await ok<ListPageDTO>(send("GET", `/api/lists/${list}`))).suggests).toMatchObject({ tag: "ramen & co" });
    // Only the capitals of it.
    expect((await ok<TagPageDTO>(put("ramen & co", { name: "Ramen & Co" }))).name).toBe("Ramen & Co");
    expect(await refusal(put("Ramen & Co", { name: "GIFT" }))).toEqual({ status: 409, error: "You have a tag #gift already." });
    for (const name of ["one, two", "#noodles", " "]) expect(await refusal(put("Ramen & Co", { name })), name).toMatchObject({ status: 400 });
    expect((await names()).filter((name) => /ramen|noodles/i.test(name))).toEqual(["Ramen & Co"]);
    // The answer to a first try was lost: it has that name already, and the rest of the change is made.
    expect(await ok<TagPageDTO>(put("noodles", { name: "Ramen & Co", about: "soups" }))).toMatchObject({ name: "Ramen & Co", about: "soups", entries: 1 });
    expect((await names()).filter((name) => /ramen|noodles/i.test(name))).toEqual(["Ramen & Co"]);
  });

  it("comes off everything when it is deleted, and takes the list along that fills itself from it", async () => {
    const [entry, list] = [await save({ date: "2026-12-19", title: "Slow one along the river", tags: ["running", "river"] }), randomUUID()];
    await ok(newList({ name: "Runs", tag: "running" }, list));
    await put("running", { about: "runs", details: [{ id: randomUUID(), name: "How far", kind: "words" }] });
    expect((await send("DELETE", "/api/tags/running", undefined, otherCookie)).status).toBe(404);
    // The app reads an answer to everything it asks for.
    expect(await ok(send("DELETE", "/api/tags/Running"))).toEqual({ ok: true });
    expect((await send("DELETE", "/api/tags/running")).status).toBe(404);
    expect(await names()).not.toContain("running");
    expect((await send("GET", `/api/lists/${list}`)).status).toBe(404);
    expect(await ok<EntryDTO>(send("GET", `/api/entries/${entry.id}`))).toMatchObject({ title: "Slow one along the river", tags: ["river"], tagValues: [] });
  });
});

describe("who and what is named there", () => {
  it("is found by the search, and on the page of whoever it is, without counting as seen", async () => {
    const aunt = fresh("person", "Aunt Carol");
    const entry = await save({
      date: "2026-12-21",
      title: "A package came",
      tags: ["gift"],
      newThings: [aunt],
      tagValues: [value("gift", "From", { thingId: aunt.id }), value("gift", "To", { words: "me" }), value("gift", "Occasion", { words: "Hanukkah" })],
    });
    const search = async (q: string) => (await ok<LogDTO>(send("GET", `/api/log?${new URLSearchParams({ q })}`))).entries.map(({ id }) => id);
    expect(await search("carol package")).toEqual([entry.id]);
    expect(await search("hanukkah")).toEqual([entry.id]);
    const page = await ok<ThingPageDTO>(send("GET", `/api/things/${aunt.id}`));
    expect(page.entries.map(({ id }) => id)).toEqual([entry.id]);
    expect(page).toMatchObject({ last: null, times: 0 });
  });

  it("is nobody else's", async () => {
    expect(await ok<TagDTO[]>(send("GET", "/api/tags", undefined, otherCookie))).toEqual([]);
    expect((await send("GET", "/api/tags/gift", undefined, otherCookie)).status).toBe(404);
    const theirs = await save({ date: "2026-12-21", title: "A hat", tags: ["gift"], tagValues: [value("gift", "From", { words: "Dana" })] }, randomUUID(), otherCookie);
    expect(said(theirs)).toEqual(["From: Dana"]);
    expect((await detailsOf("gift", otherCookie)).From).not.toBe((await detailsOf("gift")).From);
    expect((await tagPage("gift", otherCookie)).items).toHaveLength(1);
  });

  it("goes with its entry", async () => {
    const [entry] = (await tagPage("gift")).items.filter(({ values }) => values.length > 0);
    await ok(send("DELETE", `/api/entries/${entry?.id}`));
    expect(await ctx.db.select().from(taggingValues).where(eq(taggingValues.targetId, entry?.id ?? ""))).toEqual([]);
    expect(await ctx.db.select().from(entries).where(eq(entries.id, entry?.id ?? ""))).toEqual([]);
  });
});
