import type { DayDTO, EntryDTO, NoteDTO, ThingDTO } from "@forget-me-not/schema";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { NAMING_VERSION } from "../src/assist/nameEarlier.ts";
import { joinEntries } from "../src/assist/join.ts";
import { daysToGoOver, goOver } from "../src/assist/night.ts";
import { AssistantProblem } from "../src/assist/provider.ts";
import { asked, notes } from "../src/db/schema.ts";
import { answer, assistant, ctx, day, form, get, holdModel, known, labels, lined, ownerId, said, send, shapes, sureOf, valueOf, write } from "./note-bench.ts";

/**
 * Notes from before everybody in them was looked for get that later, and
 * nothing else about their entries changes. The log knows Dana Whitfield, Sam
 * Okafor and Sam Reyes before the first note.
 */

const before = sql`now() - interval '3 hours'`;

/** A note as it was read before that: without whoever it only names, and without a question about anybody. */
async function readBefore(date: string, text: string, ...parts: Parameters<typeof form>[]): Promise<NoteDTO> {
  if (parts.length > 0) lined.notes.set(text.slice(0, 20), parts.map(([title, some]) => form(title, some)));
  const note = await write(date, text);
  await asItWas(note.id);
  return note;
}
/** Its entries, untouched since three hours ago, without what is looked for only now. */
async function asItWas(noteId: string): Promise<void> {
  await ctx.db.delete(asked).where(eq(asked.noteId, noteId));
  await ctx.db.execute(sql`delete from entry_links where role = 'mentioned' and entry_id in (select entry_id from entry_sources where note_id = ${noteId})`);
  await ctx.db.execute(sql`update entries set clio_at = case when clio_at = updated_at then ${before} else clio_at end, updated_at = ${before} where id in (select entry_id from entry_sources where note_id = ${noteId})`);
  await ctx.db.update(notes).set({ updatedAt: before, namedVersion: NAMING_VERSION }).where(eq(notes.id, noteId));
  shapes.length = 0;
}
/** Has the assistant see to some notes that were read before. */
async function seeTo(...its: NoteDTO[]): Promise<void> {
  for (const { id } of its) await ctx.db.update(notes).set({ namedVersion: 0, updatedAt: sql`${notes.updatedAt}` }).where(eq(notes.id, id));
  await ctx.settled();
}
const times = async (note: NoteDTO) =>
  (await ctx.db.execute<{ note: string; entry: string; clio: string }>(sql`
    select n.updated_at::text as note, e.updated_at::text as entry, e.clio_at::text as clio from notes as n join entry_sources as s on s.note_id = n.id join entries as e on e.id = s.entry_id where n.id = ${note.id} order by e.id`)).rows;
const versionOf = async (note: NoteDTO) => (await ctx.db.select({ version: notes.namedVersion }).from(notes).where(eq(notes.id, note.id)))[0]?.version;
const texts = ({ asked }: DayDTO) => asked.map(({ text }) => text);
const person = async (name: string) => (await get<ThingDTO[]>("/api/things?kind=person")).find((one) => one.name === name);
const saveOf = (entry: EntryDTO | undefined, more: object) => ({
  date: entry?.date,
  title: entry?.title,
  body: entry?.body,
  noteIds: entry?.sources.notes.map(({ id }) => id),
  links: entry?.links.map(({ role, thing, detail }) => ({ role, thingId: thing.id, detail })),
  ...more,
});

