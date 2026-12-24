import { randomUUID } from "node:crypto";
import { asWritten, type EntryDTO, type ImportReport, type KnownNotesDTO, noteKey, type NoteEntry, pastedFile, readPasted, type ReadLink, type ThingKind } from "@forget-me-not/schema";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { goodreadsFile } from "./goodreads-file.ts";
import { createTestContext, type TestContext } from "./helpers.ts";
import { type Person, person, records } from "./person.ts";

/**
 * Entries of a file about the same people, places or works as something the log
 * has for that day. Breakfast with Pat and dancing with Pat are both "with Pat",
 * and the words are all that tells them apart. So no words may be left out
 * unless they are there already, or somebody was asked.
 */

let t: TestContext;
let count = 0;
beforeAll(async () => {
  t = await createTestContext();
});
afterAll(() => t.cleanup());

const DAY = "2020-10-06";
const ROLES = { person: "with", place: "at", work: "read" } as const;
type Named = keyof typeof ROLES;
const about = (kind: Named, thingId: string) => ({ thingId, role: ROLES[kind], detail: kind === "person" ? { medium: "in_person" as const } : {} });

/** Somebody with a few things in their log, and a way to write about them. */
async function someone(...names: [kind: Named, name: string][]) {
  const me = await person(t, `double-${(count += 1)}@example.com`);
  const ids = new Map(names.map(([, name]) => [name, randomUUID()]));
  const kinds = new Map<string, Named>(names.map(([kind, name]) => [name, kind]));
  await me.entry({
    date: "1999-01-01",
    title: "What there is",
    newThings: names.map(([kind, name]) => ({ id: ids.get(name) ?? "", kind: kind as ThingKind, name, data: kind === "work" ? { medium: "book" } : {} })),
    links: [...ids.values()].map((thingId) => ({ thingId, role: "mentioned" as const, detail: {} })),
  });
  const wrote = (date: string, title: string | null, names: string[], body: string | null = null) =>
    me.entry({ date, title, body, links: names.map((name) => about(kinds.get(name) ?? "person", ids.get(name) ?? "")) });
  const look = (text: string, decisions: Record<string, string> = {}) => me.send<ImportReport>("POST", "/api/imports/look", { format: "clio", text, decisions });
  const bring = (text: string, decisions: Record<string, string> = {}, batch: string = randomUUID()) => me.send<ImportReport>("PUT", `/api/imports/${batch}`, { format: "clio", text, decisions });
  /** What the log says about a day. */
  const on = async (date: string) => (await me.get<EntryDTO[]>("/api/entries?limit=100")).filter((entry) => entry.date === date).map(({ title, body }) => title ?? body).sort();
  /** The names in a file are the ones in the log. */
  const theirs = (prefix: string) => Object.fromEntries([...ids].map(([name, id]) => [`${prefix}:${name.toLowerCase()}`, id]));
  return { ...me, ids, wrote, look, bring, on, theirs };
}

const link = (kind: Named, name: string): ReadLink => ({ name, kind, role: ROLES[kind], detail: kind === "person" ? { medium: "in_person" } : {}, medium: kind === "work" ? "book" : null });
/** One part of a pasted note, the way it comes in once it is read. */
const told = (date: string, text: string, links: ReadLink[] = [], more: Partial<NoteEntry> = {}): NoteEntry => ({ ...asWritten(text), links, date, id: `${noteKey({ date, text })}:0`, ...more });
const isKnown = async (me: Pick<Person, "send">, ...notes: { date: string; text: string }[]) => (await me.send<KnownNotesDTO>("POST", "/api/imports/notes/known", { keys: notes.map(noteKey) })).known.length;
const asked = ({ doubles }: ImportReport) => doubles.map(({ title, body, existing, likely, decided }) => ({ says: title ?? body, there: existing.map((one) => one.title ?? one.body), likely, decided }));

