import { randomUUID } from "node:crypto";
import type { DayNoteDTO, ListPageDTO, ListSave } from "@forget-me-not/schema";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { joinEntries } from "../src/assist/join.ts";
import { lists, notes } from "../src/db/schema.ts";
import { answer, ctx, day, form, get, labels, lined, listsNow, names, other, ownerId, plain, read, said, send, valueOf, write } from "./note-bench.ts";

/** Making a list by saying so in a note, and putting plain words on one. */

const pageOf = async (name: string) => {
  const list = (await listsNow()).find((one) => one.name === name);
  return list ? get<ListPageDTO>(`/api/lists/${list.id}`) : null;
};
/** What is on a list, from the top, with plain words in quotes and a tick for what is done. */
const on = async (name: string) => (await pageOf(name))?.items.map(({ thing, line, done }) => `${line === null ? thing.name : `"${line}"`}${done ? " done" : ""}`);
const make = (name: string, more: Partial<ListSave> = {}) => send<ListPageDTO>("PUT", `/api/lists/${randomUUID()}`, { name, ticksOff: true, ...more });
const madeOf = (note: DayNoteDTO | undefined) => note?.usedIn.map(({ title, made, thing, list }) => (made ? `made ${title}` : list ? `${thing?.name} on ${title}` : "an entry"));
const words = (list: string | null, ...its: string[]) => its.map((name) => ({ name, list, kind: "other" as const }));

// Every test starts without lists, so that none can be meant that it does not know of.
beforeEach(async () => {
  for (const { id } of await listsNow()) await send("DELETE", `/api/lists/${id}`);
});

