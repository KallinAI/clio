import type { EntryDTO, LogDTO } from "@forget-me-not/schema";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { goOver } from "../src/assist/night.ts";
import { tagsInUse } from "../src/assist/known.ts";
import { abouts, assistant, at, ctx, day, form, get, lined, other, ownerId, plain, read, said, send, work, write } from "./note-bench.ts";

/** The tags of a note: put on by themselves, kept with the right entry, and gone for good once you take one off. */

const off = (entry: EntryDTO | undefined, tag: string, status = 200, as?: string) => send("POST", `/api/entries/${entry?.id}/tags/off`, { tag }, status, as);

describe("tags from what a note says", () => {
  it("are on the entry with no # and nothing to say yes to, and find it in the log", async () => {
    lined.notes.set("Got Dana a teapot", [form("A teapot for Dana")]);
    lined.tags.set("Got Dana a teapot", ["gift"]);
    await write("2025-01-06", "Got Dana a teapot, she loves the color");
    const [entry] = (await day("2025-01-06")).entries;
    expect(entry).toMatchObject({ tags: ["gift"], filledIn: true });
    const found = await get<LogDTO>("/api/log?tag=gift");
    expect(found.entries.map(({ id }) => id)).toEqual([entry?.id]);
  });

  it("stay with the sentence that says so", async () => {
    lined.notes.set("Dentist at nine", [form("Dentist"), form("Lunch with Dana at Joe's", { people: ["Dana"], how: "in_person", place: at("Joe's Diner"), ate: plain("Soup") })]);
    lined.tags.set("Dentist at nine, no cavities", ["health"]);
    await write("2025-01-07", "Dentist at nine, no cavities. Lunch with Dana at Joe's, the soup.");
    const { entries } = await day("2025-01-07");
    const lunch = entries.find((entry) => said(entry).length > 0);
    // Without anything to link, the dentist is told with the lunch or by itself. Either way the tag is where those words are.
    expect(entries.filter(({ tags }) => tags.includes("health")).map(({ title, body }) => `${title} ${body}`.includes("Dentist"))).toEqual([true]);
    expect(lunch?.links.length).toBeGreaterThan(0);
  });

  it("go together with the ones you write yourself", async () => {
    lined.notes.set("Planted garlic", [form("Planted garlic")]);
    lined.tags.set("Planted garlic", ["home", "garden"]);
    await write("2025-01-08", "Planted garlic #garden");
    expect((await day("2025-01-08")).entries[0]?.tags).toEqual(["garden", "home"]);
    // From now on it is one of the tags there are, with what it was for.
    expect((await tagsInUse(ctx.db, ownerId)).find(({ name }) => name === "garden")?.before).toEqual(["Planted garlic #garden"]);
  });

  it("go by what a film is about where the note names one, for a tag that is for such", async () => {
    await send("PUT", "/api/tags/war", { about: "books and films about a war" });
    // What was logged before is looked through first.
    await ctx.settled();
    abouts.length = 0;
    const asksByTitle = () => abouts.map(({ instructions }) => instructions.includes("go by what that one is about"));
    lined.notes.set("Watched Dunkirk", [form("Watched Dunkirk", { works: [work("Dunkirk", "movie")] })]);
    lined.tags.set("Watched Dunkirk", ["war"]);
    await write("2025-01-13", "Watched Dunkirk on the couch");
    expect((await day("2025-01-13")).entries[0]).toMatchObject({ tags: ["war"], links: [{ role: "watched", thing: { name: "Dunkirk" } }] });
    expect(asksByTitle()).toEqual([true]);
    abouts.length = 0;
    await write("2025-01-14", "Quiet evening on the couch");
    expect(asksByTitle()).toEqual([false]);
  });

  it("are not crowded out by those of many trips", async () => {
    const save = (date: string, title: string, tag: string) => send("PUT", `/api/entries/${randomUUID()}`, { date, title, tags: [tag] }, 201);
    for (let trip = 1; trip <= 42; trip += 1) for (const date of ["2019-01-01", "2019-01-02"]) await save(date, "Away", `Trip ${trip} 2019`);
    await save("2019-01-03", "Fixed the oboe", "oboe");
    const names = async () => (await tagsInUse(ctx.db, ownerId)).map(({ name }) => name);
    expect(await names()).toContain("oboe");
    expect((await names()).filter((name) => name.startsWith("Trip"))).toEqual([]);
    // One that says more is there for that, and one you said the purpose of is like any other.
    await send("PUT", "/api/tags/Trip%201%202019", { details: [{ id: randomUUID(), name: "Who drove", kind: "person" }] });
    await send("PUT", "/api/tags/Trip%202%202019", { about: "the summer up north" });
    expect((await names()).filter((name) => name.startsWith("Trip"))).toEqual(["Trip 1 2019", "Trip 2 2019"]);

    // Of the others only those you use most are there, and any that is asked about.
    const others = Array.from({ length: 42 }, (_, at) => `often ${at}`);
    for (const date of ["2019-01-04", "2019-01-05"]) for (const from of [0, 21]) await send("PUT", `/api/entries/${randomUUID()}`, { date, title: "Often", tags: others.slice(from, from + 21) }, 201);
    expect(await names()).not.toContain("oboe");
    expect((await tagsInUse(ctx.db, ownerId, ["oboe"])).map(({ name }) => name)).toContain("oboe");
  });
});