describe("a day of a pasted note", () => {
  it("comes in when it tells of something else with the same person, and says what is there", async () => {
    const me = await someone(["person", "Pat"]);
    await me.wrote(DAY, "Breakfast with Pat", ["Pat"]);
    const file = pastedFile([], [told(DAY, "Went dancing with Pat", [link("person", "Pat")]), told("2020-10-08", "Went on a hike")]);
    const look = await me.look(file);
    expect(look).toMatchObject({ ok: true, inserted: { entries: 2 }, skipped: { entries: 0 }, conflicts: [] });
    expect(asked(look)).toEqual([{ says: "Went dancing with Pat", there: ["Breakfast with Pat"], likely: "new", decided: null }]);
    expect(look.doubles[0]).toMatchObject({ date: DAY, existing: [{ date: DAY, inFile: false }] });

    // Nothing has to be answered, and nothing is lost when nobody does.
    expect(await me.bring(file, me.theirs("person"))).toMatchObject({ ok: true, inserted: { entries: 2 } });
    expect(await me.on(DAY)).toEqual(["Breakfast with Pat", "Went dancing with Pat"]);
    expect(await me.on("2020-10-08")).toEqual(["Went on a hike"]);
    expect(await isKnown(me, { date: DAY, text: "Went dancing with Pat" }, { date: "2020-10-08", text: "Went on a hike" })).toBe(2);
    expect(await me.look(file)).toMatchObject({ ok: true, doubles: [], inserted: { entries: 0 }, skipped: { entries: 2 } });
  });

  it("stays out when you say that it is the same, and is not asked about again", async () => {
    const me = await someone(["person", "Pat"]);
    await me.wrote(DAY, "Breakfast with Pat", ["Pat"]);
    const file = pastedFile([], [told(DAY, "eggs and coffee, Pat was late again", [link("person", "Pat")])]);
    const [double] = (await me.look(file)).doubles;
    const said = { [double?.id ?? ""]: "same" };
    const look = await me.look(file, said);
    expect(look).toMatchObject({ ok: true, inserted: { entries: 0 }, skipped: { entries: 1 } });
    expect(asked(look)).toEqual([{ says: "eggs and coffee, Pat was late again", there: ["Breakfast with Pat"], likely: "new", decided: "same" }]);

    const batch = randomUUID();
    await me.bring(file, { ...me.theirs("person"), ...said }, batch);
    expect(await me.on(DAY)).toEqual(["Breakfast with Pat"]);
    expect(await isKnown(me, { date: DAY, text: "eggs and coffee, Pat was late again" })).toBe(1);
    expect(await me.look(file)).toMatchObject({ doubles: [], inserted: { entries: 0 }, skipped: { entries: 1 } });
    // Taken out again, it is as if nobody had said so.
    await me.undo(batch);
    expect(await isKnown(me, { date: DAY, text: "eggs and coffee, Pat was late again" })).toBe(0);
    expect((await me.look(file)).doubles).toHaveLength(1);
  });

  it("is known by its words, however they are written and whatever else is said with them", async () => {
    const me = await someone(["person", "Pat"]);
    await me.wrote(DAY, "Went dancing with Pat.", ["Pat"]);
    await me.wrote("2020-10-07", "A long day", ["Pat"], "Up early.\n\n“Lunch” with Pat,\nand then home. Slept badly.");
    const file = pastedFile([], [
      told(DAY, "went  dancing with pat", [link("person", "Pat")]),
      told("2020-10-07", "lunch with Pat, and then home", [link("person", "Pat")], { title: "Out for lunch", body: "\"lunch\" with Pat, and then home" }),
    ]);
    expect(await me.look(file)).toMatchObject({ ok: true, doubles: [], inserted: { entries: 0 }, skipped: { entries: 2 } });
    // One word more or less is another text.
    expect(asked(await me.look(pastedFile([], [told(DAY, "Dancing with Pat all night", [link("person", "Pat")])])))).toHaveLength(1);
    expect(asked(await me.look(pastedFile([], [told("2020-10-07", "unch with Pat", [link("person", "Pat")])])))).toHaveLength(1);
  });

  it("is held against everything that is about the same on that day, and nothing else", async () => {
    const me = await someone(["person", "Pat"], ["person", "Kit"], ["place", "Lisbon"]);
    await me.wrote(DAY, "Breakfast with Pat", ["Pat"]);
    await me.wrote(DAY, "Movie night with Pat and Kit", ["Pat", "Kit"]);
    await me.wrote("2020-10-07", "Lisbon", ["Lisbon"]);
    const file = pastedFile([], [
      told(DAY, "Pat told me the news", [link("person", "Pat")]),
      told(DAY, "Kit's birthday, Pat baked", [link("person", "Kit"), link("person", "Pat")]),
      told("2020-10-05", "Tea with Pat", [link("person", "Pat")]),
      // What the photos showed of that day has no words of yours.
      told("2020-10-07", "Walked all the way up to the castle", [link("place", "Lisbon")]),
    ]);
    const look = await me.look(file);
    expect(look).toMatchObject({ inserted: { entries: 4 } });
    expect(asked(look).map(({ says, there }) => [says, there.sort()])).toEqual([
      ["Pat told me the news", ["Breakfast with Pat", "Movie night with Pat and Kit"]],
      ["Kit's birthday, Pat baked", ["Movie night with Pat and Kit"]],
      ["Walked all the way up to the castle", ["Lisbon"]],
    ]);
  });

  it("comes in with its own words, also about a book the log knows you read that day", async () => {
    const me = await someone(["work", "Dune"]);
    await me.wrote(DAY, "Read Dune", ["Dune"]);
    const look = await me.look(pastedFile([], [told(DAY, "finished Dune on the train, cried", [link("work", "Dune")])]));
    expect(look).toMatchObject({ inserted: { entries: 1 } });
    expect(asked(look)).toEqual([{ says: "finished Dune on the train, cried", there: ["Read Dune"], likely: "new", decided: null }]);
  });
});