describe("a note that asks for a new list", () => {
  const ramen = { name: "Ramen places to try", items: ["Kasama", "Wasabi"], holds: "restaurants" as const };

  it("gets it at once, with what goes on it, and a way back", async () => {
    const date = "2026-06-01";
    lined.newLists.set("ramen places", ramen);
    const note = await write(date, "Start a list of ramen places to try: Kasama, Wasabi");
    const view = await day(date);
    expect(view).toMatchObject({ entries: [], asked: [], notes: [{ id: note.id, status: "used", reading: "done" }] });
    expect(madeOf(view.notes[0])).toEqual(["made Ramen places to try", "Kasama on Ramen places to try", "Wasabi on Ramen places to try"]);
    expect(await pageOf("Ramen places to try")).toMatchObject({ ticksOff: true, ranked: false, suggests: { kind: "place", category: "restaurant" }, items: [{ thing: { name: "Kasama", kind: "place" } }, { thing: { name: "Wasabi" } }] });
    // Nothing happened, so nothing is read for the day.
    expect(read).toEqual([]);

    await send("POST", `/api/notes/${note.id}/own-words`);
    expect(await listsNow()).toEqual([]);
    expect(await names()).not.toContain("Kasama");
    expect(await day(date)).toMatchObject({ entries: [{ title: "Start a list of ramen places to try: Kasama, Wasabi" }], notes: [{ usedIn: [{ title: expect.any(String) }] }] });
  });

  it("is an entry too when it says what happened", async () => {
    const date = "2026-06-02";
    lined.newLists.set("packing for Austin", { name: "Packing for Austin", items: ["Passport", "phone charger"], holds: "something_else" });
    lined.notes.set("Lunch", [form("Lunch with Dana", { people: ["Dana"], how: "in_person" })]);
    const note = await write(date, "Lunch with Dana. New list: packing for Austin. Passport, phone charger");
    const view = await day(date);
    expect(read).toEqual(["Lunch with Dana."]);
    expect(view.entries).toHaveLength(1);
    expect(said(view.entries[0])).toEqual(["with Dana Whitfield in_person"]);
    expect(await on("Packing for Austin")).toEqual(['"Passport"', '"Phone charger"']);
    expect(madeOf(view.notes[0])).toEqual(["an entry", "made Packing for Austin", "Passport on Packing for Austin", "Phone charger on Packing for Austin"]);

    // It is yours once you change it, and then "just my words" leaves it.
    const id = (await listsNow())[0]?.id;
    await send("PUT", `/api/lists/${id}`, { name: "Austin", ticksOff: true });
    await send("POST", `/api/notes/${note.id}/own-words`);
    expect(await on("Austin")).toEqual([]);
  });

  it("does not make one twice: things go on the one that is there", async () => {
    await make("Austin packing list");
    lined.newLists.set("sunscreen", { name: "Packing for Austin", items: ["Sunscreen"], holds: "something_else" });
    const [first] = [await write("2026-06-03", "New list, packing for Austin: sunscreen")];
    expect(await on("Austin packing list")).toEqual(['"Sunscreen"']);
    expect(await listsNow()).toHaveLength(1);
    expect(madeOf((await day("2026-06-03")).notes[0])).toEqual(["Sunscreen on Austin packing list"]);
    // Deleting the list takes the note with it, which said nothing else.
    await send("DELETE", `/api/lists/${(await listsNow())[0]?.id}`);
    expect((await day("2026-06-03")).notes).toMatchObject([{ id: first.id, status: "dismissed" }]);
  });

  it("is asked about when they only think of one", async () => {
    const date = "2026-06-04";
    lined.newLists.set("Portugal", { name: "Places for the Portugal trip", items: [], holds: "places" });
    const text = "We should make a list of places for the Portugal trip.";
    await write(date, text);
    const view = await day(date);
    expect(view.entries).toMatchObject([{ title: text.replace(/\.$/, "") }]);
    expect(view.asked).toMatchObject([{ kind: "list", text: 'Make a list called "Places for the Portugal trip"?', entryId: view.entries[0]?.id }]);
    expect(labels(view.asked[0])).toEqual(["Yes, make it", "No"]);
    await answer(view.asked[0], "make");
    expect(await pageOf("Places for the Portugal trip")).toMatchObject({ suggests: { kind: "place" }, items: [] });
    // With the list there, it says nothing more about the day.
    const after = await day(date);
    expect(after).toMatchObject({ entries: [], asked: [] });
    expect(madeOf(after.notes[0])).toEqual(["made Places for the Portugal trip"]);
    // The way back is the same as for one they asked for outright.
    await send("POST", `/api/notes/${after.notes[0]?.id}/own-words`);
    expect(await day(date)).toMatchObject({ entries: [{ title: text.replace(/\.$/, "") }], asked: [] });
    expect(await listsNow()).toEqual([]);
    await write(date, text);
    await answer((await day(date)).asked[0], "make");
    // There is one now, so it is not asked again.
    await write("2026-06-05", text);
    expect((await day("2026-06-05")).asked).toEqual([]);
    // "No" makes none.
    await send("DELETE", `/api/lists/${(await listsNow())[0]?.id}`);
    await write("2026-06-06", text);
    await answer((await day("2026-06-06")).asked[0], "none");
    expect(await listsNow()).toEqual([]);
    expect((await day("2026-06-06")).entries).toHaveLength(1);
  });

  it("asks which one a name means before it goes on the new list, and keeps the note until then", async () => {
    const date = "2026-06-07";
    const [one, two] = [randomUUID(), randomUUID()];
    const newThings = [{ id: one, kind: "place", name: "Lula", data: { city: "Chicago" } }, { id: two, kind: "place", name: "Lula", data: { city: "Lisbon" }, allowSameName: true }];
    await send("PUT", `/api/entries/${randomUUID()}`, { date: "2019-05-13", title: "Two of a name", newThings, links: [one, two].map((thingId) => ({ role: "mentioned", thingId })) }, 201);
    lined.newLists.set("brunch", { name: "Brunch places", items: ["Lula", "Cellar Door"], holds: "restaurants" });
    await write(date, "Start a list of brunch places: Lula, Cellar Door");
    const view = await day(date);
    expect(await on("Brunch places")).toEqual(["Cellar Door"]);
    expect(view.asked).toMatchObject([{ kind: "which", text: 'Which "Lula" do you mean?' }]);
    expect(view.entries).toHaveLength(1);
    await answer(view.asked[0], one);
    expect((await pageOf("Brunch places"))?.items.map(({ thing }) => thing.id)).toContain(one);
    expect((await day(date)).entries).toEqual([]);
  });

  it("takes one of the usual lists along again that was only made for what goes back", async () => {
    const dune = [{ name: "Dune", list: "To watch", workMedium: "movie" as const }];
    lined.lists.set("Dune", dune);
    const note = await write("2026-06-10", "Add Dune to my watch list");
    expect(await on("To watch")).toEqual(["Dune"]);
    await send("POST", `/api/notes/${note.id}/own-words`);
    expect(await listsNow()).toEqual([]);

    // Something else is on it by then, so it stays.
    const again = await write("2026-06-11", "Add Dune to my watch list");
    lined.lists.set("Heat", [{ name: "Heat", list: "To watch", workMedium: "movie" }]);
    await write("2026-06-11", "Add Heat to my watch list");
    expect(await on("To watch")).toEqual(["Heat", "Dune"]);
    await send("POST", `/api/notes/${again.id}/own-words`);
    expect(await on("To watch")).toEqual(["Heat"]);
  });

  it("is left alone when the note is read again, even after you deleted the list", async () => {
    const date = "2026-06-08";
    lined.newLists.set("cabin", { name: "Cabin weekend", items: ["firewood"], holds: "something_else" });
    lined.notes.set("Lunch", [form("Lunch with Dana", { people: ["Dana"], how: "in_person" })]);
    const note = await write(date, "Lunch with Dana. Start a list called cabin weekend: firewood");
    expect(await on("Cabin weekend")).toEqual(['"Firewood"']);
    await send("DELETE", `/api/lists/${(await listsNow())[0]?.id}`);
    await ctx.db.update(notes).set({ readState: "waiting" }).where(eq(notes.id, note.id));
    await ctx.settled();
    expect(await listsNow()).toEqual([]);
    expect((await day(date)).entries).toHaveLength(1);
  });

  it("is nobody else's", async () => {
    lined.newLists.set("cabin", { name: "Cabin weekend", items: ["firewood"], holds: "something_else" });
    await write("2026-06-09", "Start a list called cabin weekend: firewood");
    expect(await send("GET", "/api/lists", undefined, 200, other)).toEqual([]);
    expect(await ctx.db.select({ ownerId: lists.ownerId }).from(lists)).toEqual([{ ownerId }]);
  });
});

