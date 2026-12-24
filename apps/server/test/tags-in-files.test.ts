import { randomUUID } from "node:crypto";
import type { EntryDTO, EntrySave, ListDTO, ListPageDTO, TagDTO, TagPageDTO } from "@forget-me-not/schema";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestContext, type TestContext } from "./helpers.ts";
import { type Person, person, records } from "./person.ts";

/** Tags in a file that is imported: what they say more about, and what entries say there. */

let t: TestContext;
let count = 0;
beforeAll(async () => {
  t = await createTestContext();
});
afterAll(() => t.cleanup());

const someone = () => person(t, `person-${(count += 1)}@example.com`);
const file = (...lines: object[]) => [{ type: "header", format: 1, source: "my-notes" }, ...lines].map((line) => JSON.stringify(line)).join("\n");
const mom = { type: "thing", id: "p:mom", kind: "person", name: "Mom" };
const joes = { type: "thing", id: "pl:joes", kind: "place", name: "Joe's" };
type Said = Record<string, string | { thing: string }>;
const gift = (id: string, date: string, said: Said, more: object = {}, tag = "gift") => ({
  type: "entry",
  id,
  date,
  tags: [tag],
  tagDetails: Object.entries(said).map(([detail, what]) => ({ tag, detail, ...(typeof what === "string" ? { words: what } : what) })),
  ...more,
});

/** What everything with a tag says for its details, a line each: "2025-12-25 What it is: lamp, To: Mom". */
const saidIn = async (who: Person, tag = "gift") =>
  (await who.get<TagPageDTO>(`/api/tags/${tag}`)).items.map(({ date, title, values }) => [date, title ? `“${title}”` : "", values.map(({ name, thing, words }) => `${name}: ${thing?.name ?? words}`).join(", ")].filter(Boolean).join(" ")).sort();
const detailsOf = async (who: Person, tag = "gift") => (await who.get<TagPageDTO>(`/api/tags/${tag}`)).details.map(({ name, kind }) => `${name} (${kind})`);
const tagsOf = async (who: Person) => (await who.get<TagDTO[]>("/api/tags")).map(({ name }) => name).sort();

