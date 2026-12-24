import { randomUUID } from "node:crypto";
import type { AnswerDTO, AskedReading, EntrySave, ListItemAdd, ListPageDTO, ListSave, NewThing } from "@forget-me-not/schema";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Assistant } from "../src/assist/provider.ts";
import { createUser } from "../src/users.ts";
import { createTestContext, type TestContext } from "./helpers.ts";

const TODAY = "2026-12-22";
const BLANK: AskedReading = { want: "list", show: "entries", did: "anything", names: [], workMedium: null, reaction: null, progress: null, from: null, to: null, words: [] };
const named = (kind: AskedReading["names"][number]["kind"], ...names: string[]) => names.map((name) => ({ kind, name }));

let ctx: TestContext;
let cookie: string;
let reply: AskedReading = BLANK;
const model: Assistant = { provider: "test", model: "stand-in", extract: async () => ({ value: reply, model: "stand-in", usage: null }) };

async function send(method: string, path: string, body: unknown, as = cookie) {
  const res = await ctx.app.request(path, { method, headers: { "content-type": "application/json", cookie: as }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  return res.json();
}
/** Asks with what a model would have made of the question. */
async function ask(question: string, some: Partial<AskedReading> = {}): Promise<AnswerDTO> {
  reply = { ...BLANK, ...some };
  return (await send("POST", "/api/log/ask", { question, today: TODAY })) as AnswerDTO;
}
const found = (answer: AnswerDTO) => answer.fromLists?.found.map(({ item }) => item.thing.name);

const ids: Record<string, string> = {};
const fresh = (kind: NewThing["kind"], name: string, data: Record<string, unknown> = {}): NewThing => ({ id: (ids[name] ??= randomUUID()), kind, name, data });

beforeAll(async () => {
  ctx = await createTestContext({}, { assistant: model });
  await createUser(ctx.db, { email: "me@example.com", name: "Me" });
  await createUser(ctx.db, { email: "stranger@example.com", name: "Stranger" });
  cookie = await ctx.login("me@example.com");
  const stranger = await ctx.login("stranger@example.com");

  const make = async (save: ListSave, things: (Omit<ListItemAdd, "thingId" | "newThings"> & { thing: NewThing; by?: string })[], as = cookie) => {
    const list = (await send("PUT", `/api/lists/${randomUUID()}`, save, as)) as ListPageDTO;
    for (const { thing, by, ...more } of things) {
      const friend = by && !ids[by] ? [fresh("person", by)] : [];
      await send("PUT", `/api/lists/${list.id}/items/${randomUUID()}`, { thingId: thing.id, newThings: [thing, ...friend], ...(by ? { suggestedBy: ids[by] } : {}), ...more }, as);
    }
  };
  // The newest goes on top, so each list reads from the last one here to the first.
  await make({ name: "To watch", ticksOff: true, suggests: { kind: "work", medium: "movie" } }, [
    { thing: fresh("work", "Arrival", { medium: "movie" }), done: { date: "2026-11-14" } },
    { thing: fresh("work", "Slow Horses", { medium: "tv" }), by: "Dana Whitfield" },
    { thing: fresh("work", "Dune", { medium: "movie", year: 2021 }), by: "Sam Rivera" },
  ]);
  await make({ name: "To read", ticksOff: true, suggests: { kind: "work", medium: "book" } }, [
    { thing: fresh("work", "Medium Raw", { medium: "book", creators: ["Anthony Bourdain"] }), by: "Dana Whitfield", done: { date: "2025-03" } },
    { thing: fresh("work", "Piranesi", { medium: "book" }), by: "Sam Okafor" },
    { thing: fresh("work", "Babel", { medium: "book", creators: ["R. F. Kuang"] }), by: "Sam Rivera" },
  ]);
  await make({ name: "Restaurants to try", ticksOff: true, suggests: { kind: "place", category: "restaurant" } }, [
    { thing: fresh("place", "Uchi", { category: "restaurant", city: "Austin" }), note: "Take Grandma" },
    { thing: fresh("place", "Lula Cafe", { category: "restaurant", city: "Chicago" }) },
    { thing: fresh("place", "Kasama", { category: "restaurant", city: "Chicago" }), by: "Dana Whitfield" },
  ]);
  await send("PUT", `/api/things/${ids.Kasama}`, { name: "Kasama", data: { category: "restaurant", city: "Chicago" }, tags: ["filipino"] });
  await make({ name: "Favorite restaurants", ranked: true, suggests: { kind: "place", category: "restaurant" } }, [
    { thing: fresh("place", "Franklin Barbecue", { category: "restaurant", city: "Austin" }) },
    { thing: fresh("place", "Joe's Diner", { category: "restaurant", city: "Chicago" }) },
    { thing: fresh("place", "Via 313", { category: "restaurant", city: "Austin" }) },
  ]);
  await make({ name: "To read", ticksOff: true, suggests: { kind: "work", medium: "book" } }, [{ thing: { id: randomUUID(), kind: "work", name: "Not mine", data: { medium: "book" } } }], stranger);
});
afterAll(() => ctx?.cleanup());

describe("questions about lists", () => {
  it("says what is on one, in its order, and leaves out what is done", async () => {
    const answer = await ask("What's on my reading list?");
    expect(found(answer)).toEqual(["Babel", "Piranesi"]);
    expect(answer.fromLists).toMatchObject({ after: "what", lists: [{ name: "To read" }], done: false, total: 2, missing: null, unsaid: [] });
    // An app from before this shows the things.
    expect(answer).toMatchObject({ inShort: { type: "found" }, asked: { show: "works" }, entries: [], thingTotal: 2, things: [{ name: "Babel" }, { name: "Piranesi" }] });
  });

  it("goes by who suggested it, whichever of that name", async () => {
    const sam = await ask("What's on my reading list that Sam recommended?", { names: named("person", "Sam") });
    expect(found(sam)).toEqual(["Babel", "Piranesi"]);
    expect(sam.asked.names).toMatchObject([{ name: "sam", things: [{ name: "Sam Okafor" }, { name: "Sam Rivera" }] }]);
    expect(found(await ask("What's on my watch list that Sam recommended?", { names: named("person", "Sam") }))).toEqual(["Dune"]);
  });

  it("looks through every list for what someone suggested, done or not", async () => {
    const dana = await ask("What did Dana recommend?", { names: named("person", "Dana") });
    expect(dana.fromLists?.found.map(({ item, listId }) => [dana.fromLists?.lists.find(({ id }) => id === listId)?.name, item.thing.name, item.done?.date ?? null])).toEqual([
      ["Restaurants to try", "Kasama", null],
      ["To read", "Medium Raw", "2025-03"],
      ["To watch", "Slow Horses", null],
    ]);
    expect(found(await ask("Which books did Dana suggest?", { names: named("person", "Dana") }))).toEqual(["Medium Raw"]);
    expect((await ask("any books Dana suggested that I haven't read yet", { names: named("person", "Dana") })).fromLists).toBeUndefined();
  });

  it("narrows down by city, by tag and by who made it", async () => {
    expect(found(await ask("Which restaurants do I still want to try in Chicago?", { names: named("place", "Chicago") }))).toEqual(["Kasama", "Lula Cafe"]);
    expect(found(await ask("Which filipino restaurants do I want to try?", { words: ["filipino"] }))).toEqual(["Kasama"]);
    expect(found(await ask("Anything by Kuang on my reading list?", { names: named("person", "Kuang") }))).toEqual(["Babel"]);
    expect(found(await ask("Which shows are on my watch list?"))).toEqual(["Slow Horses"]);
  });

  it("says so when nothing on the list has a word, and does not when it is a name", async () => {
    const vegan = await ask("Which vegan restaurants do I want to try?", { words: ["vegan"] });
    expect(vegan.fromLists).toMatchObject({ unsaid: ["vegan"], total: 3 });
    expect(vegan.asked.words).toEqual([]);
    const paris = await ask("Which restaurants do I want to try in Paris?", { names: named("place", "Paris") });
    expect(paris).toMatchObject({ inShort: { type: "nothing" }, asked: { names: [{ name: "paris", things: [] }] }, fromLists: { total: 0, unsaid: [] } });
  });

  it("knows the favorites by their place", async () => {
    const top = await ask("What's my favorite restaurant?");
    expect(top.fromLists?.found.map(({ rank, item }) => [rank, item.thing.name])).toEqual([[1, "Franklin Barbecue"]]);
    expect(found(await ask("What are my top 2 restaurants?"))).toEqual(["Franklin Barbecue", "Joe's Diner"]);
    const austin = await ask("Show me my favorite restaurants in Austin", { names: named("place", "Austin") });
    expect(austin.fromLists?.found.map(({ rank, item }) => [rank, item.thing.name])).toEqual([[1, "Franklin Barbecue"], [3, "Via 313"]]);
  });

  it("answers whether, where, when and who, also about what is done", async () => {
    expect((await ask("Is Arrival on my watch list?", { names: named("work", "Arrival") })).fromLists).toMatchObject({ after: "whether", found: [{ item: { done: { date: "2026-11-14" } } }] });
    const none = await ask("Is Babel on my watch list?", { names: named("work", "Babel") });
    expect(none).toMatchObject({ inShort: { type: "nothing" }, asked: { names: [{ things: [{ name: "Babel" }] }] }, fromLists: { after: "whether", total: 0 } });
    const where = await ask("Which list is Kasama on?", { names: named("place", "Kasama") });
    expect(where.fromLists).toMatchObject({ after: "where", found: [{ item: { thing: { name: "Kasama" } } }] });
    expect((await ask("When did I put Dune on my watch list?", { want: "last", names: named("work", "Dune") })).fromLists).toMatchObject({ after: "when", found: [{ item: { thing: { name: "Dune" } } }] });
    expect((await ask("Who recommended Piranesi?", { names: named("work", "Piranesi") })).fromLists).toMatchObject({ after: "who", found: [{ item: { suggestedBy: { name: "Sam Okafor" } } }] });
  });

  it("counts what is left, and what is done in a time", async () => {
    expect((await ask("How many books are on my reading list?", { want: "count" })).inShort).toEqual({ type: "count", count: 2 });
    expect((await ask("How many things are left on my lists?", { want: "count" })).inShort).toEqual({ type: "count", count: 10 });
    expect(found(await ask("What have I crossed off my watch list?"))).toEqual(["Arrival"]);
    expect(found(await ask("What did I tick off my reading list last year?", { from: "2025-01-01", to: "2025-12-31" }))).toEqual(["Medium Raw"]);
    expect((await ask("What did I tick off my reading list this year?", { from: "2026-01-01", to: TODAY })).fromLists?.total).toBe(0);
  });

  it("has the latest first when it is about what was added", async () => {
    expect(found(await ask("When did I add that restaurant to try?"))).toEqual(["Kasama", "Lula Cafe", "Uchi"]);
    expect(found(await ask("What did I add to my watch list?"))).toEqual(["Dune", "Slow Horses"]);
  });

  it("takes someone's name for a note, and leaves it out when no list knows it", async () => {
    const grandma = await ask("restaurants to try with Grandma", { names: named("person", "Grandma") });
    expect(found(grandma)).toEqual(["Uchi"]);
    const sam = await ask("restaurants to try with Sam", { names: named("person", "Sam") });
    expect(sam).toMatchObject({ asked: { names: [] }, fromLists: { total: 3 } });
  });

  it("says when there is no such list", async () => {
    expect(await ask("What's on my bucket list?")).toMatchObject({ inShort: { type: "nothing" }, fromLists: { missing: "bucket", lists: [], total: 0 } });
  });

  it("asks the log when it may not have been about lists and they have nothing", async () => {
    const answer = await ask("What did Bob recommend?", { names: named("person", "Bob") });
    expect(answer.fromLists).toBeUndefined();
    expect(answer.asked.names).toEqual([{ name: "bob", things: [] }]);
  });
});

describe("questions about plain words on lists", () => {
  beforeAll(async () => {
    const packing = (await send("PUT", `/api/lists/${randomUUID()}`, { name: "Packing", ticksOff: true })) as ListPageDTO;
    for (const line of ["Passport", "Phone charger"]) await send("PUT", `/api/lists/${packing.id}/items/${randomUUID()}`, { line });
    const read = ((await (await ctx.get("/api/lists", { cookie })).json()) as ListPageDTO[]).find(({ name }) => name === "To read");
    await send("PUT", `/api/lists/${read?.id}/items/${randomUUID()}`, { line: "The one about bees" });
  });

  it("finds them on their list, by what they say", async () => {
    const all = await ask("What's on my packing list?");
    expect(found(all)).toEqual(["Phone charger", "Passport"]);
    expect(all.fromLists?.found.map(({ item }) => item.line)).toEqual(["Phone charger", "Passport"]);
    expect(all.thingTotal).toBe(2);
    expect(found(await ask("Is my passport on the packing list?", { words: ["passport"] }))).toEqual(["Passport"]);
  });

  it("takes them for what their list is mostly for", async () => {
    expect(found(await ask("Which books are on my reading list?"))).toEqual(["The one about bees", "Babel", "Piranesi"]);
    expect(found(await ask("Which books are on my lists?"))).not.toContain("Passport");
  });
});

describe("questions about a list that fills itself from a tag", () => {
  beforeAll(async () => {
    await send("PUT", `/api/lists/${randomUUID()}`, { name: "Gifts", tag: "gift" });
    const gift = (date: string, says: Record<string, string | NewThing>, more: Partial<EntrySave> = {}) =>
      send("PUT", `/api/entries/${randomUUID()}`, {
        date,
        tags: ["gift"],
        newThings: Object.values(says).filter((value) => typeof value !== "string"),
        tagValues: Object.entries(says).map(([detail, value]) => ({ tag: "gift", detail, ...(typeof value === "string" ? { words: value } : { thingId: value.id }) })),
        ...more,
      });
    const mom = fresh("person", "Mom", {});
    await gift("2025-12-25", { "What it is": "wool blanket", From: "me", To: mom, Occasion: "Christmas" });
    await gift("2026-06-14", { "What it is": "cast iron pan", From: fresh("person", "Dana Whitfield"), To: "me" }, { title: "The housewarming" });
    await gift("2026-12", { "What it is": "an atlas", To: mom });
    await send("PUT", `/api/lists/${randomUUID()}`, { name: "Date nights", tag: "date night" });
    const uchi = fresh("place", "Uchi", { category: "restaurant", city: "Austin" });
    await send("PUT", `/api/entries/${randomUUID()}`, { date: "2026-10-03", title: "Tasting menu", tags: ["date night"], newThings: [], links: [{ thingId: uchi.id, role: "at" }] });
    await send("PUT", `/api/entries/${randomUUID()}`, { date: "2026-11-07", title: "Dinner by myself", newThings: [], links: [{ thingId: ids.Kasama, role: "at" }] });
  });

  it("says what is on it, the latest first, with the details as its note", async () => {
    const all = await ask("What's on my gifts list?");
    expect(found(all)).toEqual(["An atlas", "Cast iron pan", "Wool blanket"]);
    expect(all.fromLists?.found.map(({ item }) => item.note)).toEqual(["To: Mom", "From: Dana Whitfield · To: me", "From: me · To: Mom · Occasion: Christmas"]);
    expect((await ask("How many things are on my gifts list?", { want: "count" })).inShort).toEqual({ type: "count", count: 3 });
  });

  it("goes by who it was for, by a word and by the time it was", async () => {
    expect(found(await ask("What's on my gifts list for Mom?", { names: named("person", "Mom") }))).toEqual(["An atlas", "Wool blanket"]);
    expect(found(await ask("What's on my gifts list from the housewarming?", { words: ["housewarming"] }))).toEqual(["Cast iron pan"]);
    expect(found(await ask("What was on my gifts list last year?", { from: "2025-01-01", to: "2025-12-31" }))).toEqual(["Wool blanket"]);
    expect((await ask("Is the blanket on my gifts list?", { words: ["blanket"] })).fromLists).toMatchObject({ total: 1 });
  });

  it("asks the log when something was, and what else was part of it", async () => {
    const when = await ask("When did I put the blanket on my gifts list?", { want: "last", words: ["blanket"] });
    expect(when).toMatchObject({ inShort: { type: "when", date: "2025-12-25" }, asked: { words: ["gift", "blanket"] } });
    const where = await ask("Which restaurants are on my date nights list?", { show: "places", did: "went", words: ["date", "nights"] });
    expect(where.fromLists).toBeUndefined();
    expect(where.things.map(({ name }) => name)).toEqual(["Uchi"]);
  });

  it("has a line for each present that an entry tells of", async () => {
    const id = randomUUID();
    await send("PUT", `/api/entries/${id}`, {
      date: "2026-12-12",
      title: "Early Christmas",
      tags: ["gift"],
      tagValues: [["What it is", "sled", 0], ["From", "me", 0], ["To", "Rosa", 0], ["What it is", "thermos", 1], ["From", "Rosa", 1], ["To", "me", 1]].map(([detail, said, set]) => ({ tag: "gift", detail, words: said, set })),
    });
    const all = await ask("What's on my gifts list?");
    expect(found(all)?.slice(0, 2)).toEqual(["Sled", "Thermos"]);
    expect(all.fromLists?.found.map(({ item }) => [item.id, item.note]).slice(0, 2)).toEqual([[id, "From: me · To: Rosa"], [`${id}/1`, "From: Rosa · To: me"]]);
    expect((await ask("How many things are on my gifts list?", { want: "count" })).inShort).toEqual({ type: "count", count: 5 });
    expect(found(await ask("Is the thermos on my gifts list?", { words: ["thermos"] }))).toEqual(["Thermos"]);
  });
});