describe("a line of a pasted list", () => {
  it("is not doubled when you have it, and what it says besides is shown before it is left out", async () => {
    const me = await someone(["work", "Dune"], ["work", "Emma"], ["work", "Walden"]);
    await me.wrote("2019-05-14", "Finished it at last", ["Dune"]);
    await me.wrote("2019-06-01", "Emma, all in one day", ["Emma"]);
    await me.wrote("2019-07-01", "Done with Walden", ["Walden"], "Slow, but I am glad I did. Loved the ending");
    const file = pastedFile(readPasted("Books I read\n- Dune (loved the ending)\n- Emma\n- Walden (loved the ending)"));
    const look = await me.look(file, me.theirs("book"));
    // It was read once, whatever is said about it.
    expect(look).toMatchObject({ ok: true, inserted: { entries: 0 }, skipped: { entries: 3 } });
    expect(asked(look)).toEqual([{ says: "Read Dune", there: ["Finished it at last"], likely: "same", decided: null }]);
    expect(look.doubles[0]).toMatchObject({ date: "unknown", existing: [{ date: "2019-05-14" }] });
    expect(look.doubles[0]?.body).toMatch(/loved the ending/i);

    const kept = { ...me.theirs("book"), [look.doubles[0]?.id ?? ""]: "new" };
    expect(await me.bring(file, kept)).toMatchObject({ ok: true, inserted: { entries: 1 }, skipped: { entries: 2 } });
    expect(await me.on("unknown")).toEqual(["Read Dune"]);
  });
});