describe("tags in a file from elsewhere", () => {
  it("come in with what they are for, their details and what entries say there", async () => {
    const me = await someone();
    const before = await me.exported();
    const hikes = { type: "tag", id: "t:hike", name: "Hike", about: "Walks that need boots", byHand: true, details: [{ name: "Trail", kind: "words" }, { name: "Where", kind: "place" }] };
    const text = file(mom, joes, hikes, gift("g1", "2025-12-25", { "What it is": "lamp", From: "me", To: { thing: "p:mom" } }), gift("h1", "2024-05", { Trail: "The long one", Where: { thing: "pl:joes" } }, { title: "Up the hill" }, "hike"));
    const look = await me.look(text);
    expect(look).toMatchObject({ ok: true, errors: [], inserted: { things: 2, entries: 2, tags: 2 } });
    const batch = randomUUID();
    expect(await me.bring(text, batch)).toMatchObject({ ok: true, inserted: look.inserted });

    expect(await me.get<TagPageDTO>("/api/tags/hike")).toMatchObject({ name: "Hike", about: "Walks that need boots", byHand: true });
    expect(await detailsOf(me, "hike")).toEqual(["Trail (words)", "Where (place)"]);
    expect(await saidIn(me, "hike")).toEqual(["2024-05 “Up the hill” Trail: The long one, Where: Joe's"]);
    // Nobody said what a gift is about, and it has its usual details.
    expect(await detailsOf(me)).toEqual(["What it is (words)", "From (person)", "To (person)", "Occasion (words)"]);
    expect(await saidIn(me)).toEqual(["2025-12-25 What it is: lamp, From: me, To: Mom"]);

    // The same file once more, and then one with more in it.
    expect(await me.look(text)).toMatchObject({ ok: true, conflicts: [], inserted: { things: 0, entries: 0, tags: 0 }, skipped: { things: 2, entries: 2, tags: 1 } });
    const more = file(mom, { ...hikes, about: "Any walk" }, gift("g1", "2025-12-25", { "What it is": "lamp", From: "me", To: "Dad" }), gift("g2", "2025-12-25", { "What it is": "scarf" }));
    const next = randomUUID();
    const report = await me.bring(more, next);
    expect(report).toMatchObject({ ok: true, inserted: { entries: 1, tags: 0 } });
    expect(report.conflicts.map(({ type, name, changes }) => ({ type, name, changes }))).toEqual([
      { type: "tag", name: "#Hike", changes: [{ what: "What it is for", was: "Walks that need boots", is: "Any walk" }] },
      { type: "entry", name: "2025-12-25", changes: [{ what: "Details", was: "From: me (#gift), To: Mom (#gift), What it is: lamp (#gift)", is: "From: me (#gift), To: Dad (#gift), What it is: lamp (#gift)" }] },
    ]);
    expect(await saidIn(me)).toEqual(["2025-12-25 What it is: lamp, From: me, To: Mom", "2025-12-25 What it is: scarf"]);

    expect(await me.undo(next)).toMatchObject({ removed: { entries: 1, tags: 0 }, kept: [] });
    expect(await me.undo(batch)).toMatchObject({ removed: look.inserted, kept: [], imports: [] });
    expect(await me.exported()).toBe(before);
  });

  it("say what is wrong with what they say", async () => {
    const me = await someone();
    const text = file(mom, gift("g1", "2025-12-25", { Price: "$5", To: { thing: "p:dad" } }), gift("g2", "2025-12-26", { Colour: "green" }, {}, "lamp"));
    expect((await me.look(text)).errors).toEqual([
      { line: 3, message: `tagDetails.0: the tag "gift" has no detail "Price"` },
      { line: 3, message: `tagDetails.1.thing: nothing with id "p:dad"` },
      { line: 4, message: `tagDetails.0: the tag "lamp" has no detail "Colour"` },
    ]);
    expect((await me.look(file({ type: "gift", id: "g1" }))).errors).toEqual([{ line: 2, message: `There is no record of type "gift"` }]);
    expect(await tagsOf(me)).toEqual([]);
  });

  it("keep a name where only someone else can stand, and everything once", async () => {
    const me = await someone();
    const twice = { type: "entry", id: "g1", date: "2025-12-25", tags: ["gift", "Gift"], tagDetails: [{ tag: "gift", detail: "from", thing: "pl:joes" }, { tag: "Gift", detail: "To", thing: "p:mom" }, { tag: "gift", detail: "To", thing: "p:mom" }, { tag: "gift", detail: "Occasion", words: "Christmas" }, { tag: "gift", detail: "Occasion", words: "christmas" }] };
    expect(await me.bring(file(mom, joes, twice))).toMatchObject({ ok: true, inserted: { entries: 1, tags: 1 } });
    expect(await saidIn(me)).toEqual(["2025-12-25 From: Joe's, To: Mom, Occasion: Christmas"]);
    const [entry] = await me.get<EntryDTO[]>("/api/entries");
    expect(entry?.tagValues.map(({ thing, words }) => [thing?.kind ?? null, words])).toEqual([[null, "Joe's"], ["person", null], [null, "Christmas"]]);
  });

  it("tell several things in one entry apart", async () => {
    const me = await someone();
    const said = (tag: string, detail: string, words: string, set?: number) => ({ tag, detail, words, ...(set === undefined ? {} : { set }) });
    const scarf = [said("gift", "What it is", "scarf"), said("gift", "From", "Mom", 0), said("gift", "To", "me"), said("gift", "Occasion", "Yule")];
    const atlas = [said("gift", "What it is", "atlas", 4), said("gift", "From", "me", 4), said("gift", "To", "Mom", 4), said("gift", "Occasion", "Yule", 4)];
    const entry = (tagDetails: object[]) => ({ type: "entry", id: "g1", date: "2025-12-25", tags: ["gift"], tagDetails });
    const batch = randomUUID();
    expect(await me.bring(file(entry([...atlas, ...scarf])), batch)).toMatchObject({ ok: true, inserted: { entries: 1 } });
    const its = async () => (await me.get<EntryDTO[]>("/api/entries")).map(({ tagValues }) => tagValues.map(({ set, name, words }) => `${set} ${name}: ${words}`));
    // Both were for the same day, and that is said of each.
    const both = ["0 What it is: scarf", "0 From: Mom", "0 To: me", "0 Occasion: Yule", "1 What it is: atlas", "1 From: me", "1 To: Mom", "1 Occasion: Yule"];
    expect((await its()).map((all) => all.map((one) => one.replace(/^4/, "1")))).toEqual([both]);

    // Somebody else gave the atlas by now, and it says which of the two that is about.
    const changed = await me.look(file(entry([...scarf, ...atlas.map((one) => (one.detail === "From" ? { ...one, words: "Theo" } : one))])));
    expect(changed.conflicts.map(({ changes }) => changes)).toEqual([
      [{ what: "Details", was: expect.stringMatching(/^1\. From: Mom .* 1\. What it is: scarf .* 5\. From: me .* 5\. What it is: atlas /), is: expect.stringMatching(/^1\. From: Mom .* 1\. What it is: scarf .* 5\. From: Theo .* 5\. What it is: atlas /) }],
    ]);
    // Written down in the log already, all of it is known there.
    await me.undo(batch);
    await me.entry({ date: "2025-12-25", tags: ["gift"], tagValues: [...scarf.map(({ set: _, ...one }) => one), ...atlas.map((one) => ({ ...one, set: 1 }))] });
    expect(await me.look(file(entry([...scarf, ...atlas])))).toMatchObject({ inserted: { entries: 0 }, skipped: { entries: 1 } });
    expect((await me.look(file(entry(scarf.map((one) => ({ ...one, set: -1 })))))).ok).toBe(false);
  });

  it("know who is meant by a name, in the file first and then in the log", async () => {
    const me = await someone();
    const [susan, one, other, park] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    await me.entry({
      date: "2020-01-01",
      title: "A party",
      newThings: [{ id: susan, kind: "person", name: "Susan Park", data: {} }, { id: one, kind: "person", name: "Alex", data: {} }, { id: other, kind: "person", name: "Alex", data: {}, allowSameName: true }, { id: park, kind: "place", name: "Kim", data: {} }],
      links: [susan, one, other, park].map((thingId) => ({ thingId, role: "mentioned" })),
    });
    await me.send("PUT", `/api/things/${susan}`, { name: "Susan Park", aliases: ["Aunt Sue"], data: {}, tags: [] });
    const said = file(
      { ...mom, name: "Carol", aliases: ["Mom"] },
      gift("g1", "2025-12-24", { "What it is": "mom", From: "aunt sue", To: "mom" }),
      // Two people are called that, one is only a place, and one is nobody.
      gift("g2", "2025-12-25", { From: "Alex", To: "Kim" }),
      gift("g3", "2025-12-26", { From: "us", To: "Rosa" }),
    );
    expect(await me.bring(said)).toMatchObject({ ok: true, inserted: { things: 1, entries: 3 } });
    const { items } = await me.get<TagPageDTO>("/api/tags/gift");
    expect(items.map(({ values }) => values.map(({ thing, words }) => (thing ? `${thing.name} (${thing.kind})` : words)))).toEqual([["us", "Rosa"], ["Alex", "Kim"], ["mom", "Susan Park (person)", "Carol (person)"]]);
  });

  it("get what is usual for a tag next to what the file says it has", async () => {
    const me = await someone();
    const priced = { type: "tag", id: "t:gift", name: "gift", details: [{ name: "Price", kind: "words" }] };
    const batch = randomUUID();
    expect(await me.bring(file(priced, gift("g1", "2025-12-25", { Occasion: "Christmas", Price: "$5" })), batch)).toMatchObject({ ok: true, inserted: { tags: 1 } });
    expect(await detailsOf(me)).toEqual(["Price (words)", "Occasion (words)"]);
    expect(await saidIn(me)).toEqual(["2025-12-25 Price: $5, Occasion: Christmas"]);
    expect(await me.undo(batch)).toMatchObject({ removed: { entries: 1, tags: 1 }, kept: [] });
  });

  it("are not doubled when they were written down already, and are never taken for another gift of that day", async () => {
    const me = await someone();
    const by = (save: Partial<EntrySave>) => me.entry({ date: "2025-12-25", tags: ["gift"], ...save });
    await by({ tagValues: [{ tag: "gift", detail: "What it is", words: "Lamp" }, { tag: "gift", detail: "To", words: "Mom" }] });
    await by({ title: "The blue one", tags: ["present"] });
    const text = file(
      gift("same", "2025-12-25", { "What it is": "lamp", To: "Mom" }),
      gift("scarf", "2025-12-25", { "What it is": "scarf", To: "Mom" }),
      gift("mug", "2025-12-25", { "What it is": "mug" }),
      // The words are the same, but the log does not know who it was for.
      gift("blue", "2025-12-25", { To: "Dad" }, { title: "The blue one" }),
      { type: "entry", id: "tagged", date: "2025-12-25", tags: ["snow"] },
      { type: "entry", id: "present", date: "2025-12-25", title: "The blue one" },
    );
    expect(await me.bring(text)).toMatchObject({ ok: true, inserted: { entries: 4, tags: 1 }, skipped: { entries: 2 } });
    expect(await saidIn(me)).toEqual(["2025-12-25 What it is: Lamp, To: Mom", "2025-12-25 What it is: mug", "2025-12-25 What it is: scarf, To: Mom", "2025-12-25 “The blue one” To: Dad"]);
    expect((await me.get<TagPageDTO>("/api/tags/snow")).items).toHaveLength(1);
  });

  it("leave a tag of yours as it is, except for a detail that something in the file needs", async () => {
    const me = await someone();
    await me.tag("GIFT", { about: "Anything wrapped", details: [{ id: randomUUID(), name: "To", kind: "person" }] });
    const described = { type: "tag", id: "t:gift", name: "gift", about: "Presents", byHand: true, details: [{ name: "Shop", kind: "place" }, { name: "Price", kind: "words" }, { name: "To", kind: "words" }] };
    const text = file(joes, described, gift("g1", "2025-12-25", { Shop: { thing: "pl:joes" }, To: "Dana", Occasion: "Christmas" }));
    const batch = randomUUID();
    expect(await me.bring(text, batch)).toMatchObject({ ok: true, inserted: { entries: 1, tags: 0 }, skipped: { tags: 1 } });
    expect(await me.get<TagPageDTO>("/api/tags/gift")).toMatchObject({ name: "GIFT", about: "Anything wrapped", byHand: false });
    // Nothing says a price, and it is known what an occasion is.
    expect(await detailsOf(me)).toEqual(["To (person)", "Shop (place)", "Occasion (words)"]);
    expect(await saidIn(me)).toEqual(["2025-12-25 To: Dana, Shop: Joe's, Occasion: Christmas"]);
    expect(await me.undo(batch)).toMatchObject({ removed: { things: 1, entries: 1, tags: 0 }, kept: [] });
    expect(await detailsOf(me)).toEqual(["To (person)"]);

    // Said by an entry of your own by now, it stays.
    await me.bring(text, batch);
    await me.entry({ date: "2025-12-26", tags: ["gift"], tagValues: [{ tag: "gift", detail: "Occasion", words: "Boxing Day" }] });
    expect((await me.undo(batch)).kept).toEqual([{ type: "tag", id: expect.any(String), name: "Occasion (#GIFT)" }]);
    expect(await detailsOf(me)).toEqual(["To (person)", "Occasion (words)"]);
  });

  it("stay where you use or changed them, when the import is undone", async () => {
    const me = await someone();
    const text = file({ type: "entry", id: "e1", date: "2025-01-01", title: "Walk", tags: ["hike", "snow", "ice"] }, { type: "tag", id: "t:ice", name: "ice", details: [{ name: "How thick", kind: "words" }] });
    const batch = randomUUID();
    expect(await me.bring(text, batch)).toMatchObject({ inserted: { tags: 3 } });
    await me.entry({ date: "2025-01-02", title: "Again", tags: ["snow"] });
    const ice = await me.get<TagPageDTO>("/api/tags/ice");
    await me.tag("ice", { details: [...ice.details, { id: randomUUID(), name: "Where", kind: "place" }] });
    const { removed, kept } = await me.undo(batch);
    expect(removed).toMatchObject({ entries: 1, tags: 1 });
    expect(kept).toEqual([
      { type: "tag", id: expect.any(String), name: "#ice" },
      { type: "tag", id: expect.any(String), name: "#snow" },
    ]);
    expect(await tagsOf(me)).toEqual(["ice", "snow"]);

    // One that you delete does not come back by itself, but it does with something new that has it.
    await me.send("DELETE", "/api/tags/ice");
    expect(await me.bring(text)).toMatchObject({ ok: true, inserted: { entries: 1, tags: 2 } });
    expect(await tagsOf(me)).toEqual(["hike", "ice", "snow"]);
    await me.send("DELETE", "/api/tags/ice");
    expect(await me.bring(text)).toMatchObject({ ok: true, conflicts: [], inserted: { entries: 0, tags: 0 }, skipped: { entries: 1, tags: 1 } });
    expect(await tagsOf(me)).toEqual(["hike", "snow"]);
  });

  it("fill a list, and nothing is put on one that fills itself", async () => {
    const me = await someone();
    const text = file(mom, gift("g1", "2025-12-25", { To: { thing: "p:mom" } }), { type: "list", id: "l:gifts", name: "Gifts", tag: "Gift" });
    const batch = randomUUID();
    expect(await me.bring(text, batch)).toMatchObject({ ok: true, inserted: { lists: 1, tags: 1 }, lists: [{ name: "Gifts", made: true, tag: "gift", added: 0 }] });
    const list = (await me.get<ListDTO[]>("/api/lists")).find(({ name }) => name === "Gifts");
    expect((await me.get<ListPageDTO>(`/api/lists/${list?.id}`)).tagged?.items).toHaveLength(1);

    const ordinary = file({ type: "list", id: "l:more", name: "gifts", items: [{ line: "Wool blanket" }] });
    expect(await me.look(ordinary)).toMatchObject({ ok: false, errors: [{ line: 2, message: expect.stringContaining(`"Gifts" fills itself from #gift`) }] });
    // The tag stays for as long as a list needs it.
    await me.send("PUT", `/api/lists/${list?.id}`, { name: "Presents" });
    const { kept } = await me.undo(batch);
    expect(kept.map(({ type, name }) => `${type} ${name}`)).toEqual(["list Presents", "tag #gift"]);
    expect((await me.bring(ordinary)).ok).toBe(true);
  });
});

