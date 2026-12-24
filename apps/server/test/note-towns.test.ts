import type { AskedDTO, NewThing, ThingDTO } from "@forget-me-not/schema";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { readBetter } from "../src/assist/fill.ts";
import { goOver } from "../src/assist/night.ts";
import { isWhereTheyAre, townsSaid } from "../src/assist/townsSaid.ts";
import { TRIAL_TOWNS, UNSEEN_TOWNS } from "../src/assist/townTrial.ts";
import { notes } from "../src/db/schema.ts";
import { assistant, at, ctx, day, elsewhen, form, get, lined, names, ownerId, plain, said, send, stated, write } from "./note-bench.ts";

/** The town you were in, out of the words of a note: "Flew to Denver for the offsite" names no place, and yet you were in Denver. */

const towns = async (text: string, ...people: string[]) => (await townsSaid(text, people)).map(({ name }) => name);

describe("a town that a note speaks of", () => {
  it("stands where a town does", async () => {
    expect(await towns("Flew to Denver for the offsite.")).toEqual(["Denver"]);
    expect(await towns("Second day in Lisbon. The hills are no joke.")).toEqual(["Lisbon"]);
    expect(await towns("Red eye home from Denver, slept maybe two hours.")).toEqual(["Denver"]);
    expect(await towns("Walked around downtown Minneapolis, then drove up to St. Paul.")).toEqual(["Minneapolis", "St. Paul"]);
    expect(await towns("Flew to Santa Fe Monday, and in São Paulo it rained.")).toEqual(["Santa Fe", "São Paulo"]);
    // "At Kasama" is a restaurant, though there is a town of that name.
    expect(await towns("Dinner at Kasama, then the Bulls game with Omar.")).toEqual([]);
  });

  it("can be where you set out from", async () => {
    expect(await towns("Road trip day one: Chicago to Madison. Cheese curds, obviously")).toEqual(["Chicago", "Madison"]);
    expect(await towns('Tried that new place, "Ode to Joy," steak')).toEqual([]);
    // Such a note does not say who went. One that says that you flew does.
    expect(await townsSaid("Madison to Minneapolis, rain the whole time", [])).toMatchObject([{ isOnTheWay: true }, { isOnTheWay: true }]);
    expect(await townsSaid("Flew to Denver for the offsite.", [])).toMatchObject([{ isOnTheWay: false }]);
  });

  it("is nobody's name, no month and no time of the year", async () => {
    expect(await towns("Went to Austin's party with Theo.", "Austin")).toEqual([]);
    expect(await towns("Gave the drill to Austin.", "Austin Reyes")).toEqual([]);
    expect(await towns("Back in March. In June we paint, in Spring we plant.")).toEqual([]);
  });

  it("is not where somebody else is, and not where you only want to go", async () => {
    for (const text of [
      "Mom is still in Tucson, the house is so quiet",
      "Dana is in Boston this week",
      "She's in London until Friday, and they're back in Rome.",
      "My brother was in Denver for work",
      "Dana and Theo are staying in Lisbon",
      "Dana and I should go to Lisbon",
      "Thinking about the job in Denver.",
      "Played cards with two brothers from Omaha, and got a stamp from Lisbon.",
    ])
      expect(await towns(text), text).toEqual([]);
    expect(await towns("Sam was with me in Lisbon")).toEqual(["Lisbon"]);
    // In small letters too, once it is known who the note is about.
    expect(await towns("carla is stuck in denver, so i cooked for one", "carla")).toEqual([]);
    expect(await towns("Paulette told me about the wedding, her daughter's in Denver now")).toEqual([]);
    // What was booked is for another day.
    expect(await towns("Got us a room in Lisbon with a shared bathroom.")).toEqual([]);
    expect(await towns("Finally booked the flights to Denver.")).toEqual([]);
    expect(await towns("The wedding was in Asheville")).toEqual(["Asheville"]);
  });

  it("is not what is called like one", async () => {
    // Bach is a town in Germany, and "the Bach" is a piece. The Bronx is called that.
    expect(await towns("She got all the way through the Bach without stopping.")).toEqual([]);
    expect(await towns("Took the train up through the Bronx.")).toEqual(["Bronx"]);
  });

  it("is where they are, when a note says so every time it names it", () => {
    expect(isWhereTheyAre("Denver", "Carla is stuck in Denver. I stayed in.", ["Carla"])).toBe(true);
    expect(isWhereTheyAre("Omaha", "Played cards with a couple from Omaha.", [])).toBe(true);
    expect(isWhereTheyAre("Leith", "got us a room in leith w/ a shared bathroom", [])).toBe(true);
    expect(isWhereTheyAre("Denver", "Carla is stuck in Denver, and I'm in Denver too now.", ["Carla"])).toBe(false);
    expect(isWhereTheyAre("Denver", "Flew to Denver.", [])).toBe(false);
    expect(isWhereTheyAre("Denver", "No word of it.", [])).toBe(false);
  });

  it("is known without capitals when everyone knows it, or when you went there", async () => {
    expect(await towns("a week in nyc, then flew home from st louis")).toEqual(["NYC", "St. Louis"]);
    expect(await towns("drove to madison for the farmers market")).toEqual(["Madison"]);
    expect(await towns("drove to work, lunch in the park, back from the airport by two")).toEqual([]);
  });

  it("is not the beginning of something else, where nobody uses capitals", async () => {
    for (const text of ["went to la fiesta with sam", "tacos in la villita after the show", "went to orange theory", "went to nice cafe on clark", "drove to reading group", "took the bus to cork street", "went to new orleans square"])
      expect(await towns(text), text).toEqual([]);
    expect(await towns("drove to la crosse for the weekend")).toEqual(["La Crosse"]);
    expect(await towns("flew to la for work")).toEqual(["LA"]);
    expect(await towns("back from la, so tired")).toEqual(["LA"]);
    expect(await towns("drove to madison dana slept the whole way", "Dana")).toEqual(["Madison"]);
    expect(await towns("flew to denver friday")).toEqual(["Denver"]);
    expect(await towns("train to milwaukee w/ theo")).toEqual(["Milwaukee"]);
    expect(await towns("train to milwaukee")).toEqual(["Milwaukee"]);
  });

  it("is asked about in every made-up note where you were in one", async () => {
    const missing: string[] = [];
    for (const { text, right } of [...TRIAL_TOWNS, ...UNSEEN_TOWNS]) {
      const its = (await towns(text)).map((name) => name.toLowerCase());
      missing.push(...right.filter((name) => !name.startsWith("?") && !its.includes(name.toLowerCase())).map((name) => `${name}: ${text.slice(0, 60)}`));
    }
    expect(missing).toEqual([]);
  });
});

