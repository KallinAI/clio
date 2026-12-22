import type { ExtractedLink, Extraction } from "@clio/schema";
import { describe, expect, it } from "vitest";
import type { DayMaterial } from "../src/assist/prompt.ts";
import { tidyReply } from "../src/assist/reply.ts";

const PEOPLE = [
  { name: "Grandma Jo", aliases: ["Grandma"] },
  { name: "Sam Okafor", aliases: [] },
  { name: "Sam Reyes", aliases: [] },
  { name: "Priya Nair", aliases: [] },
  { name: "Linda Marsh", aliases: ["Mom"] },
];
const PLACES = [
  { name: "Joe's Diner", aliases: [] },
  { name: "Riverside Park", aliases: [] },
];

function day(journal: string, more: Partial<DayMaterial> = {}): DayMaterial {
  return { date: "2026-03-14", journal, notes: [], saved: [], turnedDown: [], asked: [], people: PEOPLE, places: PLACES, ...more };
}

function link(role: ExtractedLink["role"], name: string, more: Partial<ExtractedLink> = {}): ExtractedLink {
  return { role, name, kind: null, workMedium: null, medium: null, reaction: null, progress: null, season: null, episodes: null, ...more };
}

function reply(title: string, links: ExtractedLink[], body: string | null = null): Extraction {
  return { entries: [{ title, body, tags: [], notes: [], links }], questions: [] };
}

function tidied(material: DayMaterial, given: Extraction) {
  const entry = tidyReply(given, material).entries[0];
  return { title: entry?.title, body: entry?.body, names: entry?.links.map((one) => one.name) };
}

describe("names in a model's reply", () => {
  it("goes back to what was said when it fits two people", () => {
    const result = tidied(day("Caught up with Sam."), reply("Caught up with Sam Okafor", [link("with", "Sam Okafor")], "Talked with Sam Okafor for a while."));
    expect(result).toEqual({ title: "Caught up with Sam", body: "Talked with Sam for a while.", names: ["Sam"] });
  });

  it("keeps the full name when the day says it, in the story, a note or an answer", () => {
    const given = reply("Coffee with Sam Okafor", [link("with", "Sam Okafor")]);
    expect(tidied(day("Coffee with Sam Okafor."), given).names).toEqual(["Sam Okafor"]);
    expect(tidied(day("Coffee with Sam.", { notes: [{ time: "10:00", words: "sam okafor, 10 am" }] }), given).names).toEqual(["Sam Okafor"]);
    expect(tidied(day("Coffee with Sam.", { asked: [{ text: "Which Sam do you mean?", answer: "Sam Okafor" }] }), given).names).toEqual(["Sam Okafor"]);
  });

  it("keeps a short name turned into the only one it fits", () => {
    expect(tidied(day("Dinner at Joe's with Grandma."), reply("Dinner", [link("with", "Grandma Jo"), link("at", "Joe's Diner")])).names).toEqual(["Grandma Jo", "Joe's Diner"]);
    expect(tidied(day("Mom called."), reply("Call", [link("with", "Linda Marsh")])).names).toEqual(["Linda Marsh"]);
  });

  it("asks between two people who share another name", () => {
    const people = [...PEOPLE, { name: "Rose Hill", aliases: ["Grandma"] }];
    expect(tidied(day("Saw Grandma.", { people }), reply("Visit to Rose Hill", [link("with", "Rose Hill")]))).toMatchObject({ title: "Visit to Grandma", names: ["Grandma"] });
  });

  it("drops people and places nothing in the day points to, from the title and the text too", () => {
    const result = tidied(
      day("Went out for dinner, it was great. Had the ramen."),
      reply("Dinner with Grandma Jo at Joe's Diner", [link("with", "Grandma Jo"), link("at", "Joe's Diner"), link("ate", "ramen")], "Went out for dinner with Grandma Jo and Priya Nair. Had the ramen."),
    );
    expect(result.title).toBe("Dinner");
    expect(result.names).toEqual(["ramen"]);
  });

  it("keeps a person whose name was misspelled", () => {
    expect(tidied(day("Lunch with Pria."), reply("Lunch", [link("with", "Priya Nair")])).names).toEqual(["Priya Nair"]);
    expect(tidied(day("Lunch with prya nayr."), reply("Lunch", [link("with", "Priya Nair")])).names).toEqual(["Priya Nair"]);
  });

  it("keeps someone who is in an entry already saved for the day", () => {
    const saved = [{ title: "Lunch with Priya", body: null, links: [{ role: "with", thing: { name: "Priya Nair" } }] }];
    expect(tidied(day("Then we went to the movies.", { saved }), reply("Movies", [link("with", "Priya Nair")])).names).toEqual(["Priya Nair"]);
  });

  it("leaves new names alone and drops the ones that are no name at all", () => {
    const result = tidied(day("Dinner with Marcus."), reply("Dinner", [link("with", "Marcus"), link("at", "unknown"), link("at", "null"), link("with", "me"), link("ate", " ")]));
    expect(result.names).toEqual(["Marcus"]);
  });

  it("treats someone who was only mentioned the same way", () => {
    const material = day("Sam is getting married.");
    expect(tidied(material, reply("News", [link("mentioned", "Sam Reyes", { kind: "person" })])).names).toEqual(["Sam"]);
    expect(tidied(material, reply("News", [link("mentioned", "Priya Nair", { kind: "person" })])).names).toEqual([]);
  });
});

describe("the rest of a reply", () => {
  it("takes something with a season or an episode for a show", () => {
    const media = (links: ExtractedLink[]) => tidyReply(reply("TV", links), day("TV.")).entries[0]?.links.map((one) => one.workMedium);
    expect(media([link("watched", "Severance", { workMedium: "movie", season: 2 }), link("watched", "Lost", { episodes: "3" })])).toEqual(["tv", "tv"]);
    expect(media([link("watched", "Arrival", { workMedium: "movie", episodes: " " }), link("read", "Dune", { workMedium: "book", episodes: "part 1" })])).toEqual(["movie", "book"]);
  });

  it("keeps within what an entry can hold and points questions at the entries that are left", () => {
    const given: Extraction = {
      entries: [
        { title: " ", body: null, tags: [], notes: [], links: [] },
        { title: "Walk", body: "  ", tags: ["#park", "park", "", "milestone"], notes: [1, 1, 2, 9, 0.5], links: [] },
      ],
      questions: [
        { text: "Who with?", entry: 2, choices: ["Sam", " Sam ", ""] },
        { text: "About nothing?", entry: 1, choices: [] },
        { text: " ", entry: null, choices: [] },
      ],
    };
    const result = tidyReply(given, day("A walk in the park.", { notes: [{ time: "9:00", words: "walk" }, { time: "9:30", words: "sunny" }] }));
    expect(result.entries).toEqual([{ title: "Walk", body: null, tags: ["park"], notes: [1, 2], links: [] }]);
    expect(result.questions).toEqual([
      { text: "Who with?", entry: 1, choices: ["Sam"] },
      { text: "About nothing?", entry: null, choices: [] },
    ]);
  });
});
