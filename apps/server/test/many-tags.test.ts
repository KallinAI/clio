import { randomUUID } from "node:crypto";
import type { DayDTO, EntryDTO, ImportUndoneDTO, NoteUploadResult, TagDTO, TagManyDTO, TagPageDTO } from "@forget-me-not/schema";
import { describe, expect, it } from "vitest";
import { goOver } from "../src/assist/night.ts";
import { importText } from "../src/import/load.ts";
import { assistant, ctx, day, form, get, holdModel, lined, other, ownerId, read, said, send, sureOf, write } from "./note-bench.ts";

/** One tag on many entries at once, which is how a trip is made, and what it leaves alone. */

const TRIP = "Duluth 2025";
const tag = (name: string, entries: (EntryDTO | string | undefined)[], on = true, status = 200, as?: string) =>
  send<TagManyDTO & { error?: string }>("POST", `/api/tags/${encodeURIComponent(name)}/entries`, { entries: entries.map((entry) => (typeof entry === "string" ? entry : entry?.id)), on }, status, as);
const its = async (date: string): Promise<DayDTO["entries"]> => (await day(date)).entries;
const byHand = (date: string, title: string, more: object = {}) => send<EntryDTO>("PUT", `/api/entries/${randomUUID()}`, { date, title, ...more }, 201);
const readAgain = async (entry: EntryDTO | undefined, status = 200) => {
  await send("POST", `/api/notes/${entry?.sources.notes[0]?.id}/read`, undefined, status);
  await ctx.settled();
};

describe("a tag on many entries", () => {
  it("is put on those without it, and says which those were", async () => {
    const [one, two, three] = [await byHand("2025-02-01", "Drove up"), await byHand("2025-02-02", "Walked on the ice", { tags: ["winter"] }), await byHand("2025-02", "Read by the fire")];
    expect(await tag(TRIP, [one, two])).toEqual({ name: TRIP, changed: expect.arrayContaining([one.id, two.id]) });
    // In other capitals it is the same tag, and it keeps the name it has.
    expect(await tag("DULUTH 2025", [one, two, three])).toEqual({ name: TRIP, changed: [three.id] });
    const page = await get<TagPageDTO>(`/api/tags/${encodeURIComponent(TRIP)}`);
    expect(page.items.map(({ title }) => title)).toEqual(["Walked on the ice", "Drove up", "Read by the fire"]);
    expect((await its("2025-02-02"))[0]?.tags).toEqual([TRIP, "winter"]);

    // The same the other way round takes back what it did, and nothing else.
    expect(await tag(TRIP, [three], false)).toEqual({ name: TRIP, changed: [three.id] });
    expect(await tag(TRIP, [three], false)).toEqual({ name: TRIP, changed: [] });
    expect((await get<TagPageDTO>(`/api/tags/${encodeURIComponent(TRIP)}`)).entries).toBe(2);
  });

  it("brings the details of a tag that is made with it", async () => {
    const entry = await byHand("2025-02-03", "The teapot for Dana");
    await tag("gift", [entry]);
    expect((await get<TagDTO[]>("/api/tags")).find(({ name }) => name === "gift")?.details.map(({ name }) => name)).toEqual(["What it is", "From", "To", "Occasion"]);
  });

  it("goes on nobody else's entries, and only on what is there", async () => {
    const [mine, gone] = [await byHand("2025-02-04", "Mine"), await byHand("2025-02-04", "Not for long")];
    await send("DELETE", `/api/entries/${gone.id}`);
    expect(await tag("stolen", [mine], true, 404, other)).toEqual({ error: "None of these entries are in your log any more." });
    expect(await send<TagDTO[]>("GET", "/api/tags", undefined, 200, other)).toEqual([]);
    expect(await tag("kept", [mine, gone])).toEqual({ name: "kept", changed: [mine.id] });
    await tag("kept", [mine], false, 404, other);
    expect((await its("2025-02-04"))[0]?.tags).toEqual(["kept"]);
    // Nor on a suggestion from before, which is no part of the log.
    const suggested = await byHand("2025-02-04", "Maybe");
    await ctx.pool.query("update entries set status = 'proposed' where id = $1", [suggested.id]);
    await tag("kept", [suggested], true, 404);
  });

  it("is refused without entries, for too many, and with a name no tag can have", async () => {
    const entry = await byHand("2025-02-05", "Something");
    await tag("x", [], true, 400);
    await tag("x", ["not an id"], true, 400);
    await tag("x", Array.from({ length: 1001 }, () => randomUUID()), true, 400);
    for (const name of ["one, two", "#one"]) expect(await tag(name, [entry], true, 400)).toEqual({ error: "A tag has no comma in it, and no # in front." });
    expect((await its("2025-02-05"))[0]?.tags).toEqual([]);
  });

  it("counts as a change to what an import brought in, so undoing that leaves it there", async () => {
    const line = (record: object) => JSON.stringify(record);
    const file = [line({ type: "header", format: 1, source: "trips" }), ...["Kept", "Not kept"].map((title, at) => line({ type: "entry", id: `e${at}`, date: `2015-06-0${at + 1}`, title }))].join("\n");
    const { batchId } = await importText(ctx.db, ownerId, file);
    const [kept] = await its("2015-06-01");
    await tag(TRIP, [kept]);
    const undone = await send<ImportUndoneDTO>("DELETE", `/api/imports/${batchId}`);
    expect(undone.removed.entries).toBe(1);
    expect((await its("2015-06-01")).map(({ title }) => title)).toEqual(["Kept"]);
    expect(await its("2015-06-02")).toEqual([]);
  });
});

