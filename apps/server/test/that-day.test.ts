import type { ExtractedNote } from "@forget-me-not/schema";
import { describe, expect, it } from "vitest";
import { type LogNames, readParts } from "../src/assist/oldNote.ts";
import { type Assistant, AssistantProblem, type AssistantRequest } from "../src/assist/provider.ts";
import { isElsewhen, isNoneOfIt, mayBeElsewhen } from "../src/assist/thatDay.ts";

/** A note speaks of other days too. Whoever only comes up in a plan or a memory was not there that day. */

type Form = ExtractedNote["entries"][number];
const form = (title: string, some: Partial<Form> = {}): Form => ({ title, people: [], how: null, place: null, ate: [], drank: [], works: [], ...some });
const LOG: LogNames = { people: [{ name: "Dana Whitfield", aliases: [] }, { name: "Priya Nair", aliases: [] }], places: [], tags: [] };

type Answer = { words: string; when: string }[] | AssistantProblem;
/** Reads a note with a stand-in model, with what it finds and what it says about when that was. */
async function read(text: string, entries: Form[], answer: Answer = []) {
  const asked: AssistantRequest[] = [];
  const assistant: Assistant = {
    provider: "test",
    model: "stand-in",
    extract: async (request) => {
      asked.push(request);
      if (request.shape === "note") return { value: { entries }, model: null, usage: null };
      // Nobody it names but those the reading found, and of them it cannot say either.
      if (request.shape === "names") return { value: { names: [] }, model: null, usage: null };
      if (request.shape === "company") return { value: { people: [] }, model: null, usage: null };
      if (answer instanceof AssistantProblem) throw answer;
      return { value: { statements: answer.map((one, at) => ({ number: at + 1, ...one })) }, model: null, usage: null };
    },
  };
  const { parts } = await readParts(assistant, { date: "2026-12-10", text }, LOG);
  return { asked, parts, links: parts.flatMap(({ links }) => links.map(({ role, name }) => `${role} ${name}`)) };
}

