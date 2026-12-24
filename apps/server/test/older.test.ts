import { randomUUID } from "node:crypto";
import type { DayDTO, EntryDTO, NewThing, QuestionQueueDTO, TagDTO, TagLookDTO, TagManyDTO, TagPageDTO } from "@forget-me-not/schema";
import { eq, inArray, sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { type Assistant, AssistantProblem } from "../src/assist/provider.ts";
import { entries } from "../src/db/schema.ts";
import { lookNext, toldBy } from "../src/older.ts";
import { createUser } from "../src/users.ts";
import { abouts, assistant, at, ctx, form, get, holdModel, known, lined, other, ownerId, plain, read, send, shapes, write } from "./note-bench.ts";

/** Entries from before a tag was there, and whether it fits them: what the assistant looks through, what it offers, and what a yes or a no comes to. */

const look = (tag: string, as?: string) => send<TagLookDTO>("GET", `/api/tags/${encodeURIComponent(tag)}/older`, undefined, 200, as);
/** Says what a tag is for, and waits until the assistant is through with the older entries. */
async function meant(tag: string, about: string | null, more: object = {}): Promise<TagLookDTO> {
  await send("PUT", `/api/tags/${encodeURIComponent(tag)}`, { about, ...more });
  await ctx.settled();
  return look(tag);
}
const says = ({ found }: TagLookDTO) => found.map((one) => one.says);
const answer = (tag: string, put: string[], leave: string[] = []) => send<TagManyDTO>("POST", `/api/tags/${tag}/older`, { put, leave });
const back = (tag: string, ...ids: string[]) => send<TagManyDTO>("POST", `/api/tags/${tag}/older`, { back: ids });
/** Writes an entry by hand. */
async function log(date: string, entry: object): Promise<string> {
  const id = randomUUID();
  await send("PUT", `/api/entries/${id}`, { date, ...entry }, 201);
  return id;
}
const entryOf = (id: string) => get<EntryDTO>(`/api/entries/${id}`);
/** The entry a note became. */
const entryOn = async (date: string, start: string) => (await get<DayDTO>(`/api/days/${date}`)).entries.find(({ body, title }) => (body ?? title ?? "").startsWith(start)) as EntryDTO;
const idOf = ({ found }: TagLookDTO, start: string) => found.find((one) => one.says.startsWith(start))?.id ?? "";
/** Whether an entry is still the way the assistant left it. */
const isUntouched = async (id: string) => (await ctx.db.execute(sql`select 1 from entries where id = ${id} and clio_at = updated_at`)).rowCount === 1;

describe("What an entry tells", () => {
  const thing = (kind: "person" | "place" | "work" | "dish", name: string, creators: string[] = []) => ({ thing: { id: name, kind, name, aliases: [], placeId: null, located: false, medium: null, hint: null }, creators });
  type Told = Parameters<typeof toldBy>[0];
  const told = (title: string | null, body: string | null, links: Told["links"] = [], isNote = false, values: Told["values"] = []) => toldBy({ title, body, links, values, isNote });

  it("is its words", () => {
    expect(told("Dinner", "Short rib at Joe's")).toBe("Dinner\nShort rib at Joe's");
    expect(told("Short rib", "Short rib at Joe's")).toBe("Short rib at Joe's");
    expect(told("Only a title", null)).toBe("Only a title");
    expect(told(null, "Only words")).toBe("Only words");
  });

  it("is what was read, eaten and so on where it has none", () => {
    expect(told(null, null, [{ role: "read", ...thing("work", "Dune", ["Frank Herbert"]) }])).toBe("Read Dune by Frank Herbert.");
    expect(
      told(null, null, [
        { role: "with", ...thing("person", "Dana Whitfield") },
        { role: "with", ...thing("person", "Omar Haddad") },
        { role: "at", ...thing("place", "Joe's Diner") },
        { role: "ate", ...thing("dish", "Short rib") },
        { role: "ate", ...thing("dish", "Fries") },
        { role: "ate", ...thing("dish", "Pie") },
        { role: "mentioned", ...thing("person", "Grandma") },
      ]),
    ).toBe("Ate Short rib, Fries and Pie. At Joe's Diner. With Dana Whitfield and Omar Haddad.");
  });

  it("does not say twice what its words say", () => {
    const links = [{ role: "watched" as const, ...thing("work", "The Bear") }, { role: "with" as const, ...thing("person", "Dana Whitfield") }, { role: "at" as const, ...thing("place", "Joe's Diner") }];
    expect(told(null, "Watched the bear with Dana", links)).toBe("Watched the bear with Dana\nAt Joe's Diner.");
    // "The" is no name for it, nor is "short" one for a short rib.
    expect(told(null, "Two episodes on the couch", links.slice(0, 1))).toBe("Two episodes on the couch\nWatched The Bear.");
    expect(told(null, "A short one", [{ role: "ate", ...thing("dish", "Short rib") }])).toBe("A short one\nAte Short rib.");
  });

  it("is what the tags it has say more about, where its words do not", () => {
    const mom = { id: "mom", kind: "person" as const, name: "Mom Whitfield" };
    const blanket = [{ tag: "gift", name: "What it is", words: "Wool blanket", thing: null, set: 0 }, { tag: "gift", name: "To", words: null, thing: mom, set: 0 }, { tag: "gift", name: "Occasion", words: "Christmas", thing: null, set: 0 }];
    expect(told(null, null, [], false, blanket)).toBe("gift. What it is: Wool blanket. To: Mom Whitfield. Occasion: Christmas.");
    expect(told("Wool blanket for Mom", null, [], false, blanket)).toBe("Wool blanket for Mom\ngift. Occasion: Christmas.");
    expect(told("A blanket of wool for Mom, for Christmas", null, [], false, blanket)).toBe("A blanket of wool for Mom, for Christmas");
    // Who gave the one did not give the other.
    const both = [["What it is", "Scarf", 0], ["From", "me", 0], ["What it is", "Atlas", 1], ["From", "Omar", 1]] as const;
    expect(told("Two presents", null, [], false, both.map(([name, what, set]) => ({ tag: "gift", name, words: what, thing: null, set })))).toBe("Two presents\ngift. What it is: Scarf. From: me. gift. What it is: Atlas. From: Omar.");
    const ride = [{ role: "with" as const, ...thing("person", "Omar Haddad") }];
    expect(told(null, "Six miles in the rain", ride, false, [{ tag: "ride", name: "Bike", words: "the red one", thing: null, set: 0 }, ...blanket.slice(0, 1)])).toBe("Six miles in the rain\nWith Omar Haddad. ride. Bike: the red one. gift. What it is: Wool blanket.");
  });

  it("is only the note's own words when the assistant made it of one", () => {
    expect(told("Dinner at Joe's Diner", "ate at joes w dana", [{ role: "at", ...thing("place", "Joe's Diner") }], true)).toBe("ate at joes w dana");
    expect(told("Blanket", "got mom a blanket", [], true, [{ tag: "gift", name: "Occasion", words: "Christmas", thing: null, set: 0 }])).toBe("got mom a blanket");
    expect(told("A title and no more", null, [], true)).toBe("A title and no more");
  });
});

describe("A tag that says what it is for", () => {
  it("is held against everything that was logged before, and what it fits is offered", async () => {
    await write("2026-10-03", "Bucket under the window again, the wind is from the east");
    await write("2026-10-05", "Read on the porch until it got dark");
    const byHand = await log("2025-02-11", { title: "Brown spot on the ceiling" });
    lined.tags.set("Bucket under", ["leaks"]);
    lined.tags.set("Brown spot", ["leaks"]);
    const found = await meant("leaks", "water where it should not be");
    expect(says(found)).toEqual(["Bucket under the window again, the wind is from the east", "Brown spot on the ceiling"]);
    // The three here, and the one that every log on this bench begins with.
    expect(found).toMatchObject({ can: true, of: 4, seen: 4, more: 0, lookedAt: expect.any(String) });
    expect(found.found.map(({ date, precision, details }) => [date, precision, details])).toEqual([["2026-10-03", "day", []], ["2025-02-11", "day", []]]);
    // Nothing gets it without a yes.
    expect((await entryOf(byHand)).tags).toEqual([]);
    expect(await get<TagPageDTO>("/api/tags/leaks")).toMatchObject({ entries: 0, older: 2 });
    expect((await get<TagDTO[]>("/api/tags")).find(({ name }) => name === "leaks")).toMatchObject({ older: 2 });
  });

  it("puts it on with a yes, and never offers what you said no to again", async () => {
    const offered = await look("leaks");
    const [bucket, spot] = [idOf(offered, "Bucket"), idOf(offered, "Brown")];
    expect(await isUntouched(bucket)).toBe(true);
    expect(await answer("leaks", [bucket], [spot])).toEqual({ name: "leaks", changed: [bucket] });
    expect((await entryOf(bucket)).tags).toEqual(["leaks"]);
    expect((await entryOf(spot)).tags).toEqual([]);
    expect(await look("leaks")).toMatchObject({ found: [], of: 4, seen: 4 });
    expect(await get<TagPageDTO>("/api/tags/leaks")).toMatchObject({ entries: 1, older: 0 });
    // It is still the assistant's to read better, and keeps the tag then.
    expect(await isUntouched(bucket)).toBe(true);
    // The same answer once more, because the first one was lost, says the same.
    expect(await answer("leaks", [bucket], [spot])).toEqual({ name: "leaks", changed: [bucket] });

    lined.tags.set("Bucket under", ["leaks"]);
    lined.tags.set("Brown spot", ["leaks"]);
    lined.tags.set("Read on the porch", ["leaks"]);
    const again = await meant("leaks", "water where it should not be, in our apartment");
    // Neither the one that has it nor the one it does not belong on is looked at.
    expect(says(again)).toEqual(["Read on the porch until it got dark"]);
    expect(again.of).toBe(2);
    await answer("leaks", [], [idOf(again, "Read")]);
  });

  it("stays off a note where you said no, however often that is read", async () => {
    lined.tags.set("Read on the porch", ["leaks"]);
    const porch = await entryOn("2026-10-05", "Read on the porch");
    await send("PATCH", `/api/notes/${porch.sources.notes[0]?.id}`, { text: "Read on the porch until it got dark, and rain came in" });
    await ctx.settled();
    expect((await entryOn("2026-10-05", "Read on the porch")).tags).toEqual([]);
  });

  it("can be taken back, and is offered again as before", async () => {
    await write("2026-10-07", "Forty laps before work");
    await write("2026-10-08", "Pool party, I kept my shoes on");
    lined.tags.set("Forty laps", ["swims"]);
    lined.tags.set("Pool party", ["swims"]);
    const offered = await meant("swims", "every time I swam");
    const [laps, party] = [idOf(offered, "Forty"), idOf(offered, "Pool")];
    await answer("swims", [laps], [party]);
    const noted = () => ctx.db.execute(sql`select tags_on, tags_off from notes where day in ('2026-10-07', '2026-10-08') order by day`);
    expect((await noted()).rows).toEqual([{ tags_on: ["swims"], tags_off: [] }, { tags_on: [], tags_off: ["swims"] }]);
    expect(await back("swims", laps, party)).toEqual({ name: "swims", changed: [laps] });
    expect((await noted()).rows).toEqual([{ tags_on: [], tags_off: [] }, { tags_on: [], tags_off: [] }]);
    expect((await entryOf(laps)).tags).not.toContain("swims");
    expect(await look("swims")).toEqual(offered);
    await answer("swims", [laps, party]);
    expect((await entryOf(party)).tags).toContain("swims");
    // Taken off by hand since, it is off, and an old "Undo" says no more than that.
    await send("POST", `/api/entries/${party}/tags/off`, { tag: "swims" });
    expect((await back("swims", laps, party)).changed.sort()).toEqual([laps, party].sort());
    expect((await entryOf(party)).tags).not.toContain("swims");
  });

  it("shows what the assistant made of a note in the note's own words", async () => {
    lined.notes.set("ate at joes", [form("Short rib at Joe's", { place: at("Joe's Diner"), ate: plain("short rib") })]);
    await write("2026-10-09", "ate at joes, the ribs again");
    lined.tags.set("ate at joes", ["ribs"]);
    const offered = await meant("ribs", "every time I had ribs");
    expect(says(offered)).toEqual(["ate at joes, the ribs again"]);
    expect((await entryOf(idOf(offered, "ate"))).links.map(({ thing }) => thing.name)).toContain("Joe's Diner");
  });

  it("finds a book by what the book is about, and an entry by its links", async () => {
    const dune: NewThing = { id: randomUUID(), kind: "work", name: "Dune", data: { medium: "book", creators: ["Frank Herbert"] } };
    await log("unknown", { newThings: [dune], links: [{ thingId: dune.id, role: "read" }] });
    lined.tags.set("Read Dune by Frank Herbert.", ["deserts"]);
    const { found, of } = await meant("deserts", "books set in a desert");
    expect(found).toMatchObject([{ says: "Read Dune by Frank Herbert.", date: "unknown", precision: "unknown" }]);
    // What a title is about counts only where there is one, and there the tags that are for no titles are asked about apart.
    expect(abouts).toHaveLength(of + 1);
    expect(abouts.filter(({ instructions }) => instructions.includes("go by what that one is about"))).toHaveLength(1);
  });
});

describe("What the tag says more about", () => {
  it("is read from the entry, shown, and filled in with the yes", async () => {
    const details = [{ id: randomUUID(), name: "Trail", kind: "words" }, { id: randomUUID(), name: "With", kind: "person" }];
    await write("2026-10-10", "Devil's Lake with Sam, my legs are gone");
    const hers = await log("2026-10-11", { body: "Starved Rock with Sam, no mud at all", links: [{ thingId: known["Sam Reyes"], role: "with", detail: { medium: "in_person" } }], tags: ["fall"] });
    for (const start of ["Devil's Lake", "Starved Rock"]) lined.tags.set(start, ["hike"]);
    lined.details.set("Devil's Lake", { Trail: ["Devil's Lake"], With: ["Sam"] });
    lined.details.set("Starved Rock", { Trail: ["Starved Rock"], With: ["Sam"] });
    const offered = await meant("hike", "walks that need boots", { details });
    expect(offered.found.map(({ details: said }) => said.map(({ name, words }) => `${name}: ${words}`))).toEqual([["Trail: Starved Rock", "With: Sam"], ["Trail: Devil's Lake", "With: Sam"]]);
    // A detail goes by its name, and one that was given another is not lost for the others.
    await send("PUT", "/api/tags/hike", { name: "Hikes", details: [{ ...details[0], name: "Where" }, details[1]] });
    await answer("hikes", offered.found.map(({ id }) => id));
    const { items } = await get<TagPageDTO>("/api/tags/hikes");
    // On the first it is the Sam who was there. On the other it could be two, and it is the one who is on the entry until you say.
    expect(items.map(({ id, values }) => [id === hers, values.map(({ name, thing, words }) => `${name}: ${thing?.name ?? words}`)])).toEqual([[true, ["With: Sam Reyes"]], [false, ["With: Sam Okafor"]]]);
    expect((await entryOf(hers)).tags.sort()).toEqual(["Hikes", "fall"]);
  });

  it("does not write over what you said there yourself since", async () => {
    const id = await log("2026-10-13", { body: "Socks from Omar, grey ones" });
    lined.tags.set("Socks from Omar", ["knitted"]);
    lined.details.set("Socks from Omar", { Color: ["grey"] });
    const { found } = await meant("knitted", "what others knit for me", { details: [{ id: randomUUID(), name: "Color", kind: "words" }] });
    expect(found[0]?.details).toEqual([{ name: "Color", words: "grey", set: 0 }]);
    await send("PUT", `/api/entries/${id}`, { date: "2026-10-13", body: "Socks from Omar, grey ones", tags: ["knitted"], tagValues: [{ tag: "knitted", detail: "Color", words: "Slate" }] });
    // An answer from a page that did not know that yet.
    expect(await answer("knitted", [id])).toEqual({ name: "knitted", changed: [] });
    expect((await entryOf(id)).tagValues.map(({ words }) => words)).toEqual(["Slate"]);
  });

  it("says for each of several things what goes with it, and a yes keeps them apart", async () => {
    const text = "Sam took the blue canoe out and Dana the red one, three hours each";
    const id = await log("2026-10-14", { body: text, links: [{ thingId: known["Dana Whitfield"], role: "with", detail: { medium: "in_person" } }] });
    lined.tags.set("Sam took the blue canoe", ["boats"]);
    lined.details.set("Sam took the blue canoe", { Boat: ["the blue canoe", "the red one"], "Who had it": ["Sam", "Dana"] });
    // What only points back is no boat of its own, so it is one that is asked about, and that is no question.
    const boats = [{ id: randomUUID(), name: "Boat", kind: "words" }, { id: randomUUID(), name: "Who had it", kind: "person" }];
    expect((await meant("boats", "time on the water", { details: boats })).found.map(({ details }) => details)).toEqual([[{ name: "Boat", words: "blue canoe", set: 0 }, { name: "Who had it", words: "Sam", set: 0 }, { name: "Who had it", words: "Dana", set: 0 }]]);

    lined.details.set("Sam took the blue canoe", { Boat: ["the blue canoe", "the red"], "Who had it": ["Sam", "Dana"] });
    lined.each.set("Sam took the blue canoe", [["Sam took the blue canoe out", { "Who had it": ["Sam"] }], ["Dana the red one", { "Who had it": ["Dana"] }]]);
    const { found } = await meant("boats", "hours on the water");
    expect(found.map(({ details }) => details.map(({ name, words, set }) => `${set} ${name}: ${words}`))).toEqual([["0 Boat: blue canoe", "0 Who had it: Sam", "1 Boat: red", "1 Who had it: Dana"]]);
    await answer("boats", [id]);
    expect((await entryOf(id)).tagValues.map(({ name, thing, words, set }) => `${set} ${name}: ${thing ? `[${thing.name}]` : words}`)).toEqual(["0 Boat: blue canoe", "0 Who had it: Sam", "1 Boat: red", "1 Who had it: [Dana Whitfield]"]);
    expect(await isUntouched(id)).toBe(false);
  });

  it("counts for another tag, where an entry has nothing else", async () => {
    await send("PUT", "/api/tags/letter", { details: [{ id: randomUUID(), name: "From", kind: "words" }] });
    await log("2025-12-25", { tags: ["letter"], tagValues: [{ tag: "letter", detail: "From", words: "Aunt Carol" }] });
    lined.tags.set("letter. From: Aunt Carol.", ["family"]);
    expect((await meant("family", "anything about my family")).found).toMatchObject([{ says: "letter. From: Aunt Carol.", date: "2025-12-25" }]);
  });

  it("leaves what other tags say there alone", async () => {
    const [from, whatFor] = [randomUUID(), randomUUID()];
    await send("PUT", "/api/tags/present", { details: [{ id: from, name: "From", kind: "words" }] });
    const id = await log("2026-10-12", { body: "Grandma's lamp, wrapped in newspaper", tags: ["present"], tagValues: [{ tag: "present", detail: "From", words: "Grandma" }] });
    lined.tags.set("Grandma's lamp", ["lamps"]);
    lined.details.set("Grandma's lamp", { "What for": ["newspaper"] });
    await meant("lamps", "lamps I own", { details: [{ id: whatFor, name: "What for", kind: "words" }] });
    await answer("lamps", [id]);
    const said = async () => (await entryOf(id)).tagValues.map(({ tag, words }) => `${tag}: ${words}`).sort();
    expect(await said()).toEqual(["lamps: newspaper", "present: Grandma"]);
    await back("lamps", id);
    expect(await said()).toEqual(["present: Grandma"]);
  });
});

describe("The look itself", () => {
  it("comes after notes that wait, and goes on where it was", async () => {
    lined.tags.set("Forty laps", ["early"]);
    const release = holdModel();
    await send("PUT", "/api/tags/early", { about: "things before work" });
    const going = await look("early");
    expect(going).toMatchObject({ seen: 0, lookedAt: null, found: [] });
    expect(going.of).toBeGreaterThan(5);
    // The entry of this one is not among them: the note is asked about the tag when it is read.
    lined.tags.set("Up at five", ["early"]);
    lined.notes.set("Up at five", [form("", { ate: plain("oatmeal") })]);
    const id = randomUUID();
    await send("PUT", `/api/notes/${id}`, { capturedAt: "2026-10-14T11:00:00Z", timezone: "America/Chicago", text: "Up at five, oatmeal in the dark" }, 201);
    expect((await look("early")).of).toBe(going.of);
    release();
    await ctx.settled();
    expect(read.at(-1)).toBe("Up at five, oatmeal in the dark");
    // It was next, right after the one entry that the assistant was at.
    expect(abouts.findIndex(({ text }) => text.includes("Up at five"))).toBe(1);
    expect((await entryOn("2026-10-14", "Up at five")).tags).toEqual(["early"]);
    const over = await look("early");
    expect(over).toMatchObject({ of: going.of, seen: going.of, lookedAt: expect.any(String) });
    expect(says(over)).toEqual(["Forty laps before work"]);
  });

  it("misses no note that is being read just then, and offers none that got the tag from its reading", async () => {
    const release = holdModel();
    const note = (text: string, minute: number) => send("PUT", `/api/notes/${randomUUID()}`, { capturedAt: `2026-10-15T11:0${minute}:00Z`, timezone: "America/Chicago", text }, 201);
    // The first is being read when the tag is made, without knowing of it. The second waits, and is read with it.
    await note("A heron on the way to the train", 1);
    await note("Two herons on the way back", 2);
    lined.tags.set("A heron", ["herons"]);
    lined.tags.set("Two herons", ["herons"]);
    await send("PUT", "/api/tags/herons", { about: "herons I saw" });
    release();
    await ctx.settled();
    expect((await entryOn("2026-10-15", "Two herons")).tags).toEqual(["herons"]);
    expect(says(await look("herons"))).toEqual(["A heron on the way to the train"]);
    // What its reading settled is not asked once more.
    expect(abouts.filter(({ text }) => text.includes("Two herons"))).toHaveLength(1);
  });

  it("offers nothing that you took the tag off, before it got there or since", async () => {
    await write("2026-10-19", "Owl on the roof across the street");
    await write("2026-10-19", "The owl is back, two of them now");
    lined.tags.set("Owl on", ["owls"]);
    lined.tags.set("The owl is", ["owls"]);
    const off = async (start: string) => send("POST", `/api/entries/${(await entryOn("2026-10-19", start)).id}/tags/off`, { tag: "Owls" });
    const release = holdModel();
    await send("PUT", "/api/tags/owls", { about: "owls I saw" });
    await off("Owl on");
    release();
    await ctx.settled();
    expect(says(await look("owls"))).toEqual(["The owl is back, two of them now"]);
    await off("The owl is");
    expect(await look("owls")).toMatchObject({ found: [], more: 0 });
    expect(await get<TagPageDTO>("/api/tags/owls")).toMatchObject({ older: 0 });
    // However the tag is spelled there.
    await ctx.db.execute(sql`update notes set tags_off = array['OWLS'] where tags_off = array['owls']`);
    expect((await meant("owls", "any owl I saw")).found).toEqual([]);
  });

  it("waits while the model is away, and is not held up by one that nothing can be made of", async () => {
    const details = [{ id: randomUUID(), name: "Which", kind: "words" }];
    for (const [day, body] of Object.entries({ "2026-12-04": "The blue kite, up for an hour", "2026-12-03": "The black kite is for the beach", "2026-12-02": "The red kite got stuck in a tree", "2026-12-01": "The green kite is gone" })) {
      await log(day, { body });
      lined.tags.set(body.slice(0, 12), ["kites"]);
    }
    // The model will have nothing to do with the first, nor with what the second says for the details.
    lined.about.set("The blue", new AssistantProblem("declined"));
    lined.details.set("The black", new AssistantProblem("declined"));
    lined.details.set("The red", new AssistantProblem("away", { away: true }));
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const stuck = await meant("kites", "kites we flew", { details });
    expect(stuck).toMatchObject({ seen: 2, lookedAt: null });
    // What went wrong is in the server's log, and what the entry says is not.
    expect(errors.mock.calls).toEqual([["an older entry could not be held against a tag:", "declined"]]);
    errors.mockRestore();
    // It is no question before the assistant is through.
    expect((await get<QuestionQueueDTO>("/api/questions")).older.map(({ tag }) => tag)).not.toContain("kites");
    // Asking for it once more does not begin anew.
    const asked = await send<TagLookDTO>("POST", "/api/tags/kites/older/look");
    expect(asked).toMatchObject({ of: stuck.of, seen: 2 });
    expect(says(asked)).toEqual(["The black kite is for the beach"]);
    lined.details.set("The red", { Which: ["red"] });
    await ctx.settled();
    const { found, lookedAt } = await look("kites");
    expect(found.map(({ says: words, details: said }) => [words, ...said.map((one) => one.words)])).toEqual([["The black kite is for the beach"], ["The red kite got stuck in a tree", "red"], ["The green kite is gone"]]);
    expect(lookedAt).not.toBeNull();
  });

  it("changes neither the entries nor when the tag was changed", async () => {
    await send("PUT", "/api/tags/quiet", { about: "quiet evenings" });
    const at = async () => (await ctx.db.execute(sql`select (select updated_at from tags where name = 'quiet') as tag, (select max(updated_at) from entries) as entry`)).rows;
    const before = await at();
    await ctx.settled();
    expect((await look("quiet")).lookedAt).not.toBeNull();
    expect(await at()).toEqual(before);
    await send("POST", "/api/tags/quiet/older/look");
    await ctx.settled();
    expect(await at()).toEqual(before);
  });

  it("goes by the new words when what the tag is for changes while an entry is being held against it", async () => {
    const id = await log("2026-12-30", { body: "The yellow boat is back in the water" });
    await send("PUT", "/api/tags/boats", { about: "boats I own" });
    await ctx.settled();
    let isChanged = false;
    const changing: Assistant = {
      ...assistant,
      extract: async (request) => {
        const answer = await assistant.extract(request);
        if (!isChanged) await ctx.db.execute(sql`update tags set about = 'boats I saw' where name = 'boats'`);
        isChanged = true;
        return answer;
      },
    };
    lined.tags.set("The yellow boat", ["boats"]);
    await ctx.db.execute(sql`insert into tag_looks (tag_id, entry_id, owner_id) select id, ${id}, owner_id from tags where name = 'boats'`);
    const waits = async () => (await ctx.db.execute(sql`select state from tag_looks where entry_id = ${id} and tag_id = (select id from tags where name = 'boats')`)).rows;
    expect(await lookNext(ctx.db, changing)).toBe("done");
    expect(await waits()).toEqual([{ state: "waiting" }]);
    expect(await lookNext(ctx.db, changing)).toBe("done");
    expect(await waits()).toEqual([{ state: "fits" }]);
  });

  it("goes no further with an entry that is deleted meanwhile", async () => {
    const id = await log("2026-12-31", { body: "Mended the kite, twine and all" });
    lined.tags.set("Mended the kite", ["repairs"]);
    await meant("repairs", "things I mended", { details: [{ id: randomUUID(), name: "What it is", kind: "words" }] });
    // Left alone, it is asked about more than once.
    expect(shapes).toContain("details");
    await ctx.db.execute(sql`update tag_looks set state = 'waiting' where entry_id = ${id}`);
    shapes.length = 0;
    const deleting: Assistant = {
      ...assistant,
      extract: async (request) => {
        const answer = await assistant.extract(request);
        if (shapes.length === 1) await send("DELETE", `/api/entries/${id}`);
        return answer;
      },
    };
    expect(await lookNext(ctx.db, deleting)).toBe("done");
    expect(shapes).toHaveLength(1);
    expect(await lookNext(ctx.db, deleting)).toBe("nothing");
    expect((await look("repairs")).found).toEqual([]);
  });

  it("asks about no more of a long entry than a model takes at once, and shows how it begins", async () => {
    await log("2026-12-29", { body: `Kept a diary on the boat. ${"Waves all day. ".repeat(1500)}` });
    lined.tags.set("Kept a diary", ["sea"]);
    const { found } = await meant("sea", "days at sea");
    const asked = abouts.find(({ text }) => text.includes("Kept a diary"))?.text.length ?? 0;
    expect([asked > 12_000, asked < 13_000]).toEqual([true, true]);
    expect(found.map((one) => one.says.length)).toEqual([400]);
  });

  it("shows so many at once, and says how many more there are", async () => {
    await send("PUT", "/api/tags/many", { byHand: false });
    const made = await ctx.db.insert(entries).values(Array.from({ length: 203 }, (_, at) => ({ ownerId, day: `1990-${String(1 + Math.floor(at / 28)).padStart(2, "0")}-${String(1 + (at % 28)).padStart(2, "0")}`, title: `One of many, ${at + 1}` }))).returning({ id: entries.id });
    await ctx.db.execute(sql`insert into tag_looks (tag_id, entry_id, owner_id, state) select t.id, e.id, t.owner_id, 'fits' from tags as t join entries as e on e.title like 'One of many%' where t.name = 'many'`);
    const { found, more } = await look("many");
    expect([found.length, more, found[0]?.says]).toEqual([200, 3, "One of many, 203"]);
    expect(await get<TagPageDTO>("/api/tags/many")).toMatchObject({ older: 203 });
    await ctx.db.delete(entries).where(inArray(entries.id, made.map(({ id }) => id)));
  });

  it("is begun anew only when what the tag is for changes", async () => {
    lined.tags.set("Pool party", ["parties"]);
    const { lookedAt, of } = await meant("parties", "parties I went to");
    expect(await meant("parties", "parties I went to", { details: [{ id: randomUUID(), name: "Whose", kind: "person" }] })).toMatchObject({ lookedAt, of });
    await send("PUT", "/api/tags/parties", { name: "Bashes" });
    const renamed = await look("bashes");
    expect(renamed).toMatchObject({ lookedAt, of });
    expect(says(renamed)).toEqual(["Pool party, I kept my shoes on"]);
    // What was found went by the old words.
    lined.tags.clear();
    const now = await meant("bashes", "parties I gave");
    expect(now).toMatchObject({ found: [], of });
    expect(now.lookedAt).not.toBe(lookedAt);
  });

  it("is over when nothing is left of what it was to look through", async () => {
    const release = holdModel();
    await send("PUT", "/api/tags/gone", { about: "things that are gone" });
    await ctx.db.execute(sql`delete from tag_looks where tag_id = (select id from tags where name = 'gone')`);
    release();
    await ctx.settled();
    expect(await look("gone")).toMatchObject({ found: [], lookedAt: expect.any(String) });

    // Also when the last one goes that the model could not be asked about. This one is the last, by its id.
    const last = "ffffffff-ffff-4fff-bfff-ffffffffffff";
    await send("PUT", `/api/entries/${last}`, { date: "unknown", title: "The very last lamp" }, 201);
    lined.about.set("The very last lamp", new AssistantProblem("away", { away: true }));
    const stuck = await meant("lights", "lights that I own");
    expect(stuck).toMatchObject({ seen: stuck.of - 1, lookedAt: null });
    await send("DELETE", `/api/entries/${last}`);
    await ctx.settled();
    expect((await look("lights")).lookedAt).not.toBeNull();
  });

  it("is over at once where nothing was logged before", async () => {
    await createUser(ctx.db, { email: "new@example.com", name: "Someone new" });
    const as = await ctx.login("new@example.com");
    await send("PUT", "/api/tags/first", { about: "the first of anything" }, 200, as);
    expect(await look("first", as)).toEqual({ can: true, of: 0, seen: 0, lookedAt: expect.any(String), found: [], more: 0 });
  });
});

describe("What is not looked for", () => {
  it("is a tag that is left to you, or that says nothing", async () => {
    lined.tags.set("Pool party", ["mine", "nameless"]);
    expect(await meant("mine", "what is mine", { byHand: true })).toEqual({ can: false, of: 0, seen: 0, lookedAt: null, found: [], more: 0 });
    expect(await meant("nameless", null)).toMatchObject({ can: true, of: 0, found: [], lookedAt: null });
    // Left to the assistant after all, it is looked for, and no longer when that is taken back.
    expect(says(await meant("mine", "what is mine", { byHand: false }))).toEqual(["Pool party, I kept my shoes on"]);
    expect(await meant("mine", "what is mine", { byHand: true })).toMatchObject({ found: [], of: 0 });
    expect(says(await meant("nameless", "what has no name"))).toHaveLength(1);
    expect(await meant("nameless", null)).toMatchObject({ found: [], of: 0 });
  });

  it("is looked for when you ask, unless you keep the tag to yourself or it is a trip that is over", async () => {
    await log("2026-10-18", { title: "Tomatoes are in the ground", tags: ["garden"] });
    lined.tags.set("Pool party", ["garden"]);
    const asked = await send<TagLookDTO>("POST", "/api/tags/garden/older/look");
    expect(asked).toMatchObject({ can: true, lookedAt: null });
    expect(asked.of).toBeGreaterThan(5);
    // While it is at it, asking again changes nothing.
    expect((await send<TagLookDTO>("POST", "/api/tags/garden/older/look")).of).toBe(asked.of);
    await ctx.settled();
    expect(says(await look("garden"))).toEqual(["Pool party, I kept my shoes on"]);
    // Also for one that says nothing yet and is on nothing.
    await send("PUT", "/api/tags/pools", { byHand: false });
    lined.tags.set("Pool party", ["pools"]);
    await send("POST", "/api/tags/pools/older/look");
    await ctx.settled();
    expect(says(await look("pools"))).toEqual(["Pool party, I kept my shoes on"]);

    await log("2018-04-02", { title: "Landed in Osaka", tags: ["Japan 2018"] });
    expect((await look("Japan 2018")).can).toBe(false);
    await send("POST", "/api/tags/Japan%202018/older/look", undefined, 409);
    await send("PUT", "/api/tags/Japan%202018", { about: "our two weeks in Japan" });
    expect((await look("Japan 2018")).can).toBe(true);
    await send("POST", "/api/tags/mine/older/look", undefined, 409);
    await send("POST", "/api/tags/nobody/older/look", undefined, 404);
    await ctx.settled();
  });

  it("is an entry that got the tag in another way since", async () => {
    lined.tags.set("Forty laps", ["sport"]);
    lined.tags.set("Pool party", ["sport"]);
    const offered = await meant("sport", "any sport I did");
    const [laps, party] = [idOf(offered, "Forty"), idOf(offered, "Pool")];
    await send("POST", "/api/tags/sport/entries", { entries: [laps], on: true });
    expect(says(await look("sport"))).toEqual(["Pool party, I kept my shoes on"]);
    expect(await get<TagPageDTO>("/api/tags/sport")).toMatchObject({ older: 1 });
    // An answer from a page that did not know that yet takes nothing off.
    expect(await answer("sport", [], [laps, party])).toEqual({ name: "sport", changed: [] });
    expect((await entryOf(laps)).tags).toContain("sport");
    // Nor does taking that back.
    await send("POST", "/api/tags/sport/entries", { entries: [party], on: true });
    await back("sport", party);
    expect((await entryOf(party)).tags).toContain("sport");
  });

  it("is a suggestion, from the time when there were such", async () => {
    const id = await log("2026-12-08", { title: "The orange lamp", status: "proposed" });
    lined.tags.set("The orange lamp", ["orange"]);
    expect((await meant("orange", "orange things")).found).toEqual([]);
    await ctx.db.delete(entries).where(eq(entries.id, id));
  });

  it("is somebody else's log, and nobody else sees what was found in yours", async () => {
    const id = randomUUID();
    await send("PUT", `/api/entries/${id}`, { date: "2026-10-20", title: "Pool party of somebody else" }, 201, other);
    lined.tags.set("Pool party", ["others"]);
    const mine = await meant("others", "what others did");
    expect(says(mine)).toEqual(["Pool party, I kept my shoes on"]);
    await send("GET", "/api/tags/others/older", undefined, 404, other);
    await send("POST", "/api/tags/others/older", { put: mine.found.map((one) => one.id), leave: [] }, 404, other);
    await send("POST", "/api/tags/others/older/look", undefined, 404, other);
    // With a tag of the same name it still reaches nothing of yours.
    await send("PUT", "/api/tags/others", { about: "what others did" }, 200, other);
    await ctx.settled();
    const theirs = await look("others", other);
    expect(says(theirs)).toEqual(["Pool party of somebody else"]);
    expect(theirs.of).toBe(1);
    expect(await send<TagManyDTO>("POST", "/api/tags/others/older", { put: mine.found.map((one) => one.id), leave: [] }, 200, other)).toEqual({ name: "others", changed: [] });
    expect((await look("others")).found).toHaveLength(1);
  });

  it("is among the questions once the assistant is through with looking, until you answered", async () => {
    const older = async (as?: string) => (await send<QuestionQueueDTO>("GET", "/api/questions", undefined, 200, as)).older.filter(({ tag }) => tag === "Asked");
    lined.tags.set("Pool party", ["Asked"]);
    lined.tags.set("Forty laps", ["Asked"]);
    const release = holdModel();
    await send("PUT", "/api/tags/Asked", { about: "what is asked about" });
    expect(await older()).toEqual([]);
    release();
    await ctx.settled();
    expect(await older()).toEqual([{ tag: "Asked", entries: 2 }]);
    expect(await older(other)).toEqual([]);
    const { found } = await look("Asked");
    await answer("Asked", [found[0]?.id ?? ""]);
    expect(await older()).toEqual([{ tag: "Asked", entries: 1 }]);
    await answer("Asked", [], [found[1]?.id ?? ""]);
    expect(await older()).toEqual([]);
  });

  it("goes with the tag and with the entry", async () => {
    lined.tags.set("Pool party", ["passing"]);
    lined.tags.set("The green kite", ["passing"]);
    const offered = await meant("passing", "what passes");
    await send("DELETE", `/api/entries/${idOf(offered, "The green")}`);
    expect(says(await look("passing"))).toEqual(["Pool party, I kept my shoes on"]);
    await send("DELETE", "/api/tags/passing");
    await send("GET", "/api/tags/passing/older", undefined, 404);
    const left = await ctx.db.execute(sql`select 1 from tag_looks as l where not exists (select 1 from tags as t where t.id = l.tag_id)`);
    expect(left.rows).toEqual([]);
  });

  it("is an answer that says nothing", async () => {
    await send("POST", "/api/tags/leaks/older", { put: [], leave: [] }, 400);
    await send("POST", "/api/tags/leaks/older", {}, 400);
    await send("POST", "/api/tags/leaks/older", { put: ["nothing"], leave: [] }, 400);
    await send("POST", "/api/tags/leaks/older", { back: [] }, 400);
    expect(await answer("leaks", [randomUUID()])).toEqual({ name: "leaks", changed: [] });
  });
});
