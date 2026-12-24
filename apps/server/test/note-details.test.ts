import { randomUUID } from "node:crypto";
import { bySet, type EntryDTO, linesOf, type ListPageDTO, type TagPageDTO } from "@clio/schema";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { READING_VERSION, readBetter } from "../src/assist/fill.ts";
import { tagsInUse } from "../src/assist/known.ts";
import { goOver } from "../src/assist/night.ts";
import { AssistantProblem } from "../src/assist/provider.ts";
import { notes } from "../src/db/schema.ts";
import { answer, assistant, ctx, day, form, get, known, labels, lined, names, ownerId, read, send, valueOf, write } from "./note-bench.ts";

/** What Clio fills in for the details of a tag when it reads a note: "Got Mom a blanket for Christmas" says what, from whom, to whom and for what. */

const details = (entry: Pick<EntryDTO, "tagValues"> | undefined) => entry?.tagValues.map(({ name, thing, words }) => `${name}: ${thing ? `[${thing.name}]` : words}`) ?? [];
const only = async (date: string) => (await day(date)).entries[0];
const teapot = { "What it is": ["a teapot"], From: ["me"], To: ["Dana"], Occasion: ["her birthday"] };

describe("the details of a tag", () => {
  it("are filled in with the tag, and are on its page and on a list of it", async () => {
    lined.notes.set("Got Dana a teapot", [form("A teapot for Dana", { people: ["Dana"], how: null })]);
    lined.tags.set("Got Dana a teapot", ["gift"]);
    lined.details.set("Got Dana a teapot", teapot);
    await write("2025-02-03", "Got Dana a teapot for her birthday");
    const entry = await only("2025-02-03");
    // Dana as the log knows her, and whoever writes stays "me".
    expect(details(entry)).toEqual(["What it is: teapot", "From: me", "To: [Dana Whitfield]", "Occasion: birthday"]);
    expect(entry).toMatchObject({ filledIn: true, tags: ["gift"] });

    const page = await get<TagPageDTO>("/api/tags/gift");
    expect(page.items.map(({ id }) => id)).toEqual([entry?.id]);
    const listId = randomUUID();
    await send("PUT", `/api/lists/${listId}`, { name: "Gifts", description: null, ranked: false, ticksOff: false, suggests: null, tag: "gift" });
    const list = await get<ListPageDTO>(`/api/lists/${listId}`);
    expect(list.tagged?.items[0]?.values.map(({ thing, words }) => thing?.name ?? words)).toEqual(["teapot", "me", "Dana Whitfield", "birthday"]);
    await send("DELETE", `/api/lists/${listId}`);
  });

  it("name whoever is new on the entry, and make nobody for themselves", async () => {
    lined.notes.set("Lunch with Tessa", [form("Lunch with Tessa", { people: ["Tessa"], how: "in_person" })]);
    lined.tags.set("Lunch with Tessa", ["gift"]);
    lined.details.set("Lunch with Tessa", { "What it is": ["a scarf"], From: ["Tessa"], To: ["me"] });
    await write("2025-02-04", "Lunch with Tessa, she brought me a scarf");
    expect(details(await only("2025-02-04"))).toEqual(["What it is: scarf", "From: [Tessa]", "To: me"]);

    lined.notes.set("Mailed", [form("Mailed the package")]);
    lined.tags.set("Mailed", ["gift"]);
    lined.details.set("Mailed", { "What it is": ["the quilt"], To: ["Aunt Carol", "Dana's baby"] });
    await write("2025-02-05", "Mailed the quilt to Aunt Carol, and socks for Dana's baby");
    // Dana's baby is not Dana.
    expect(details(await only("2025-02-05"))).toEqual(["What it is: quilt", "To: Aunt Carol", "To: Dana's baby"]);
    expect(await names()).not.toContain("Aunt Carol");
  });

  it("say who it was once that is clear", async () => {
    lined.notes.set("Gave Sam", [form("A scarf for Sam", { people: ["Sam"], how: "in_person" })]);
    lined.tags.set("Gave Sam", ["gift"]);
    lined.details.set("Gave Sam", { "What it is": ["a scarf"], From: ["I"], To: ["Sam"] });
    const note = await write("2025-02-06", "Gave Sam a scarf");
    expect(details(await only("2025-02-06"))).toEqual(["What it is: scarf", "From: me", "To: Sam"]);
    const [question] = (await day("2025-02-06")).asked;
    expect(labels(question)).toEqual(["Sam Okafor", "Sam Reyes", "Someone new"].map((name) => expect.stringContaining(name)));
    await answer(question, valueOf(question, "Sam Reyes"));
    const settled = ["What it is: scarf", "From: me", "To: [Sam Reyes]"];
    expect(details(await only("2025-02-06"))).toEqual(settled);
    // Read again, it is still him.
    await send("POST", `/api/notes/${note.id}/read`);
    await ctx.settled();
    expect(details(await only("2025-02-06"))).toEqual(settled);
  });

  it("are one gift when two notes are about it", async () => {
    const date = "2025-02-07";
    lined.notes.set("Got Dana a blanket", [form("A blanket for Dana", { people: ["Dana"], how: "in_person" })]);
    lined.notes.set("Dana loves", [form("Dana loves the blanket", { people: ["Dana"], how: "in_person" })]);
    lined.tags.set("blanket", ["gift"]);
    lined.details.set("Got Dana a blanket", { "What it is": ["a blanket"], From: ["me"], To: ["Dana"] });
    lined.details.set("Dana loves", { "What it is": ["the wool blanket"], To: ["Dana"], Occasion: ["birthday"] });
    lined.together.set("Dana loves", "Got Dana");
    await write(date, "Got Dana a blanket");
    await write(date, "Dana loves the wool blanket, best birthday ever");
    await goOver(ctx.db, assistant, ownerId, date);
    const { entries } = await day(date);
    expect(entries).toHaveLength(1);
    expect(details(entries[0])).toEqual(["What it is: wool blanket", "From: me", "To: [Dana Whitfield]", "Occasion: birthday"]);
  });

  it("say for each present in a note who gave it to whom", async () => {
    const text = "Presents! Dana gave me a kettle, I had a kite for her, and Marcus brought us all cookies";
    lined.notes.set("Presents!", [form("Presents with Dana", { people: ["Dana", "Marcus"], how: "in_person" })]);
    lined.tags.set("Presents!", ["gift"]);
    lined.details.set("Presents!", { "What it is": ["a kettle", "a kite", "cookies"], From: ["Dana", "me", "Marcus"], To: ["me", "Dana", "us"], Occasion: [] });
    lined.each.set("Presents!", [
      ["Dana gave me a kettle", { From: ["Dana"], To: ["me"] }],
      ["I had a kite for her", { From: ["me"], To: ["Dana"] }],
      ["Marcus brought us all cookies", { From: ["Marcus"], To: ["us"] }],
    ]);
    const note = await write("2025-02-11", text);
    const entry = await only("2025-02-11");
    const each = [["What it is: kettle", "From: [Dana Whitfield]", "To: me"], ["What it is: kite", "From: me", "To: [Dana Whitfield]"], ["What it is: cookies", "From: [Marcus]", "To: us"]];
    expect(bySet(entry?.tagValues ?? []).map((tagValues) => details({ tagValues }))).toEqual(each);

    // On its list each of them is a line, and what anybody gave is what they gave.
    const listId = randomUUID();
    await send("PUT", `/api/lists/${listId}`, { name: "Presents", description: null, ranked: false, ticksOff: false, suggests: null, tag: "gift" });
    const list = await get<ListPageDTO>(`/api/lists/${listId}`);
    expect(list.count).toBe((list.tagged?.items ?? []).flatMap(linesOf).length);
    await send("DELETE", `/api/lists/${listId}`);

    // Read again it is the same, and in just your words there is none of it.
    await send("POST", `/api/notes/${note.id}/read`);
    await ctx.settled();
    expect(bySet((await only("2025-02-11"))?.tagValues ?? []).map((tagValues) => details({ tagValues }))).toEqual(each);
    // Without an answer for each, all of it is there, as it was before Clio could tell them apart.
    lined.each.set("Presents!", new AssistantProblem("Unreadable.", { invalid: true }));
    await send("POST", `/api/notes/${note.id}/read`);
    await ctx.settled();
    const flat = (await only("2025-02-11"))?.tagValues ?? [];
    expect([new Set(flat.map(({ set }) => set)).size, flat.length]).toEqual([1, 9]);
    await send("POST", `/api/notes/${note.id}/own-words`);
    expect(await only("2025-02-11")).toMatchObject({ tags: [], tagValues: [] });
  });

  it("are all there is of whoever only gets something", async () => {
    const text = "Shopping is done!\nAunt Lou - slippers\nDana - a drill\nMailed Marcus's parcel, then lunch with Tessa.";
    lined.notes.set("Shopping is done", [form("Christmas shopping", { people: ["Aunt Lou", "Dana", "Marcus", "Tessa"], how: "in_person" })]);
    lined.tags.set("Shopping is done", ["gift"]);
    lined.details.set("Shopping is done", { "What it is": ["slippers", "a drill"], From: ["me"], To: ["Aunt Lou", "Dana"] });
    lined.each.set("Shopping is done", [["Aunt Lou - slippers", { From: ["me"], To: ["Aunt Lou"] }], ["Dana - a drill", { From: ["me"], To: ["Dana"] }]]);
    await write("2025-02-14", text);
    const entry = await only("2025-02-14");
    // That was no meeting with them, so no "last time" comes of it, and nobody is made for it.
    expect(entry?.links.map(({ role, thing }) => `${role} ${thing.name}`)).toEqual(["with Tessa"]);
    expect(bySet(entry?.tagValues ?? []).map((tagValues) => details({ tagValues }))).toEqual([["What it is: slippers", "From: me", "To: Aunt Lou"], ["What it is: drill", "From: me", "To: [Dana Whitfield]"]]);
    expect(await names()).not.toContain("Aunt Lou");
  });

  it("stay with their present when the notes of a day become one entry, and when they are taken apart", async () => {
    const date = "2025-02-12";
    lined.notes.set("Got Dana a lamp", [form("A lamp for Dana", { people: ["Dana"], how: "in_person" })]);
    lined.notes.set("She had socks", [form("Socks from Dana", { people: ["Dana"], how: "in_person" })]);
    lined.tags.set("Got Dana a lamp", ["gift"]);
    lined.tags.set("She had socks", ["gift"]);
    lined.details.set("Got Dana a lamp", { "What it is": ["a lamp"], From: ["me"], To: ["Dana"], Occasion: ["birthday"] });
    lined.details.set("She had socks", { "What it is": ["socks"], From: ["Dana"], To: ["me"] });
    lined.together.set("She had socks", "Got Dana a lamp");
    await write(date, "Got Dana a lamp for her birthday");
    await write(date, "She had socks for me too, Dana always does that");
    await goOver(ctx.db, assistant, ownerId, date);
    const { entries } = await day(date);
    expect(entries).toHaveLength(1);
    expect(bySet(entries[0]?.tagValues ?? []).map((tagValues) => details({ tagValues }))).toEqual([["What it is: lamp", "From: me", "To: [Dana Whitfield]", "Occasion: birthday"], ["What it is: socks", "From: [Dana Whitfield]", "To: me"]]);
    await send("POST", `/api/entries/${entries[0]?.id}/apart`);
    await ctx.settled();
    expect((await day(date)).entries.map((entry) => [details(entry).length, new Set(entry.tagValues.map(({ set }) => set)).size])).toEqual([[4, 1], [3, 1]]);
  });

  it("go with a tag you take off, and stay gone", async () => {
    lined.tags.set("Gave Dana a ride", ["gift"]);
    lined.details.set("Gave Dana a ride", { "What it is": ["a ride"], To: ["Dana"] });
    const note = await write("2025-02-08", "Gave Dana a ride");
    const entry = await only("2025-02-08");
    expect(details(entry)).toEqual(["What it is: ride", "To: [Dana Whitfield]"]);
    await send("POST", `/api/entries/${entry?.id}/tags/off`, { tag: "gift" });
    await send("POST", `/api/notes/${note.id}/read`);
    await ctx.settled();
    expect(await only("2025-02-08")).toMatchObject({ tags: [], tagValues: [] });
  });

  it("are no reason to lose the entry when nothing can be made of them", async () => {
    lined.tags.set("Got Dana a lamp", ["gift"]);
    lined.details.set("Got Dana a lamp", new AssistantProblem("Unreadable.", { invalid: true }));
    await write("2025-02-09", "Got Dana a lamp");
    expect(await only("2025-02-09")).toMatchObject({ title: "Got Dana a lamp", tags: ["gift"], tagValues: [], filledIn: true });
  });

  it("can be those of a tag of your own, before anything has it", async () => {
    await send("PUT", "/api/tags/hike", { details: [{ id: randomUUID(), name: "Where", kind: "place" }, { id: randomUUID(), name: "Miles", kind: "words" }, { id: randomUUID(), name: "With", kind: "person" }] });
    expect((await tagsInUse(ctx.db, ownerId)).find(({ name }) => name === "hike")).toEqual({ name: "hike", about: null, byHand: false, before: [], details: [{ name: "Where", kind: "place" }, { name: "Miles", kind: "words" }, { name: "With", kind: "person" }] });
    lined.tags.set("Around the lake", ["hike"]);
    lined.details.set("Around the lake", { Where: ["Joe's Diner"], Miles: ["six miles"], With: ["Dana", "Marcus"] });
    await write("2025-02-10", "Around the lake with Dana and Marcus, six miles, and pancakes at Joe's Diner after");
    expect(details(await only("2025-02-10"))).toEqual(["Where: [Joe's Diner]", "Miles: six miles", "With: [Dana Whitfield]", "With: Marcus"]);
    expect(known["Dana Whitfield"]).toBe((await only("2025-02-10"))?.tagValues.find(({ thing }) => thing?.name === "Dana Whitfield")?.thing?.id);
  });
});