describe("a list that fills itself", () => {
  const tagOf = async (name: string) => (await listsNow()).find((one) => one.name === name)?.tag;
  /** What is on it from this day, with what each says for the details of the tag. */
  const tagged = async (name: string, date: string) => (await pageOf(name))?.tagged?.items.filter((item) => item.date === date).map(({ title, values }) => [title, ...values.map(({ thing, words: its }) => thing?.name ?? its)].join(", "));
  const gifts = () => send("PUT", `/api/lists/${randomUUID()}`, { name: "Gifts", tag: "gift" });

  it("is made by saying so, with everything on it that has the tag, and can be taken back", async () => {
    lined.notes.set("Got Dana", [form("A teapot for Dana")]);
    lined.tags.set("Got Dana", ["gift"]);
    lined.details.set("Got Dana", { "What it is": ["a teapot"], To: ["Dana"] });
    await write("2026-08-01", "Got Dana a teapot");
    const note = await write("2026-08-02", "Make a list of all my gifts");
    expect(await tagOf("Gifts")).toBe("gift");
    expect(await tagged("Gifts", "2026-08-01")).toEqual(["Got Dana a teapot, teapot, Dana Whitfield"]);
    const view = await day("2026-08-02");
    expect(view).toMatchObject({ entries: [], asked: [], notes: [{ status: "used" }] });
    expect(view.notes[0]?.usedIn).toMatchObject([{ title: "Gifts", made: true, tag: "gift" }]);

    // One is enough, whatever it is called.
    await write("2026-08-03", "Start a list of all the presents we've gotten");
    expect((await listsNow()).map(({ name }) => name)).toEqual(["Gifts"]);
    expect((await day("2026-08-03")).entries).toHaveLength(1);

    await send("POST", `/api/notes/${note.id}/own-words`);
    expect(await listsNow()).toEqual([]);
    expect((await day("2026-08-02")).entries).toMatchObject([{ title: "Make a list of all my gifts", tags: [] }]);
  });

  it("takes what they want on it as something of that day, with the tag", async () => {
    await gifts();
    lined.details.set("A blanket for Mom", { "What it is": ["a blanket"], From: ["me"], To: ["Mom"] });
    const before = await names();
    const note = await write("2026-08-04", "add a blanket for Mom to my gifts list");
    const [entry] = (await day("2026-08-04")).entries;
    expect(entry).toMatchObject({ title: "A blanket for Mom", tags: ["gift"], links: [], filledIn: true });
    expect(await tagged("Gifts", "2026-08-04")).toEqual(["A blanket for Mom, blanket, me, Mom"]);
    // Nothing else happened, so nothing is read for the day, and nobody is made of a name in it.
    expect(read).toEqual([]);
    expect(await names()).toEqual(before);

    await send("POST", `/api/notes/${note.id}/own-words`);
    expect((await day("2026-08-04")).entries).toMatchObject([{ title: "add a blanket for Mom to my gifts list", tags: [] }]);
    expect(await tagged("Gifts", "2026-08-04")).toEqual([]);
  });

  it("gets what was told just before, and leaves the rest of the day alone", async () => {
    await gifts();
    lined.notes.set("Dana gave", [form("Dana gave me a scarf", { people: ["Dana"], how: "in_person" })]);
    lined.details.set("Dana gave", { "What it is": ["a scarf"], From: ["Dana"], To: ["me"] });
    await write("2026-08-05", "Dana gave me a scarf. Put it on my gifts list.");
    const [entry, none] = (await day("2026-08-05")).entries;
    expect(none).toBeUndefined();
    expect(said(entry)).toEqual(["with Dana Whitfield in_person"]);
    expect(entry).toMatchObject({ title: "Dana gave me a scarf", tags: ["gift"] });
    expect(await tagged("Gifts", "2026-08-05")).toEqual(["Dana gave me a scarf, scarf, Dana Whitfield, me"]);

    lined.notes.set("Lunch", [form("Lunch with Dana", { people: ["Dana"], how: "in_person" })]);
    lined.details.set("A kite for Leo", { "What it is": ["a kite"], To: ["Leo"] });
    await write("2026-08-06", "Lunch with Dana. Add a kite for Leo to my gifts list");
    const entries = (await day("2026-08-06")).entries;
    expect(entries.map(({ title, tags }) => [title, ...tags])).toEqual([["Lunch with Dana"], ["A kite for Leo", "gift"]]);
    expect(entries.map(said)).toEqual([["with Dana Whitfield in_person"], []]);
  });

  it("is made with something on it in one go", async () => {
    lined.details.set("The blanket I gave Mom", { "What it is": ["the blanket"], From: ["I"], To: ["Mom"] });
    await write("2026-08-07", "Make a list of all my gifts and add the blanket I gave Mom");
    expect(await tagged("Gifts", "2026-08-07")).toEqual(["The blanket I gave Mom, blanket, me, Mom"]);
    expect(madeOf((await day("2026-08-07")).notes[0])).toEqual(["an entry", "made Gifts"]);
  });

  it("goes by another name when there is a list called that which things are put on", async () => {
    await make("Gifts");
    await write("2026-08-08", "Make a list of all my gifts");
    expect((await listsNow()).map(({ name, tag }) => [name, tag]).sort()).toEqual([["All gifts", "gift"], ["Gifts", null]]);
  });

  it("is asked about when they only think of one", async () => {
    await write("2026-08-09", "We should make a list of all our trips");
    const view = await day("2026-08-09");
    expect(view.entries).toHaveLength(1);
    expect(view.asked).toMatchObject([{ kind: "list", text: 'Make a list called "Trips"?' }]);
    await answer(view.asked[0], "make");
    expect(await tagOf("Trips")).toBe("travel");
    expect((await day("2026-08-09")).entries).toEqual([]);
    // There is one now, so it is not asked again.
    await write("2026-08-10", "We should make a list of all our trips");
    expect((await day("2026-08-10")).asked).toEqual([]);
  });
});