describe("a note from before", () => {
  it("gets everybody it names, asks who they are, and is otherwise as it was", async () => {
    const note = await readBefore("2026-01-05", "Mailed the seeds to Priya, and the pot to Dana Whitfield");
    const [old] = (await day("2026-01-05")).entries;
    expect(said(old)).toEqual([]);
    await goOver(ctx.db, assistant, ownerId, "2026-01-05");
    const its = await times(note);
    lined.named.set("Mailed the seeds", { people: ["Priya", "Dana Whitfield"] });
    await seeTo(note);
    const now = await day("2026-01-05");
    expect(now.entries.map(said)).toEqual([["mentioned Priya", "mentioned Dana Whitfield"]]);
    expect(now.entries).toMatchObject([{ id: old?.id, title: old?.title, body: null, filledIn: true }]);
    expect(texts(now)).toEqual(["Who is Priya?"]);
    expect(await times(note)).toEqual(its);
    // Its day was gone over long ago, and is not again because of this.
    expect((await daysToGoOver(ctx.db, { quietMs: 0 })).map((one) => one.day)).not.toContain("2026-01-05");
    // It was not read again for that, and is not looked at once more.
    expect(shapes).toEqual(["names", "who"]);
    await ctx.settled();
    expect(shapes).toHaveLength(2);
    expect(await versionOf(note)).toBe(NAMING_VERSION);
    // The answer is as good as one to a question from today.
    await answer(now.asked[0], "Priya Nair, my neighbor");
    expect((await day("2026-01-05")).entries.map(said)).toEqual([["mentioned Priya Nair", "mentioned Dana Whitfield"]]);
    expect(await person("Priya Nair")).toMatchObject({ data: { relationship: "neighbor" } });
  });

  it("asks once whether a first name was taken for the right one, and leaves them there until then", async () => {
    const note = await readBefore("2026-01-06", "Tea with Okafor in the garden", ["", { people: ["Okafor"], how: "in_person" }]);
    expect((await day("2026-01-06")).entries.map(said)).toEqual([["with Sam Okafor in_person"]]);
    lined.named.set("Tea with Okafor", { people: ["Okafor"] });
    await seeTo(note);
    const now = await day("2026-01-06");
    expect(now.entries.map(said)).toEqual([["with Sam Okafor in_person"]]);
    expect(texts(now)).toEqual(['Is "Okafor" Sam Okafor?']);
    expect(labels(now.asked[0])).toEqual(["Yes, Sam Okafor", "Someone new", 'Leave out "Okafor" from now on']);
    await answer(now.asked[0], valueOf(now.asked[0], "Yes"));

    const again = await readBefore("2026-01-07", "Tea with Okafor in the garden", ["", { people: ["Okafor"], how: "in_person" }]);
    await seeTo(again);
    expect(texts(await day("2026-01-07"))).toEqual([]);
  });

  it("offers whoever else could be meant by now", async () => {
    const things = ["Imre Lund", "Imre Falk"].map((name) => ({ id: crypto.randomUUID(), kind: "person", name }));
    await send("PUT", `/api/entries/${crypto.randomUUID()}`, { date: "2025-01-01", title: "One Imre", newThings: things.slice(0, 1), links: [{ thingId: things[0]?.id, role: "with", detail: { medium: "in_person" } }] }, 201);
    const note = await readBefore("2026-01-08", "Darts with Imre", ["", { people: ["Imre"], how: "in_person" }]);
    await send("PUT", `/api/entries/${crypto.randomUUID()}`, { date: "2025-01-02", title: "Another", newThings: things.slice(1), links: [{ thingId: things[1]?.id, role: "with", detail: { medium: "in_person" } }] }, 201);
    lined.named.set("Darts with Imre", { people: ["Imre"] });
    await seeTo(note);
    const { entries: its, asked: open } = await day("2026-01-08");
    // The one who is there stays there until you say something else.
    expect(its.map(said)).toEqual([["with Imre Lund in_person"]]);
    expect(open.map(labels)).toEqual([["Yes, Imre Lund", "Imre Falk", "Someone new", 'Leave out "Imre" from now on']]);
  });

  it("knows an author from a friend", async () => {
    const note = await readBefore("2026-01-09", "Read Octavia Butler until my cousin Thaddeus called");
    lined.named.set("Read Octavia Butler", { people: ["Octavia Butler", "my cousin Thaddeus"] });
    lined.who.set("Octavia Butler", "famous");
    await seeTo(note);
    const now = await day("2026-01-09");
    expect(now.entries.map(said)).toEqual([["mentioned Octavia Butler", "mentioned Thaddeus"]]);
    expect(now.asked).toEqual([]);
    expect(await person("Octavia Butler")).toMatchObject({ data: { public: true } });
    expect(await person("Thaddeus")).toMatchObject({ data: { relationship: "cousin" } });
  });

  it("gets each of them on the entry that names them", async () => {
    const text = "Fixed the gate.\nWatched Heat after Ulla wrote.";
    const note = await readBefore("2026-01-10", text, ["Fixed the gate"], ["Watched Heat"]);
    lined.named.set("Fixed the gate", { people: ["Ulla"] });
    await seeTo(note);
    expect((await day("2026-01-10")).entries.map((entry) => [entry.title, said(entry)])).toEqual([["Fixed the gate", []], ["Watched Heat after Ulla wrote", ["mentioned Ulla"]]]);
  });
});

describe("an entry you wrote on yourself", () => {
  it("gets whoever its words name now, and stays yours", async () => {
    const note = await readBefore("2026-01-12", "Fed the cat for Ulla Berg");
    const [entry] = (await day("2026-01-12")).entries;
    await send("PUT", `/api/entries/${entry?.id}`, saveOf(entry, { title: "Fed the cat for Mara Voss" }));
    const its = await times(note);
    lined.named.set("Fed the cat for Mara", { people: ["Mara Voss"] });
    lined.named.set("Fed the cat for Ulla", { people: ["Ulla Berg"] });
    await seeTo(note);
    const now = await day("2026-01-12");
    expect(now.entries.map(said)).toEqual([["mentioned Mara Voss"]]);
    expect(now.entries[0]?.filledIn).toBe(false);
    expect(await times(note)).toEqual(its);
  });

  it("is asked nothing about whom you left on it", async () => {
    lined.company.set("Femke", "only named");
    const note = await readBefore("2026-01-13", "Squash with Reyes, still with the racket of Femke", ["", { people: ["Reyes"], how: "in_person" }]);
    const [entry] = (await day("2026-01-13")).entries;
    await send("PUT", `/api/entries/${entry?.id}`, saveOf(entry, { tags: ["sport"] }));
    lined.named.set("Squash with Reyes", { people: ["Reyes", "Femke"] });
    await seeTo(note);
    const now = await day("2026-01-13");
    expect(now.entries.map(said)).toEqual([["with Sam Reyes in_person", "mentioned Femke"]]);
    expect(texts(now)).toEqual(["Who is Femke?"]);
  });
});