describe("notes from before", () => {
  it("are read again for the details, and only where there are any to fill in", async () => {
    const today = new Date().toISOString().slice(0, 10);
    lined.tags.set("Got Dana a kite", ["gift"]);
    const [present, walk] = [await write(today, "Got Dana a kite"), await write(today, "A long walk")];
    for (const { id } of [present, walk]) await ctx.db.update(notes).set({ readVersion: 5 }).where(eq(notes.id, id));
    lined.details.set("Got Dana a kite", { "What it is": ["a kite"], From: ["me"], To: ["Dana"] });
    read.length = 0;
    expect(await readBetter(ctx.db)).toBe(1);
    await ctx.settled();
    expect(read.some((text) => text.startsWith("Got Dana a kite"))).toBe(true);
    expect(read.some((text) => text.startsWith("A long walk"))).toBe(false);
    const entry = (await day(today)).entries.find(({ title }) => title === "Got Dana a kite");
    expect(details(entry)).toEqual(["What it is: kite", "From: me", "To: [Dana Whitfield]"]);
    const [row] = await ctx.db.select({ version: notes.readVersion }).from(notes).where(eq(notes.id, present.id));
    expect(row?.version).toBe(READING_VERSION);
    // What an older version read badly is read again whatever it is.
    await ctx.db.update(notes).set({ readVersion: 4 }).where(eq(notes.id, walk.id));
    expect(await readBetter(ctx.db)).toBe(1);
    await ctx.settled();
    expect(read.some((text) => text.startsWith("A long walk"))).toBe(true);
  });

  it("are read again where they may tell of several presents", async () => {
    const today = new Date().toISOString().slice(0, 10);
    await send("PUT", "/api/tags/bird", { details: [{ id: randomUUID(), name: "Which", kind: "words" }] });
    lined.tags.set("Both got something", ["gift"]);
    lined.tags.set("One thing for two", ["gift"]);
    lined.tags.set("Two owls", ["bird"]);
    lined.details.set("Both got something", { "What it is": ["a sled", "a drum"], From: ["me"], To: ["Dana", "Marcus"] });
    lined.details.set("One thing for two", { "What it is": ["a tent"], From: ["me"], To: ["Dana", "Marcus"] });
    lined.details.set("Two owls", { Which: ["owls", "a heron"] });
    const texts = ["Both got something: a sled for Dana, a drum for Marcus", "One thing for two: a tent for Dana and Marcus", "Two owls and a heron"];
    const written = [];
    for (const text of texts) written.push(await write(today, text));
    for (const { id } of written) await ctx.db.update(notes).set({ readVersion: 9 }).where(eq(notes.id, id));
    lined.each.set("Both got something", [["a sled for Dana", { From: ["me"], To: ["Dana"] }], ["a drum for Marcus", { From: ["me"], To: ["Marcus"] }]]);
    read.length = 0;
    // One present for two people was read right, and so was a tag that says nothing else of its birds.
    expect(await readBetter(ctx.db)).toBe(1);
    await ctx.settled();
    expect(read).toEqual([texts[0]]);
    const entry = (await day(today)).entries.find(({ title }) => title?.startsWith("Both got"));
    expect(bySet(entry?.tagValues ?? []).map((tagValues) => details({ tagValues }))).toEqual([["What it is: sled", "From: me", "To: [Dana Whitfield]"], ["What it is: drum", "From: me", "To: Marcus"]]);
    expect(await readBetter(ctx.db)).toBe(0);
  });
});