describe("plain words in a note", () => {
  it("start the list they name, as long as no other could be meant", async () => {
    await make("To read", { suggests: { kind: "work", medium: "book" } });
    lined.lists.set("milk", words("Shopping list", "milk", "eggs"));
    await write("2026-07-01", "add milk and eggs to the shopping list");
    expect(await on("Shopping list")).toEqual(['"Milk"', '"Eggs"']);
    expect(await day("2026-07-01")).toMatchObject({ entries: [], asked: [], notes: [{ status: "used" }] });
    lined.lists.set("bread", words("Shopping list", "bread"));
    await write("2026-07-02", "add bread to the shopping list");
    // The newest on top.
    expect(await on("Shopping list")).toEqual(['"Bread"', '"Milk"', '"Eggs"']);
  });

  it("come off again one note at a time, and the list goes with the last of them", async () => {
    const date = "2026-07-11";
    await make("To read", { suggests: { kind: "work", medium: "book" } });
    lined.notes.set("Had lunch", [form("Lunch with Dana", { people: ["Dana"], how: "in_person" })]);
    lined.lists.set("milk", words("Shopping list", "milk", "eggs"));
    lined.lists.set("matches", words("Shopping list", "matches"));
    const first = await write(date, "Had lunch with Dana and put milk and eggs on the shopping list");
    const second = await write(date, "Add matches to the shopping list");
    expect(await on("Shopping list")).toEqual(['"Matches"', '"Milk"', '"Eggs"']);
    await send("POST", `/api/notes/${second.id}/own-words`);
    expect(await on("Shopping list")).toEqual(['"Milk"', '"Eggs"']);
    await send("POST", `/api/notes/${first.id}/own-words`);
    expect(await on("Shopping list")).toBeUndefined();
    expect((await day(date)).entries).toHaveLength(2);
  });

  it("are asked about once, all of them, when another list may be meant", async () => {
    const date = "2026-07-03";
    await make("Groceries");
    await make("To read", { suggests: { kind: "work", medium: "book" } });
    lined.lists.set("milk", words("Shopping list", "milk", "eggs"));
    await write(date, "add milk and eggs to the shopping list");
    const [question, ...more] = (await day(date)).asked;
    expect(more).toEqual([]);
    expect(question).toMatchObject({ kind: "list", text: 'Which list do "Milk" and "Eggs" go on?' });
    expect(labels(question)).toEqual(["Groceries", 'A new one, "Shopping list"', "Not on a list"]);
    await answer(question, valueOf(question, "Groceries"));
    expect(await on("Groceries")).toEqual(['"Milk"', '"Eggs"']);
    expect(await day(date)).toMatchObject({ entries: [], asked: [] });

    await write("2026-07-04", "add milk and eggs to the shopping list");
    const [again] = (await day("2026-07-04")).asked;
    await answer(again, valueOf(again, "A new one"));
    expect(await on("Shopping list")).toEqual(['"Milk"', '"Eggs"']);
    expect(madeOf((await day("2026-07-04")).notes[0])).toEqual(["made Shopping list", "Milk on Shopping list", "Eggs on Shopping list"]);
  });

  it("are wanted again once they were ticked off", async () => {
    await make("Groceries");
    lined.lists.set("milk", words("Groceries", "milk"));
    lined.lists.set("eggs", words("Groceries", "eggs"));
    await write("2026-07-05", "add milk to the groceries");
    await write("2026-07-05", "add eggs to the groceries");
    const page = await pageOf("Groceries");
    const milk = page?.items.find(({ line }) => line === "Milk");
    await send("PATCH", `/api/lists/${page?.id}/items/${milk?.id}`, { done: { date: "2026-07-06" }, note: "The oat one" });
    expect(await on("Groceries")).toEqual(['"Eggs"', '"Milk" done']);
    await write("2026-07-07", "add milk to the groceries");
    expect(await on("Groceries")).toEqual(['"Milk"', '"Eggs"']);
    // What you wrote next to it is about milk, not about that day.
    expect((await pageOf("Groceries"))?.items[0]).toMatchObject({ note: "The oat one", done: null });
    // It is on there still, so that note has nothing to add, and stays what it says.
    await write("2026-07-08", "add milk to the groceries");
    expect(await on("Groceries")).toEqual(['"Milk"', '"Eggs"']);
    expect((await day("2026-07-08")).entries).toMatchObject([{ title: "add milk to the groceries" }]);
  });

  it("make nobody new, and remember who said so when you know them", async () => {
    await make("Gift ideas");
    lined.lists.set("kettle", words("Gift ideas", "kettle"));
    lined.lists.set("teapot", words("Gift ideas", "teapot"));
    await write("2026-07-09", "Dana says Sam needs a kettle, add the kettle to the gift ideas");
    await write("2026-07-09", "Marcus says a teapot is better, put a teapot on the gift ideas");
    expect((await pageOf("Gift ideas"))?.items.map(({ line, suggestedBy }) => [line, suggestedBy?.name ?? null])).toEqual([["Teapot", null], ["Kettle", "Dana Whitfield"]]);
    expect(await names()).not.toContain("Marcus");
  });

  it("do not take the entry of another note along when their question is answered", async () => {
    const date = "2026-07-10";
    await make("Groceries");
    lined.lists.set("sriracha", words("Shopping list", "sriracha"));
    lined.notes.set("Dinner", [form("Dinner with Dana", { people: ["Dana"], how: "in_person", ate: plain("noodles") })]);
    await write(date, "Dinner with Dana, noodles with too much sriracha");
    await write(date, "Put sriracha on the shopping list");
    const [dinner, asking] = (await day(date)).entries;
    await ctx.db.transaction((tx) => joinEntries(tx, ownerId, [dinner?.id ?? "", asking?.id ?? ""]));
    const question = (await day(date)).asked.find(({ choices }) => choices.some(({ label }) => label === "Groceries"));
    await answer(question, valueOf(question, "Groceries"));
    const { entries } = await day(date);
    expect(entries).toHaveLength(1);
    expect(said(entries[0])).toContain("with Dana Whitfield in_person");
    expect(await on("Groceries")).toEqual(['"Sriracha"']);
  });
});