const placesNow = async () => (await get<ThingDTO[]>("/api/things?kind=place")).filter(({ name }) => name !== "Joe's Diner");
const texts = (asked: AskedDTO[]) => asked.map(({ text }) => text);

describe("in the log", () => {
  it("a town is a place of its own, and nobody asks how it was", async () => {
    await write("2026-03-02", "Flew to Denver for the offsite. Lunch at the airport.");
    const view = await day("2026-03-02");
    expect(said(view.entries[0])).toEqual(["at Denver"]);
    expect(view.asked).toEqual([]);
    expect(await placesNow()).toMatchObject([{ name: "Denver", data: { category: "city" } }]);
    // The next note about it means the same one.
    await write("2026-03-03", "Second day in Denver");
    expect(await placesNow()).toHaveLength(1);
  });

  it("is one place, whichever of its names a note has", async () => {
    await write("2026-04-01", "A week in NYC for work");
    await write("2026-04-08", "Took the train to New York for the show");
    await write("2026-04-15", "Back in New York City, it never stops raining");
    for (const date of ["2026-04-01", "2026-04-08", "2026-04-15"]) expect(said((await day(date)).entries[0]), date).toEqual(["at NYC"]);
    expect((await placesNow()).filter(({ name }) => /new york|nyc/i.test(name))).toHaveLength(1);
    // That may be the state.
    await write("2026-04-20", "Drove down to DC");
    await write("2026-04-27", "Flew to Washington for the hike");
    expect(said((await day("2026-04-20")).entries[0])).toEqual(["at DC"]);
    expect(said((await day("2026-04-27")).entries[0])).toEqual(["at Washington"]);
  });

  it("is not the restaurant that is called after it, nor asked about because of that", async () => {
    const biscuits: NewThing = { id: randomUUID(), kind: "place", name: "Boulder Biscuit Company", data: { category: "restaurant" } };
    await send("PUT", `/api/entries/${randomUUID()}`, { date: "2020-01-01", title: "Biscuits", newThings: [biscuits], links: [{ thingId: biscuits.id, role: "at" }] }, 201);
    await write("2026-03-04", "Drove up to Boulder in the snow");
    const view = await day("2026-03-04");
    expect(said(view.entries[0])).toEqual(["at Boulder"]);
    expect(view.asked).toEqual([]);
    // Nor is it misspelled when there is a place with nearly that name.
    const inn: NewThing = { id: randomUUID(), kind: "place", name: "Dalton", data: { category: "restaurant" } };
    await send("PUT", `/api/entries/${randomUUID()}`, { date: "2020-01-02", title: "Roast chicken", newThings: [inn], links: [{ thingId: inn.id, role: "at" }] }, 201);
    await write("2026-03-12", "Drove down to Dayton for the air show");
    expect(said((await day("2026-03-12")).entries[0])).toEqual(["at Dayton"]);
    expect((await day("2026-03-12")).asked).toEqual([]);
  });

  it("goes after the restaurant that is in it, which the food is from", async () => {
    lined.notes.set("Drove up to Duluth", [form("Dinner at Joe's with Dana", { people: ["Dana"], how: "in_person", place: at("Joe's"), ate: plain("walleye") })]);
    await write("2026-03-05", "Drove up to Duluth with Dana and had walleye at Joe's");
    expect(said((await day("2026-03-05")).entries[0])).toEqual(["with Dana Whitfield in_person", "at Joe's Diner", "ate Walleye", "at Duluth"]);
    lined.notes.set("Custard tarts", [form("Custard tarts", { ate: plain("custard tart") })]);
    await write("2026-03-06", "Custard tarts in Lisbon, three of them");
    expect(said((await day("2026-03-06")).entries[0])).toEqual(["ate Custard tart", "at Lisbon"]);
    const dishes = await get<ThingDTO[]>("/api/things?kind=dish");
    expect(dishes.find(({ name }) => name === "Walleye")?.place).toMatchObject({ name: "Joe's Diner" });
    expect(dishes.find(({ name }) => name === "Custard tart")?.place).toBeNull();
  });

  it("can be what is asked about, in the right words", async () => {
    await write("2026-03-07", "We walked around Minneapolis all day");
    expect(texts((await day("2026-03-07")).asked)).toEqual(["Who were you with in Minneapolis?"]);
  });

  it("is left out when it belongs to another day", async () => {
    elsewhen.add("Tokyo");
    await write("2026-03-08", "Booked flights to Tokyo for October!");
    expect(said((await day("2026-03-08")).entries[0])).toEqual([]);
    expect(await names()).not.toContain("Tokyo");
  });

  it("needs a yes, also in a note about nothing but its day", async () => {
    lined.when.set("Tampa", null).set("Phoenix", "never");
    await write("2026-03-10", "Sunburned in Tampa");
    await write("2026-03-10", "The call with the office in Phoenix took all afternoon");
    expect((await day("2026-03-10")).entries.map(said)).toEqual([[], []]);
    expect(stated).toEqual(["1. The writer was in Tampa.", "1. The writer was in Phoenix."]);
    // Unless it is a way you went: "never" only means that the note does not say who did.
    lined.when.set("Madison", "never").set("Minneapolis", "never");
    await write("2026-03-11", "Madison to Minneapolis, rain the whole time");
    expect(said((await day("2026-03-11")).entries[0])).toEqual(["at Madison", "at Minneapolis"]);
  });

  it("goes to the part of a note that speaks of it", async () => {
    lined.notes.set("Finished the report", [form("Finished the report"), form("Dinner with Dana", { people: ["Dana"], how: "in_person" })]);
    await write("2026-03-13", "Finished the report at noon, what a relief. Dinner with Dana in Milwaukee, right by the river.");
    expect((await day("2026-03-13")).entries.map(said)).toEqual([[], ["with Dana Whitfield in_person", "at Milwaukee"]]);
  });

  it("does not say where a dinner was, when the notes of a day are joined", async () => {
    const date = "2026-03-09";
    lined.notes.set("Went out for dinner", [form("Dinner with Dana", { people: ["Dana"], how: "in_person" })]);
    lined.notes.set("The brisket", [form("Brisket", { ate: plain("brisket") })]);
    lined.together.set("The brisket", "Went out for dinner");
    await write(date, "Went out for dinner with Dana in Austin");
    await write(date, "The brisket was unreal, best of my life");
    const before = await day(date);
    expect(before.entries).toHaveLength(2);
    expect(texts(before.asked)).toContain("Where was the dinner?");
    await goOver(ctx.db, assistant, ownerId, date);
    const after = await day(date);
    expect(after.entries.map(said)).toEqual([["with Dana Whitfield in_person", "at Austin", "ate Brisket loved"]]);
    expect(texts(after.asked)).toContain("Where was the dinner?");
    expect((await get<ThingDTO[]>("/api/things?kind=dish")).find(({ name }) => name === "Brisket")?.place).toBeNull();
  });

  it("is looked for again in notes from before", async () => {
    const today = new Date().toISOString().slice(0, 10);
    const flight = await write(today, "Took the train to Cincinnati");
    expect(await readBetter(ctx.db)).toBe(0);
    await ctx.db.update(notes).set({ readVersion: 6, updatedAt: sql`${notes.updatedAt}` }).where(eq(notes.day, today));
    expect(await readBetter(ctx.db)).toBe(1);
    const waiting = await ctx.db.select({ id: notes.id }).from(notes).where(eq(notes.readState, "waiting"));
    expect(waiting.map(({ id }) => id)).toEqual([flight.id]);
  });
});