describe("taking a tag off", () => {
  it("leaves the rest as it is, and holds when the note is read again", async () => {
    lined.notes.set("Shoveled snow", [form("Shoveled snow with Dana", { people: ["Dana"], how: "in_person" })]);
    lined.tags.set("Shoveled snow", ["home", "exercise"]);
    const note = await write("2025-01-09", "Shoveled snow with Dana");
    const [before] = (await day("2025-01-09")).entries;
    expect(before?.tags).toEqual(["exercise", "home"]);

    await off(before, "exercise", 404, other);
    await off(before, " ", 400);
    await off(before, "exercise");
    const [after] = (await day("2025-01-09")).entries;
    // Still the assistant's, with everything else in it.
    expect(after).toMatchObject({ tags: ["home"], filledIn: true });
    expect(said(after)).toEqual(["with Dana Whitfield in_person"]);

    const times = read.length;
    await send("POST", `/api/notes/${note.id}/read`);
    await ctx.settled();
    expect(read.length).toBe(times + 1);
    expect((await day("2025-01-09")).entries[0]?.tags).toEqual(["home"]);
  });

  it("holds when the tag gets another name", async () => {
    const date = "2025-01-12";
    lined.tags.set("Swept the hall", ["home", "chores"]);
    await send("PUT", "/api/tags/chores", { about: "what has to be done around the house" });
    const note = await write(date, "Swept the hall");
    const [entry] = (await day(date)).entries;
    expect(entry?.tags).toEqual(["chores", "home"]);
    await off(entry, "chores");
    await send("PUT", "/api/tags/chores", { name: "housework" });
    lined.tags.set("Swept the hall", ["home", "housework"]);
    await send("POST", `/api/notes/${note.id}/read`);
    await ctx.settled();
    expect((await day(date)).entries[0]?.tags).toEqual(["home"]);
  });

  it("holds when the entry becomes part of another at night", async () => {
    const date = "2025-01-10";
    lined.notes.set("Bowling with Dana", [form("Bowling with Dana", { people: ["Dana"], how: "in_person" })]);
    lined.notes.set("Bowling was so much fun", [form("Bowling was so much fun")]);
    lined.tags.set("Bowling", ["sports", "party"]);
    lined.together.set("Bowling was", "Bowling with");
    await write(date, "Bowling with Dana");
    await write(date, "Bowling was so much fun");
    const [first] = (await day(date)).entries;
    await off(first, "party");
    await goOver(ctx.db, assistant, ownerId, date);
    const { entries } = await day(date);
    expect(entries).toHaveLength(1);
    // The other one had it too, and it is about the same thing.
    expect(entries[0]?.tags).toEqual(["sports"]);
  });

  it("is undone with everything else by just your words", async () => {
    lined.tags.set("Paid the taxes", ["money"]);
    const note = await write("2025-01-11", "Paid the taxes");
    expect((await day("2025-01-11")).entries[0]?.tags).toEqual(["money"]);
    await send("POST", `/api/notes/${note.id}/own-words`);
    expect((await day("2025-01-11")).entries[0]).toMatchObject({ title: "Paid the taxes", tags: [] });
  });
});