describe("a file from elsewhere", () => {
  const file = (...lines: object[]) => [{ type: "header", format: 1, source: "my-notes" }, ...lines].map((line) => JSON.stringify(line)).join("\n");
  const pat = { type: "thing", id: "p:pat", kind: "person", name: "Pat" };
  const dune = { type: "thing", id: "w:dune", kind: "work", name: "Dune", data: { medium: "book" } };
  const withPat = [{ thing: "p:pat", role: "with", detail: { medium: "in_person" } }];
  const ofDune = [{ thing: "w:dune", role: "read" }];

  it("keeps two things with one person apart, and takes a book read twice on a day for once", async () => {
    const me = await someone(["person", "Pat"], ["work", "Dune"]);
    await me.wrote(DAY, "Breakfast with Pat", ["Pat"]);
    await me.wrote(DAY, "Read Dune", ["Dune"]);
    const look = await me.look(
      file(
        pat,
        dune,
        { type: "entry", id: "e1", date: DAY, title: "Dancing", body: "Pat knows all the steps.", links: withPat },
        { type: "entry", id: "e2", date: DAY, title: "Finished Dune", links: ofDune },
        // Nothing but who was there, and that is known.
        { type: "entry", id: "e3", date: DAY, links: withPat },
      ),
    );
    expect(look).toMatchObject({ ok: true, inserted: { entries: 1 }, skipped: { entries: 2 } });
    expect(asked(look).map(({ says, likely }) => [says, likely])).toEqual([["Dancing", "new"], ["Finished Dune", "same"]]);
    // An answer is about that one entry, and only one of the two words is an answer.
    const ids = look.doubles.map(({ id }) => id);
    expect(new Set([...ids, "p:pat", "w:dune"]).size).toBe(4);
    expect(await me.look(file(pat, dune, { type: "entry", id: "e2", date: DAY, title: "Finished Dune", links: ofDune }), { [ids[1] ?? ""]: "new" })).toMatchObject({ inserted: { entries: 1 } });
  });

  it("never drops what has no date because of somebody who is in it", async () => {
    const me = await someone(["person", "Pat"]);
    await me.wrote(DAY, "Breakfast with Pat", ["Pat"]);
    await me.wrote("unknown", "Met Pat's parents", ["Pat"]);
    const entry = (id: string, title: string) => ({ type: "entry", id, date: "unknown", title, links: withPat });
    // Everything with Pat, ever, is nothing to ask about. What says the same and has a date is enough.
    const its = file(pat, entry("e1", "Learned to sail"), entry("e2", "breakfast with Pat"), entry("e3", "Met Pat's parents."));
    expect(await me.look(its)).toMatchObject({ doubles: [], inserted: { entries: 1 }, skipped: { entries: 2 } });
    await me.bring(its, { "p:pat": me.ids.get("Pat") ?? "" });
    expect(await me.on("unknown")).toEqual(["Learned to sail", "Met Pat's parents"]);
  });

  it("shows what is said twice in the file itself, and nothing of what nobody wrote", async () => {
    const me = await someone(["work", "Emma"]);
    const its = file(dune, { type: "entry", id: "e1", date: "2021-03", title: "Read Dune", links: ofDune }, { type: "entry", id: "e2", date: "unknown", title: "Kit lent me Dune", links: ofDune });
    const look = await me.look(its);
    expect(look).toMatchObject({ inserted: { entries: 1 }, skipped: { entries: 1 } });
    expect(look.doubles).toMatchObject([{ title: "Kit lent me Dune", likely: "same", existing: [{ date: "2021-03", title: "Read Dune", inFile: true }] }]);

    // Goodreads has the stars you gave it, and calls it "Read Emma".
    await me.wrote("2019-05-14", "Emma on the porch", ["Emma"]);
    const text = goodreadsFile([{ id: 2, title: "Emma", author: "Jane Austen", read: "2019/05/14", rating: 5 }]);
    expect(await me.send<ImportReport>("POST", "/api/imports/look", { format: "goodreads", text })).toMatchObject({ ok: true, doubles: [], inserted: { entries: 0 }, skipped: { entries: 1 } });
  });
});

describe("an export", () => {
  it("brings back what you deleted, also when something else was written about that day since", async () => {
    const me = await someone(["person", "Pat"], ["work", "Dune"]);
    const dancing = await me.wrote(DAY, "Went dancing with Pat", ["Pat"]);
    const read = await me.wrote(DAY, "Stayed up until three to finish it", ["Dune"]);
    const whole = await me.exported();
    for (const { id } of [dancing, read]) await me.send("DELETE", `/api/entries/${id}`);
    await me.wrote(DAY, "Breakfast with Pat", ["Pat"]);
    await me.wrote(DAY, "Read Dune", ["Dune"]);
    const look = await me.look(whole);
    expect(look).toMatchObject({ ok: true, inserted: { entries: 2 } });
    expect(asked(look).map(({ says, likely }) => [says, likely])).toEqual([["Went dancing with Pat", "new"], ["Stayed up until three to finish it", "new"]]);
    await me.bring(whole);
    expect(await me.on(DAY)).toEqual(["Breakfast with Pat", "Read Dune", "Stayed up until three to finish it", "Went dancing with Pat"]);
    expect(records(await me.exported()).filter(({ id }) => id === dancing.id || id === read.id)).toHaveLength(2);
  });
});