describe("what in a note was not that day", () => {
  it("asks once more about a note that may speak of another day, and about no other", async () => {
    const plain = await read("Dinner with Dana. Good soup.", [form("Dinner with Dana", { people: ["Dana"], how: "in_person", ate: [{ name: "Soup", reaction: "liked" }] })]);
    expect(plain.asked.map(({ shape }) => shape)).toEqual(["note", "names"]);
    expect(plain.links).toEqual(["with Dana Whitfield", "ate Soup"]);

    const text = "Dinner with Dana. We should do that every week.";
    const other = await read(text, [form("Dinner with Dana", { people: ["Dana"], how: "in_person" })], [{ words: "Dinner with Dana", when: "today" }]);
    expect(other.asked.map(({ shape }) => shape)).toEqual(["note", "names", "when"]);
    expect(other.asked[2]?.text).toBe(`<note>\n${text}\n</note>\n<statements>\n1. The writer was with Dana.\n2. The writer did this: Dinner with Dana.\n</statements>`);
    expect(other.links).toEqual(["with Dana Whitfield"]);
  });

  it("does not ask when there was nothing to find", async () => {
    expect((await read("Long day, I should sleep more.", [form("Long day")])).asked.map(({ shape }) => shape)).toEqual(["note", "names"]);
  });

  it("leaves out who only comes up in a plan or a memory, and keeps every word", async () => {
    const text = "Coffee with Priya. Dana locked the keys in the car back in 2016, we still laugh about it. We fly to Lisbon in April.";
    const { parts, links } = await read(
      text,
      [form("Coffee with Priya and Dana", { people: ["Priya", "Dana"], how: "in_person", place: { name: "Lisbon", reaction: null }, drank: [{ name: "Coffee", reaction: null }] })],
      [
        { words: "Coffee with Priya", when: "today" },
        { words: "Dana locked the keys in the car back in 2016", when: "before" },
        { words: "We fly to Lisbon in April", when: "later" },
        { words: "Coffee with Priya", when: "today" },
      ],
    );
    expect(links).toEqual(["with Priya Nair", "drank Coffee"]);
    expect(parts.map(({ words }) => words)).toEqual([text]);
  });

  it("makes no entry of a memory, and leaves its words with the rest of the note", async () => {
    const text = "Coffee with Priya. Years ago we ate hot dogs with Dana at the lake.";
    const { parts, links } = await read(
      text,
      [form("Coffee with Priya", { people: ["Priya"], how: "in_person", drank: [{ name: "Coffee", reaction: null }] }), form("Hot dogs with Dana", { people: ["Dana"], how: "in_person", ate: [{ name: "Hot dogs", reaction: null }] })],
      [
        { words: "Coffee with Priya", when: "today" },
        { words: "Coffee with Priya", when: "today" },
        { words: "Years ago we ate hot dogs with Dana", when: "before" },
        { words: "Years ago we ate hot dogs", when: "before" },
      ],
    );
    expect(links).toEqual(["with Priya Nair", "drank Coffee"]);
    expect(parts.map(({ words }) => words)).toEqual([text]);
  });

  it("looks at the sentence with the name when the words that were copied leave it out", async () => {
    const text = "Ordered the cookbook Dana wouldn't stop talking about at Thanksgiving. It won't be here until next week.";
    const found = [form("Ordered a cookbook", { people: ["Dana"], how: "in_person" })];
    expect((await read(text, found, [{ words: "Thanksgiving", when: "today" }])).links).toEqual([]);
    const there = "Had everyone over last night's leftovers. Dana ordered the wine.";
    expect((await read(there, found, [{ words: "Had everyone over", when: "today" }])).links).toEqual(["with Dana Whitfield"]);
    // When several have it, the one the words are from.
    const often = "Ordered the cookbook that Dana wouldn't stop talking about. It's my second try at a present for Dana, after the kettle.";
    expect((await read(often, found, [{ words: "Ordered the cookbook", when: "today" }])).links).toEqual([]);
    expect((await read("Ordered the cookbook that Dana wouldn't stop talking about. Then she was at the door, so lunch with Dana.", found, [{ words: "lunch", when: "today" }])).links).toEqual(["with Dana Whitfield"]);
  });

  it("still makes an entry of a note that is about another day altogether", async () => {
    const text = "Bought the tickets for the game with Dana next month.";
    const { parts, links } = await read(text, [form("Game tickets", { people: ["Dana"], how: "in_person" })], [{ words: "the game with Dana next month", when: "later" }]);
    expect(links).toEqual([]);
    expect(parts).toMatchObject([{ title: "Game tickets", words: text }]);
  });

  it("leaves everything as it was when the answer cannot be used", async () => {
    const text = "Dinner with Dana. We should do that every week.";
    const entries = [form("Dinner with Dana", { people: ["Dana"], how: "in_person" })];
    expect((await read(text, entries, [])).links).toEqual(["with Dana Whitfield"]);
    expect((await read(text, entries, new AssistantProblem("Unreadable.", { invalid: true }))).links).toEqual(["with Dana Whitfield"]);
    // Out of reach is something else: the note waits and is read again.
    await expect(read(text, entries, new AssistantProblem("Away.", { away: true }))).rejects.toThrow("Away.");
  });

  it("asks about somebody when the note does not say how you were with them", async () => {
    const found = [form("Vera's marathon", { people: ["Vera"] })];
    const { asked, links } = await read("My cousin Vera ran the marathon.", found, [{ words: "My cousin Vera ran the marathon", when: "never" }]);
    expect(asked.map(({ shape }) => shape)).toEqual(["note", "names", "when"]);
    expect(links).toEqual([]);
  });

  it("is of whoever had a party or a wedding that day, where the words say that it was then", async () => {
    const at = async (words: string, when = "never", name = "Omar") => (await read(`${words}. We should do that more often.`, [form("A day", { people: [name], how: "in_person" })], [{ words, when }])).links;
    expect(await at("Omar's party today")).toEqual(["with Omar"]);
    expect(await at("omars 40th birthday tonight")).toEqual(["with Omar"]);
    expect(await at("Omar's birthday dinner and party tonight")).toEqual(["with Omar"]);
    expect(await at("Omar's party")).toEqual([]);
    expect(await at("Omar's party tomorrow, bought a card today")).toEqual([]);
    expect(await at("Omar Reyes's party today", "never", "Omar Reyes")).toEqual(["with Omar Reyes"]);
    expect(await at("Omar's car broke down today")).toEqual([]);
    expect(await at("Omar skips my party today")).toEqual([]);
    expect(await at("Missed Omar's party today")).toEqual([]);
    expect(await at("Omar's party today", "before")).toEqual(["with Omar"]);
  });

  it("keeps whoever you gave an answer to, whatever day it was about", async () => {
    const found = [form("Kendra's Saturday trade", { people: ["Kendra"] })];
    const later = [{ words: "Kendra wants to trade Saturdays", when: "later" }, { words: "Kendra wants to trade Saturdays, so I said fine", when: "today" }];
    expect((await read("Kendra wants to trade Saturdays, so I said fine.", found, later)).links).toEqual(["with Kendra"]);
    expect((await read("Kendra wants to trade Saturdays.", found, later)).links).toEqual([]);
  });

  it("is of today when the words say tonight, whatever the model makes of a ticket", async () => {
    const found = [form("Dune at the Savoy", { people: ["Nish"], how: "in_person" })];
    expect((await read("Nish had a spare ticket for Dune tonight.", found, [{ words: "Nish had a spare ticket for Dune tonight", when: "later" }])).links).toEqual(["with Nish"]);
    expect((await read("Nish had a spare ticket for Dune next Friday, he told me tonight.", found, [{ words: "Nish had a spare ticket for Dune next Friday, he told me tonight", when: "later" }])).links).toEqual([]);
  });

  it("knows an entry that is none of that day from one that was seen to on it", () => {
    expect(isNoneOfIt({ when: "today", words: "Painted the door" })).toBe(false);
    expect(isNoneOfIt({ when: "never", words: "Vera ran the marathon" })).toBe(true);
    expect(isNoneOfIt({ when: "later", words: "We fly to Lisbon in April" })).toBe(true);
    expect(isNoneOfIt({ when: "later", words: "Finally booked the flights to Lisbon" })).toBe(false);
    expect(isNoneOfIt({ when: "today", words: "We are finally doing the festival in August" }, "Festival in August")).toBe(true);
    expect(isNoneOfIt({ when: "today", words: "We are finally doing the festival in August" }, "Booked the festival")).toBe(false);
  });

  it("goes by the words of the note where those settle it", () => {
    const person = { role: "with", medium: "in_person", name: "Nick" } as const;
    const written = { role: "with", medium: "message", name: "Tessa" } as const;
    const dish = { role: "ate", medium: null, name: "Hot dog" } as const;
    expect(isElsewhen(person, { when: "today", words: "Dinner with Dana" })).toBe(false);
    expect(isElsewhen(person, { when: "before", words: "a photo of me and Dana" })).toBe(true);
    // The message came that day, however old the picture in it is.
    expect(isElsewhen(written, { when: "before", words: "Tessa texted me a picture of us in Rome, from 2014" })).toBe(false);
    expect(isElsewhen(written, { when: "before", words: "Grandpa used to write every Sunday" })).toBe(true);
    expect(isElsewhen(written, { when: "later", words: "I should text Hannah this weekend" })).toBe(true);
    expect(isElsewhen({ ...written, medium: "call" }, { when: "later", words: "Had to call Liam later too" })).toBe(false);
    // She said so on the phone, and only the visit is still to come.
    expect(isElsewhen({ ...written, medium: "call" }, { when: "today", words: "Tessa is flying in on Friday" })).toBe(false);
    // Still to come, whatever it was called.
    expect(isElsewhen(dish, { when: "today", words: "I promised him a hot dog" })).toBe(true);
    expect(isElsewhen(person, { when: "today", words: "Nick is flying in just for it" })).toBe(true);
    expect(isElsewhen(person, { when: "today", words: "Ran into Nick, who is flying in for it" })).toBe(false);
    expect(isElsewhen(person, { when: "today", words: "Bought the tickets for the show in February with Nick" })).toBe(true);
    expect(isElsewhen(person, { when: "today", words: "Dinner with Nick, and we booked a table for next week" })).toBe(false);
    // Why you got something is not who was there.
    expect(isElsewhen(person, { when: "today", words: "Today I got the passes for the festival that Nick has been begging me to go to" })).toBe(true);
    expect(isElsewhen(person, { when: "today", words: "Ordered the cookbook Nick wouldn't stop talking about" })).toBe(true);
    expect(isElsewhen(person, { when: "today", words: "Ordered pizza because Nick wanted some" })).toBe(false);
    expect(isElsewhen(person, { when: "today", words: "Got the tickets with Nick, who wanted the front row" })).toBe(false);
    expect(isElsewhen(person, { when: "today", words: "Nick got the tickets and wanted to leave at six" })).toBe(false);
    expect(isElsewhen(person, { when: "today", words: "It will be good to see Nick again, with how busy we've all been" })).toBe(true);
    expect(isElsewhen(person, { when: "today", words: "I haven't seen Nick since they moved" })).toBe(true);
    expect(isElsewhen(person, { when: "today", words: "Hadn't seen Nick in ten years, and then he was standing in front of me" })).toBe(false);
    // The model copies half a sentence, and the other half is why the name comes up.
    const half = (words: string, text: string) => isElsewhen(person, { when: "today", words }, text);
    expect(half("the festival that Nick has been begging me to go to", "Long day. Today I got the passes for the festival that Nick has been begging me to go to. Ouch.")).toBe(true);
    expect(half("to see Nick again", "It will be good to see Nick again.")).toBe(true);
    expect(half("Nick talked about his trip for an hour", "Got the tickets for Saturday, then Nick talked about his trip for an hour.")).toBe(false);
    // All that was copied is "with Nick", and the rest of the sentence says what for.
    expect(half("with Nick", "Bought the tickets for the show in February with Nick")).toBe(true);
    expect(half("with Nick", "Booked a table for Saturday, then had coffee with Nick.")).toBe(false);
    expect(half("with Nick", "Got the tickets for the show in February with Nick. Then I had lunch with Nick, who paid.")).toBe(false);
    expect(half("with Nick", "Saw the show with him.")).toBe(false);
    expect(half("seeing Nick was great", "I'd been looking forward to this, and seeing Nick was great.")).toBe(false);
    expect(half("lunch with Nick", "Booked a table for the birthday on Friday, then lunch with Nick.")).toBe(false);
    // Nobody else's carbonara gets into a note.
    expect(isElsewhen(dish, { when: "never", words: "the carbonara was cold" })).toBe(false);
    expect(isElsewhen(person, { when: "never", words: "Marcus says he hates standing" })).toBe(true);
    expect(isElsewhen(person, { when: "never", words: "Mark's visit" })).toBe(false);
  });

  it("knows a note that is about its own day alone", () => {
    for (const text of ["Lunch at Joe's with Dana, short rib.", "Ran five miles.", "Finished Dune. Slow start, great end."]) expect([text, mayBeElsewhen(text)]).toEqual([text, false]);
    for (const text of ["Got tickets for Big Thief.", "We used to go there with Dana.", "Dana is coming over tomorrow.", "Like in 2016.", "Ordered the cookbook Dana raved about."]) expect([text, mayBeElsewhen(text)]).toEqual([text, true]);
  });
});