describe("on what the assistant filled in", () => {
  it("it changes nothing else, and stays however often the note is read", async () => {
    lined.notes.set("Fish fry", [form("Fish fry with Dana", { people: ["Dana"], how: "in_person" })]);
    lined.tags.set("Fish fry", ["party"]);
    await write("2025-02-10", "Fish fry with Dana");
    const [before] = await its("2025-02-10");
    await tag(TRIP, [before]);
    const [after] = await its("2025-02-10");
    expect(after).toMatchObject({ id: before?.id, tags: [TRIP, "party"], filledIn: true });

    const times = read.length;
    lined.tags.set("Fish fry", ["party", TRIP.toUpperCase()]);
    await readAgain(after);
    expect(read.length).toBe(times + 1);
    expect((await its("2025-02-10"))[0]).toMatchObject({ tags: [TRIP, "party"], filledIn: true });

    // Other words are read anew, and it is still about the same trip.
    lined.notes.set("Pizza", [form("Pizza with Dana", { people: ["Dana"], how: "in_person" })]);
    await send("PATCH", `/api/notes/${after?.sources.notes[0]?.id}`, { text: "Pizza with Dana" });
    expect((await its("2025-02-10"))[0]?.tags).toEqual([TRIP]);
    await ctx.settled();
    expect((await its("2025-02-10"))[0]).toMatchObject({ title: "Pizza with Dana", tags: [TRIP] });

    // So are just your words.
    await send("POST", `/api/notes/${after?.sources.notes[0]?.id}/own-words`);
    expect((await its("2025-02-10"))[0]).toMatchObject({ title: "Pizza with Dana", tags: [TRIP], links: [], filledIn: false });

    // Until it comes off.
    await send("POST", `/api/entries/${(await its("2025-02-10"))[0]?.id}/tags/off`, { tag: TRIP });
    await readAgain((await its("2025-02-10"))[0]);
    expect((await its("2025-02-10"))[0]).toMatchObject({ tags: [], filledIn: true });
  });

  it("the note is not changed by that, and has a tag on or off, never both", async () => {
    lined.tags.set("Sledding", ["party"]);
    await write("2025-02-17", "Sledding on the golf course");
    const [entry] = await its("2025-02-17");
    const note = async () => (await ctx.pool.query<{ on: string[]; off: string[]; changed: string }>(`select tags_on as "on", tags_off as "off", updated_at::text as changed from notes where id = $1`, [entry?.sources.notes[0]?.id])).rows[0];
    const { changed } = (await note()) ?? {};
    await tag("Party", [entry], false);
    expect(await note()).toEqual({ on: [], off: ["party"], changed });
    await tag("PARTY", [entry]);
    expect(await note()).toEqual({ on: ["party"], off: [], changed });
    await tag("party", [entry], false);
    expect(await note()).toEqual({ on: [], off: ["party"], changed });
  });

  it("one you changed yourself stays yours", async () => {
    await write("2025-02-18", "Shoveled the driveway");
    const [entry] = await its("2025-02-18");
    const noteIds = entry?.sources.notes.map(({ id }) => id);
    await send("PUT", `/api/entries/${entry?.id}`, { date: "2025-02-18", title: "Shoveled twice", noteIds });
    await tag(TRIP, [entry]);
    await readAgain(entry, 409);
    expect(await its("2025-02-18")).toMatchObject([{ title: "Shoveled twice", tags: [TRIP] }]);
  });

  it("just your words have it, also when part of the note is yours already", async () => {
    lined.notes.set("Lighthouse", [form("Lighthouse with Dana", { people: ["Dana"], how: "in_person" }), form("Called Sam Reyes", { people: ["Sam Reyes"], how: "call" })]);
    await write("2025-02-19", "Lighthouse with Dana. Called Sam Reyes about the car.");
    const [lighthouse, call] = await its("2025-02-19");
    await tag(TRIP, [lighthouse, call]);
    const [noteId] = lighthouse?.sources.notes.map(({ id }) => id) ?? [];
    await send("PUT", `/api/entries/${lighthouse?.id}`, { date: "2025-02-19", title: "The lighthouse", noteIds: [noteId] });
    await send("POST", `/api/notes/${noteId}/own-words`);
    expect((await its("2025-02-19")).map(({ title, tags, links }) => [title, tags, links.length])).toEqual([["The lighthouse", [], 0], [call?.title ?? call?.body, [TRIP], 0]]);
  });

  it("it does not keep a note from being read the first time", async () => {
    lined.notes.set("Ice fishing", [form("Ice fishing with Dana", { people: ["Dana"], how: "in_person" }), form("Cards with Sam Reyes", { people: ["Sam Reyes"], how: "in_person" })]);
    const open = holdModel();
    await send<NoteUploadResult>("PUT", `/api/notes/${randomUUID()}`, { capturedAt: "2025-02-11T18:00:00.000Z", timezone: "America/Chicago", text: "Ice fishing with Dana. Cards with Sam Reyes in the evening." }, 201);
    const [waiting] = await its("2025-02-11");
    expect(waiting).toMatchObject({ filledIn: false, links: [] });
    await tag(TRIP, [waiting]);
    expect((await its("2025-02-11"))[0]).toMatchObject({ tags: [TRIP], filledIn: false });
    open();
    await ctx.settled();
    // It turned out to be two things, both of that note.
    expect((await its("2025-02-11")).map((entry) => [said(entry), entry.tags])).toEqual([
      [["with Dana Whitfield in_person"], [TRIP]],
      [["with Sam Reyes in_person"], [TRIP]],
    ]);
  });

  it("it stays where you put it when a note has more than one entry", async () => {
    lined.notes.set("Lighthouse", [form("Lighthouse with Dana", { people: ["Dana"], how: "in_person" }), form("Called Sam Reyes", { people: ["Sam Reyes"], how: "call" })]);
    await write("2025-02-12", "Lighthouse with Dana. Called Sam Reyes about the car.");
    const [lighthouse, call] = await its("2025-02-12");
    await tag(TRIP, [lighthouse]);
    // Read again, nobody could tell which of them it belongs to. So the entry is yours now, and the note is left alone.
    await readAgain(lighthouse, 409);
    expect((await its("2025-02-12")).map(({ tags }) => tags)).toEqual([[TRIP], []]);
    // With both of them there is nothing to tell apart any more, but what is yours stays yours.
    await tag(TRIP, [lighthouse, call]);
    await readAgain(call, 409);
    expect((await its("2025-02-12")).map(({ tags }) => tags)).toEqual([[TRIP], [TRIP]]);
    // Also with another tag that is on both from the start.
    await tag("winter", [lighthouse, call]);
    await readAgain(call, 409);
    expect((await its("2025-02-12")).map(({ tags }) => tags)).toEqual([[TRIP, "winter"], [TRIP, "winter"]]);
  });

  it("it does not keep notes from becoming one entry at night, nor from being taken apart", async () => {
    const date = "2025-02-13";
    await sureOf("Dana");
    lined.notes.set("Sauna with Dana", [form("Sauna with Dana", { people: ["Dana"], how: "in_person" })]);
    lined.together.set("The sauna was", "Sauna with");
    await write(date, "Sauna with Dana");
    await write(date, "The sauna was far too hot");
    // It came off one of them, and was put on the other by hand. That counts for the two together.
    const both = await its(date);
    await tag(TRIP, both);
    await send("POST", `/api/entries/${both[1]?.id}/tags/off`, { tag: TRIP });
    await goOver(ctx.db, assistant, ownerId, date);
    const [joined, ...rest] = await its(date);
    expect(rest).toEqual([]);
    expect(joined).toMatchObject({ tags: [TRIP], filledIn: true });
    expect((await day(date)).asked).toEqual([]);

    // Apart, each has what it had, at once and when it is read again.
    const open = holdModel();
    await send("POST", `/api/entries/${joined?.id}/apart`);
    const apart = async () => (await its(date)).map(({ title, tags }) => [title, tags]);
    const each = [["Sauna with Dana", [TRIP]], ["The sauna was far too hot", []]];
    expect(await apart()).toEqual(each);
    open();
    await ctx.settled();
    expect(await apart()).toEqual(each);
  });

  it("part of a longer note has it when it is taken apart, though the rest is yours by then", async () => {
    const date = "2025-02-20";
    lined.notes.set("At Joe's", [form("", { people: ["Dana"], how: "in_person" })]);
    lined.notes.set("Good day", [form("Mended the canoe"), form("Dinner with Dana", { people: ["Dana"], how: "in_person" })]);
    await write(date, "At Joe's with Dana");
    await write(date, "Good day. Mended the canoe in the garage.\nThe dinner with Dana was lovely, we stayed until they closed.");
    const [, canoe, dinner] = await its(date);
    await tag(TRIP, [canoe, dinner]);
    lined.together.set(dinner?.title ?? "", "At Joe's");
    await goOver(ctx.db, assistant, ownerId, date);
    const [joined, rest] = await its(date);
    expect([joined?.sources.notes.length, joined?.tags, rest?.id]).toEqual([2, [TRIP], canoe?.id]);
    await send("POST", `/api/entries/${rest?.id}/right`);
    await send("POST", `/api/entries/${joined?.id}/apart`);
    await ctx.settled();
    const apart = await its(date);
    expect(apart.map(({ title, tags }) => [title?.slice(0, 14), tags])).toEqual([["At Joe's with ", []], [canoe?.title?.slice(0, 14), [TRIP]], ["The dinner wit", [TRIP]]]);
  });

  it("it goes by its new name, and is gone once it is deleted", async () => {
    await write("2025-02-14", "Skated on the bay");
    const [entry] = await its("2025-02-14");
    await tag("Lake trip", [entry]);
    await send("PUT", "/api/tags/Lake%20trip", { name: "Lake Superior" });
    await readAgain(entry);
    expect((await its("2025-02-14"))[0]?.tags).toEqual(["Lake Superior"]);
    await send("DELETE", "/api/tags/lake%20superior");
    await readAgain(entry);
    expect((await its("2025-02-14"))[0]?.tags).toEqual([]);
    expect((await get<TagDTO[]>("/api/tags")).some(({ name }) => /lake/i.test(name))).toBe(false);
  });

  it("someone the assistant added goes along when only a detail of it still named them", async () => {
    lined.notes.set("Lunch", [form("Lunch with Theo", { people: ["Theo"], how: "in_person" })]);
    lined.notes.set("Got Theo", [form("Got Theo a sled")]);
    lined.tags.set("Got Theo", ["gift"]);
    lined.details.set("Got Theo", { To: ["Theo"] });
    await write("2025-02-15", "Lunch with Theo");
    await write("2025-02-16", "Got Theo a sled");
    const [[lunch], [sled]] = [await its("2025-02-15"), await its("2025-02-16")];
    expect(sled?.tagValues).toMatchObject([{ name: "To", thing: { name: "Theo" } }]);
    const people = async () => (await get<{ name: string }[]>("/api/things")).map(({ name }) => name);
    await send("DELETE", `/api/entries/${lunch?.id}`);
    expect(await people()).toContain("Theo");
    await tag("gift", [sled], false);
    expect(await people()).not.toContain("Theo");
  });
});