describe("notes that became one entry", () => {
  it("each bring whom they name, once", async () => {
    await sureOf("Dana");
    const date = "2026-01-14";
    for (const name of ["Joost", "Wendeline"]) lined.company.set(name, "only named");
    const first = await readBefore(date, "Pizza with Dana, after a recipe from Joost", ["", { people: ["Dana"], how: "in_person" }]);
    const second = await readBefore(date, "The recipe of Joost is from Wendeline");
    const its = (await day(date)).entries.map(({ id }) => id);
    await ctx.db.transaction((tx) => joinEntries(tx, ownerId, its));
    lined.named.set("Pizza with Dana", { people: ["Dana", "Joost", "Wendeline"] });
    lined.named.set("The recipe of Joost", { people: ["Joost", "Wendeline"] });
    await seeTo(first, second);
    const now = await day(date);
    expect(now.entries.map(said)).toEqual([["with Dana Whitfield in_person", "mentioned Joost", "mentioned Wendeline"]]);
    expect(texts(now).sort()).toEqual(["Who is Joost?", "Who is Wendeline?"]);
    // What each of them asks goes with it when it is taken apart.
    const rows = await ctx.db.select({ noteId: asked.noteId, about: asked.about }).from(asked).where(eq(asked.state, "open"));
    expect(rows.find(({ about }) => about.link?.name === "Wendeline")?.noteId).toBe(second.id);
  });
});

describe("what is left alone", () => {
  it("is a note in just your words", async () => {
    const note = await readBefore("2026-01-15", "Kept this one plain for Ingrid");
    await send("POST", `/api/notes/${note.id}/own-words`, {});
    lined.named.set("Kept this one plain", { people: ["Ingrid"] });
    await seeTo(note);
    expect((await day("2026-01-15")).entries.map(said)).toEqual([[]]);
    expect(shapes).toEqual([]);
  });

  it("is a note you take out while it is looked at", async () => {
    const note = await readBefore("2026-01-16", "Lent the ladder to Casper");
    lined.named.set("Lent the ladder", { people: ["Casper"] });
    const open = holdModel();
    await ctx.db.update(notes).set({ namedVersion: 0 }).where(eq(notes.id, note.id));
    const [entry] = (await day("2026-01-16")).entries;
    const done = ctx.settled();
    while (shapes.length === 0) await new Promise((next) => setTimeout(next, 5));
    await send("DELETE", `/api/entries/${entry?.id}`);
    open();
    await done;
    expect((await day("2026-01-16")).entries).toEqual([]);
    expect(await person("Casper")).toBeUndefined();
  });

  it("is an answer nothing can be made of, and it is not asked for again", async () => {
    const note = await readBefore("2026-01-17", "Wrote to Leopold");
    lined.named.set("Wrote to Leopold", new AssistantProblem("Nonsense.", { invalid: true }));
    await seeTo(note);
    expect((await day("2026-01-17")).entries.map(said)).toEqual([[]]);
    expect(await versionOf(note)).toBe(NAMING_VERSION);
  });
});

it("goes on where it was once the model answers again, and newer notes go first", async () => {
  const [older, newer] = [await readBefore("2026-01-18", "A card for Henrike"), await readBefore("2026-01-19", "A card for Lorenz")];
  lined.named.set("A card for Henrike", { people: ["Henrike"] });
  lined.named.set("A card for Lorenz", new AssistantProblem("Away.", { away: true }));
  await seeTo(older, newer);
  expect([await versionOf(older), await versionOf(newer)]).toEqual([0, 0]);
  lined.named.set("A card for Lorenz", { people: ["Lorenz"] });
  await ctx.settled();
  expect([await versionOf(older), await versionOf(newer)]).toEqual([NAMING_VERSION, NAMING_VERSION]);
  expect((await day("2026-01-18")).entries.map(said)).toEqual([["mentioned Henrike"]]);
});

it("goes by what you answered about that note, and does not ask it again", async () => {
  lined.notes.set("Sauna with Sam", [form("", { people: ["Sam"], how: "in_person" })]);
  const note = await write("2026-01-21", "Sauna with Sam");
  const [question] = (await day("2026-01-21")).asked;
  await answer(question, known["Sam Reyes"] ?? "");
  lined.named.set("Sauna with Sam", { people: ["Sam"] });
  await seeTo(note);
  expect(texts(await day("2026-01-21"))).toEqual([]);
  expect((await day("2026-01-21")).entries.map(said)).toEqual([["with Sam Reyes in_person"]]);
});