describe("tags in an export", () => {
  /** A log with a gift for someone and one for "me", a list of them, and a tag of its own. */
  async function filled() {
    const me = await someone();
    const [dana, lamp] = [randomUUID(), randomUUID()];
    await me.entry({ date: "2025-12-25", tags: ["gift"], newThings: [{ id: dana, kind: "person", name: "Dana", data: {} }], tagValues: [{ tag: "gift", detail: "What it is", words: "lamp" }, { tag: "gift", detail: "To", thingId: dana }] }, lamp);
    await me.entry({ date: "2025-12-26", title: "A scarf", tags: ["gift", "snow"], tagValues: [{ tag: "gift", detail: "To", words: "me" }] });
    await me.send("PUT", `/api/things/${dana}`, { name: "Dana", aliases: [], data: {}, tags: ["snow"] });
    await me.list({ name: "Gifts", tag: "gift" });
    await me.list({ name: "Cold places", suggests: { kind: "place", tag: "Snow" } });
    return { me, lamp, text: await me.exported() };
  }
  const nothing = { things: 0, entries: 0, lists: 0, items: 0, days: 0, tags: 0 };

  it("are followed when they have another name since, and so are their details", async () => {
    const { me, lamp, text } = await filled();
    const before = await me.get<TagPageDTO>("/api/tags/gift");
    const rename = (from: string, to: string) => before.details.map(({ id, name, kind }) => ({ id, name: name === from ? to : name, kind }));
    await me.tag("gift", { name: "present", details: rename("To", "For") });
    await me.tag("snow", { name: "cold" });
    // Someone else has the old name by now.
    await me.tag("gift", { about: "Being good at something" });

    const look = await me.look(text);
    expect(look).toMatchObject({ ok: true, inserted: nothing });
    expect(look.conflicts.map(({ type, name, changes }) => ({ type, name, changes }))).toEqual([
      { type: "tag", name: "#gift", changes: [{ what: "Name", was: "present", is: "gift" }, { what: "Details", was: "What it is (words), From (a person), For (a person), Occasion (words)", is: "What it is (words), From (a person), To (a person), Occasion (words)" }] },
      { type: "tag", name: "#snow", changes: [{ what: "Name", was: "cold", is: "snow" }] },
    ]);

    // What was deleted comes back with the names of today.
    await me.send("DELETE", `/api/entries/${lamp}`);
    const cold = (await me.get<ListDTO[]>("/api/lists")).find(({ name }) => name === "Cold places");
    await me.send("DELETE", `/api/lists/${cold?.id}`);
    expect(await me.bring(text)).toMatchObject({ ok: true, inserted: { ...nothing, entries: 1, lists: 1 } });
    expect(await saidIn(me, "present")).toEqual(["2025-12-25 What it is: lamp, For: Dana", "2025-12-26 “A scarf” For: me"]);
    expect(records(await me.exported()).find(({ name }) => name === "Cold places")).toMatchObject({ suggests: { kind: "place", tag: "cold" } });
    expect((await me.get<TagPageDTO>("/api/tags/gift")).items).toEqual([]);
  });

  it("leave a word a word, whoever goes by it", async () => {
    const { me } = await filled();
    await me.entry({ date: "2025-12-27", tags: ["gift"], tagValues: [{ tag: "gift", detail: "From", words: "Dana" }] });
    const again = await someone();
    await again.bring(await me.exported());
    expect((await again.get<TagPageDTO>("/api/tags/gift")).items[0]?.values).toMatchObject([{ name: "From", thing: null, words: "Dana" }]);
  });

  it("bring back what was taken out only with something that says it", async () => {
    const { me, lamp, text } = await filled();
    const page = await me.get<TagPageDTO>("/api/tags/gift");
    const without = page.details.filter(({ name }) => name !== "To");
    await me.tag("gift", { details: without });
    const look = await me.look(text);
    expect(look.inserted).toEqual(nothing);
    expect(look.conflicts.map(({ type, name }) => `${type} ${name}`)).toEqual(["tag #gift", "entry 2025-12-25", "entry A scarf"]);
    await me.send("DELETE", `/api/entries/${lamp}`);
    const batch = randomUUID();
    expect(await me.bring(text, batch)).toMatchObject({ inserted: { ...nothing, entries: 1 } });
    expect(await saidIn(me)).toEqual(["2025-12-25 What it is: lamp, To: Dana", "2025-12-26 “A scarf”"]);
    expect((await me.get<TagPageDTO>("/api/tags/gift")).details.find(({ name }) => name === "To")?.id).toBe(page.details.find(({ name }) => name === "To")?.id);
    await me.undo(batch);
    expect((await me.get<TagPageDTO>("/api/tags/gift")).details).toEqual(without);

    // The whole tag, with the list that filled itself from it.
    await me.send("DELETE", "/api/tags/gift");
    expect(records(await me.exported()).some(({ name }) => name === "Gifts")).toBe(false);
    expect(await me.bring(text)).toMatchObject({ inserted: { ...nothing, entries: 1, lists: 1, tags: 1 } });
    expect(await saidIn(me)).toEqual(["2025-12-25 What it is: lamp, To: Dana"]);
  });

  it("are no difference in one from before they were in it", async () => {
    const { me, text } = await filled();
    const older = records(text)
      .filter(({ type }) => type !== "tag")
      .map(({ tagDetails: _said, tag: _tag, ...record }) => JSON.stringify(record))
      .join("\n");
    expect(await me.look(older)).toMatchObject({ ok: true, conflicts: [], inserted: nothing, skipped: { things: 1, entries: 2, lists: 2 } });
    const again = await someone();
    expect(await again.bring(older)).toMatchObject({ ok: true, inserted: { things: 1, entries: 2, lists: 2, tags: 2 } });
    expect(await detailsOf(again)).toHaveLength(4);
  });

  it("come in again whatever they are called, and with all their details gone", async () => {
    const me = await someone();
    const odd = ["salt, pepper", "#loud", "x".repeat(80)];
    await me.bring(file({ type: "entry", id: "e", date: "2025-01-01", title: "Soup", tags: [...odd, " "] }));
    await me.entry({ date: "2025-01-02", tags: ["gift"], title: "Something" });
    await me.tag("gift", { details: [] });
    const text = await me.exported();
    const again = await someone();
    expect(await again.bring(text)).toMatchObject({ ok: true, errors: [], inserted: { entries: 2, tags: 4 } });
    expect(await detailsOf(again)).toEqual([]);
    const [soup] = (await again.get<EntryDTO[]>("/api/entries")).filter(({ title }) => title === "Soup");
    expect([...(soup?.tags ?? [])].sort()).toEqual([...odd].sort());
  });
});
