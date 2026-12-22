import type { ExtractedLink, Extraction } from "@clio/schema";
import { describe, expect, it } from "vitest";
import type { DayMaterial, PhotoGroup } from "../src/assist/prompt.ts";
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
  return { date: "2026-03-14", journal, notes: [], photos: [], saved: [], turnedDown: [], asked: [], people: PEOPLE, places: PLACES, tags: ["birthday", "trip"], ...more };
}

function link(role: ExtractedLink["role"], name: string, more: Partial<ExtractedLink> = {}): ExtractedLink {
  return { role, name, kind: null, workMedium: null, medium: null, reaction: null, progress: null, season: null, episodes: null, ...more };
}

function reply(title: string, links: ExtractedLink[], body: string | null = null): Extraction {
  return { outline: [], entries: [{ title, body, tags: [], notes: [], photos: [], links }], questions: [] };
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

describe("what the photos add", () => {
  const group = (more: Partial<PhotoGroup> = {}): PhotoGroup => ({ time: "19:05", what: "6 photos", located: true, places: [], area: "Austin, Texas", people: [], ...more });
  /** One entry as a model might write it, with the groups of photos it says show it. */
  const entry = (title: string, links: ExtractedLink[], photos: number[] = []) => ({ title, body: null, tags: [], notes: [], photos, links });
  const checked = (material: DayMaterial, entries: Extraction["entries"], questions: Extraction["questions"] = []) => tidyReply({ outline: [], entries, questions }, material);
  const names = (material: DayMaterial, entries: Extraction["entries"]) =>
    checked(material, entries).entries.map((one) => ({
      photos: one.photos,
      links: one.links.map((l) => `${l.role} ${l.name}${l.medium ? `, ${l.medium}` : ""}${l.fromPhotos ? " (photos)" : ""}`),
    }));

  it("fills in who was there and where it was, and says where that came from", () => {
    const material = day("Went out for dinner. Had the ramen.", { photos: [group({ places: ["Joe's Diner"], people: ["Priya Nair"] })] });
    expect(names(material, [entry("Dinner", [link("ate", "ramen")], [1])])).toEqual([
      { photos: [1], links: ["at Joe's Diner (photos)", "ate ramen", "with Priya Nair, in_person (photos)"] },
    ]);
  });

  it("does the same when the model copied the names over from the photos", () => {
    const material = day("Went out for dinner. Had the ramen.", { photos: [group({ places: ["Joe's Diner"], people: ["Priya Nair"] })] });
    const result = checked(material, [entry("Dinner at Joe's Diner with Priya Nair", [link("at", "Joe's Diner"), link("with", "Priya Nair"), link("ate", "ramen")], [1])]);
    expect(result.entries[0]).toMatchObject({ title: "Dinner", photos: [1] });
    expect(result.entries[0]?.links.filter((one) => one.fromPhotos).map((one) => one.name)).toEqual(["Joe's Diner", "Priya Nair"]);
  });

  it("keeps what you said as yours, and knows that someone in a photo was there in person", () => {
    const material = day("Dinner at Joe's with Priya.", { photos: [group({ places: ["Joe's Diner"], people: ["Priya Nair"] })] });
    expect(names(material, [entry("Dinner", [link("at", "Joe's Diner"), link("with", "Priya")], [1])])).toEqual([
      { photos: [1], links: ["at Joe's Diner", "with Priya, in_person"] },
    ]);
  });

  it("settles which of two people you meant, unless the photos show both", () => {
    const told = day("Coffee with Sam.", { photos: [group({ people: ["Sam Reyes"] })] });
    expect(names(told, [entry("Coffee", [link("with", "Sam Okafor")], [1])])[0]?.links).toEqual(["with Sam Reyes, in_person (photos)"]);
    const both = day("Coffee with Sam.", { photos: [group({ people: ["Sam Reyes", "Sam Okafor"] })] });
    expect(names(both, [entry("Coffee", [link("with", "Sam")], [1])])[0]?.links).toEqual(["with Sam Reyes, in_person (photos)", "with Sam Okafor, in_person (photos)"]);
  });

  it("gives a group to one entry only: the one at that place, or else the first that asks for it", () => {
    const material = day("Walked in Riverside Park, then dinner at Joe's.", { photos: [group({ places: ["Joe's Diner"] }), group()] });
    const both = [entry("Walk", [link("at", "Riverside Park")], [1, 2]), entry("Dinner", [link("at", "Joe's Diner")], [1, 2])];
    expect(names(material, both).map((one) => one.photos)).toEqual([[2], [1]]);
  });

  it("finds the entry for photos the model forgot, when only one entry was at that place", () => {
    const joes = group({ places: ["Joe's Diner"] });
    const dinner = entry("Dinner", [link("at", "Joe's Diner")]);
    expect(names(day("Dinner at Joe's.", { photos: [joes] }), [dinner])[0]?.photos).toEqual([1]);
    // There twice, or two entries there: it could be either.
    expect(names(day("Dinner at Joe's.", { photos: [joes, joes] }), [dinner])[0]?.photos).toEqual([]);
    expect(names(day("Lunch and dinner at Joe's.", { photos: [joes] }), [entry("Lunch", [link("at", "Joe's Diner")]), dinner]).map((one) => one.photos)).toEqual([[], []]);
  });

  it("puts no photos on a call, or on an entry the log knows was somewhere else", () => {
    const places = [{ name: "Joe's Diner", aliases: [], located: true }];
    expect(names(day("Called Priya.", { photos: [group({ people: ["Dana Whitfield"] })] }), [entry("Call", [link("with", "Priya Nair", { medium: "call" })], [1])])).toEqual([
      { photos: [], links: ["with Priya Nair, call"] },
    ]);
    const dinner = [entry("Dinner", [link("at", "Joe's Diner")], [1])];
    expect(names(day("Dinner at Joe's.", { places, photos: [group()] }), dinner)[0]?.photos).toEqual([]);
    // Without a location on either side there is nothing to hold against it.
    expect(names(day("Dinner at Joe's.", { places, photos: [group({ located: false })] }), dinner)[0]?.photos).toEqual([1]);
    expect(names(day("Dinner at Joe's.", { photos: [group()] }), dinner)[0]?.photos).toEqual([1]);
  });

  it("does not pick between two places side by side, and leaves a new place as you named it", () => {
    const near = [group({ places: ["Joe's Diner", "Riverside Park"] })];
    expect(names(day("Had lunch.", { photos: near }), [entry("Lunch", [], [1])])).toEqual([{ photos: [1], links: [] }]);
    expect(names(day("Coffee at Little Owl.", { photos: near }), [entry("Coffee", [link("at", "Little Owl")], [1])])).toEqual([{ photos: [1], links: ["at Little Owl"] }]);
  });

  it("makes no entry out of photos of something you did not tell about", () => {
    const material = day("Called Priya. Finished a book.", { photos: [group({ time: "15:20", people: ["Dana Whitfield"] })] });
    const call = entry("Call with Priya", [link("with", "Priya Nair", { medium: "call" })]);
    expect(names(material, [call, entry("Time in Austin with Dana", [link("at", "Austin"), link("with", "Dana")], [1])])).toEqual([{ photos: [], links: ["with Priya Nair, call"] }]);
    // The same for a town alone. One you did name stays.
    const lunch = day("Lunch.", { photos: [group()] });
    expect(names(lunch, [entry("Lunch", [link("at", "Austin, Texas")], [1])])).toEqual([{ photos: [1], links: [] }]);
    expect(names({ ...lunch, journal: "Lunch in Austin." }, [entry("Lunch", [link("at", "Austin")], [1])])).toEqual([{ photos: [1], links: ["at Austin"] }]);
  });

  it("drops the questions the photos answer and groups that are not there", () => {
    const material = day("Went out for dinner.", { photos: [group({ places: ["Joe's Diner"], people: ["Priya Nair"] })] });
    const result = checked(
      material,
      [entry("Dinner", [], [0, 1, 1, 7])],
      ["Who was there?", "Where was it?", "What did you eat?"].map((text) => ({ text, entry: 1, choices: [] })),
    );
    expect(result.entries[0]?.photos).toEqual([1]);
    expect(result.questions.map((question) => question.text)).toEqual(["What did you eat?"]);
  });
});

describe("the rest of a reply", () => {
  it("keeps the tags you use when the day says them, and the ones you wrote with a #", () => {
    const tags = (journal: string, given: string[]) => {
      const one = reply("Dinner", []);
      return tidyReply({ ...one, entries: one.entries.map((entry) => ({ ...entry, tags: given })) }, day(journal)).entries[0]?.tags;
    };
    expect(tags("Birthday dinner for Grandma.", ["Birthday", "#birthday", "dinner", "family", "trip", ""])).toEqual(["birthday"]);
    expect(tags("Dinner for Grandma, #Family #big-day", ["family", " #FAMILY ", "big-day", "dinner"])).toEqual(["Family", "big-day"]);
  });

  it("asks where a meal out was, once, and only when it was one and nothing says where", () => {
    const asked = (journal: string, title: string, links: ExtractedLink[] = [], questions: Extraction["questions"] = []) =>
      tidyReply({ ...reply(title, links), questions }, day(journal)).questions.map((question) => question.text);
    expect(asked("Went out for dinner, had the ramen.", "Dinner", [link("ate", "ramen")])).toEqual(["Where was the dinner?"]);
    expect(asked("We ate out, had the ramen.", "Ramen night", [link("ate", "ramen")])).toEqual(["Where did you eat?"]);
    expect(asked("Went out for dinner at Joe's.", "Dinner", [link("at", "Joe's Diner")])).toEqual([]);
    expect(asked("Made dinner at home.", "Dinner", [link("ate", "ramen")])).toEqual([]);
    expect(asked("Went out for a walk.", "Walk")).toEqual([]);
    expect(asked("Went out for dinner.", "Dinner", [], [{ text: "Which restaurant was it?", entry: 1, choices: [] }])).toEqual(["Which restaurant was it?"]);
  });

  it("does not eat a drink or watch a book", () => {
    const roles = (links: ExtractedLink[]) => tidyReply(reply("Out", links), day("Out.")).entries[0]?.links.map((one) => `${one.role} ${one.name}`);
    expect(roles([link("ate", "Cortado"), link("ate", "two beers"), link("ate", "Coffee cake"), link("drank", "Ramen")])).toEqual(["drank Cortado", "drank two beers", "ate Coffee cake", "drank Ramen"]);
    expect(roles([link("watched", "Piranesi", { workMedium: "book" }), link("listened", "Dune", { workMedium: "book" })])).toEqual(["read Piranesi", "listened Dune"]);
  });

  it("takes something with a season or an episode for a show", () => {
    const media = (links: ExtractedLink[]) => tidyReply(reply("TV", links), day("TV.")).entries[0]?.links.map((one) => one.workMedium);
    expect(media([link("watched", "Severance", { workMedium: "movie", season: 2 }), link("watched", "Lost", { episodes: "3" })])).toEqual(["tv", "tv"]);
    expect(media([link("watched", "Arrival", { workMedium: "movie", episodes: " " }), link("read", "Dune", { workMedium: "book", episodes: "part 1" })])).toEqual(["movie", "book"]);
  });

  it("keeps within what an entry can hold and points questions at the entries that are left", () => {
    const given: Extraction = {
      outline: [],
      entries: [
        { title: " ", body: null, tags: [], notes: [], photos: [], links: [] },
        { title: "Walk", body: "  ", tags: [], notes: [1, 1, 2, 9, 0.5], photos: [3], links: [] },
      ],
      questions: [
        { text: "Who with?", entry: 2, choices: ["Sam", " Sam ", ""] },
        { text: "About nothing?", entry: 1, choices: [] },
        { text: " ", entry: null, choices: [] },
      ],
    };
    const result = tidyReply(given, day("A walk in the park.", { notes: [{ time: "9:00", words: "walk" }, { time: "9:30", words: "sunny" }] }));
    expect(result.entries).toEqual([{ title: "Walk", body: null, tags: [], notes: [1, 2], photos: [], links: [] }]);
    expect(result.questions).toEqual([
      { text: "Who with?", entry: 1, choices: ["Sam"] },
      { text: "About nothing?", entry: null, choices: [] },
    ]);
  });
});
