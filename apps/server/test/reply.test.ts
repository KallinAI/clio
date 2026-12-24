import type { ExtractedLink, Extraction } from "@forget-me-not/schema";
import { describe, expect, it } from "vitest";
import type { DayMaterial, PhotoGroup, PlannedEvent } from "../src/assist/prompt.ts";
import { reactionSaid } from "../src/assist/reaction.ts";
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
  return { date: "2026-03-14", journal, notes: [], photos: [], events: [], saved: [], turnedDown: [], asked: [], lists: [], people: PEOPLE, places: PLACES, tags: ["birthday", "trip"], ...more };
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

describe("what the calendar adds", () => {
  const planned = (title: string, more: Partial<PlannedEvent> = {}): PlannedEvent => ({ title, allDay: false, places: [], people: [], newPlace: null, ...more });
  const entry = (title: string, links: ExtractedLink[] = [], body: string | null = null) => ({ title, body, tags: [], notes: [], photos: [], links });
  /** Each entry's event, its links, and in brackets what was not said but filled in. */
  const read = (journal: string, events: PlannedEvent[], ...entries: ReturnType<typeof entry>[]) =>
    tidyReply({ outline: [], entries, questions: [] }, day(journal, { events })).entries.map((one) => [
      ...(one.events ?? []),
      ...one.links.map((l) => `${l.role} ${l.name}${l.medium ? `, ${l.medium}` : ""}${l.fromCalendar ? " (calendar)" : ""}`),
    ]);
  const atJoes = { places: ["Joe's Diner"], people: ["Priya Nair"] };

  it("is who was there and where it was, when you did not say", () => {
    expect(read("Dinner was great.", [planned("Standup"), planned("Dinner with Priya", atJoes)], entry("Dinner"))).toEqual([[2, "at Joe's Diner (calendar)", "with Priya Nair, in_person (calendar)"]]);
    // A place that is not in the log yet, and a word in another form.
    expect(read("Swam in the morning.", [planned("Morning swimming", { newPlace: "Barton Springs" })], entry("Morning swim"))).toEqual([[1, "at Barton Springs (calendar)"]]);
    // Also when the title does not say it, but the rest does.
    expect(read("Had the ramen for lunch.", [planned("Lunch", atJoes)], entry("Ramen", [link("ate", "ramen")], "Had the ramen for lunch."))[0]?.[0]).toBe(1);
  });

  it("never goes against what you said", () => {
    const lunch = planned("Lunch with Priya", atJoes);
    expect(read("Lunch with Dana.", [lunch], entry("Lunch with Dana", [link("with", "Dana Whitfield")]))).toEqual([["with Dana Whitfield"]]);
    expect(read("Lunch at Little Owl.", [lunch], entry("Lunch", [link("at", "Little Owl")]))).toEqual([["at Little Owl"]]);
    expect(read("Dinner was great.", [lunch], entry("Dinner"))).toEqual([[]]);
    // Someone you mention anywhere is for you to place.
    expect(read("Lunch was quiet. Called Priya.", [lunch], entry("Lunch"))).toEqual([[1, "at Joe's Diner (calendar)"]]);
    expect(read("Priya cancelled, so I had lunch alone.", [lunch], entry("Lunch"))).toEqual([[1]]);
    expect(read("Called Priya about lunch.", [lunch], entry("Called Priya about lunch", [link("with", "Priya Nair", { medium: "call" })]))).toEqual([["with Priya Nair, call"]]);
    // With someone the log does not know, so not this lunch.
    expect(read("Lunch with Dana.", [planned("Lunch with Kim", { newPlace: "Little Owl" })], entry("Lunch", [link("with", "Dana Whitfield")]))).toEqual([["with Dana Whitfield"]]);
  });

  it("is left alone when it could be one of two", () => {
    const [one, two] = [planned("Lunch", { newPlace: "Little Owl" }), planned("Lunch", { newPlace: "Big Bear" })];
    expect(read("Lunch was fine.", [one, two], entry("Lunch"))).toEqual([[]]);
    expect(read("Two lunches.", [one], entry("Lunch"), entry("Lunch"))).toEqual([[], []]);
    expect(read("Lunch at Big Bear.", [one, two], entry("Lunch", [link("at", "Big Bear")]))).toEqual([[2, "at Big Bear"]]);
    expect(read("Dinner.", [planned("Dinner", { places: ["Joe's Diner", "Riverside Park"] })], entry("Dinner"))).toEqual([[1]]);
    // "after dinner" does not make it the dinner.
    const evening = [planned("Dinner", { newPlace: "Little Owl" }), planned("Concert", { newPlace: "The Blue Door" })];
    expect(read("Dinner, then the concert.", evening, entry("Dinner"), entry("Concert after dinner"))).toEqual([[1, "at Little Owl (calendar)"], [2, "at The Blue Door (calendar)"]]);
  });

  it("settles which of two people you meant, and leaves how you were with someone open when it does not show", () => {
    expect(read("Coffee with Sam.", [planned("Coffee", { people: ["Sam Reyes"] })], entry("Coffee", [link("with", "Sam")]))).toEqual([[1, "with Sam Reyes (calendar)"]]);
    expect(read("The budget review went long.", [planned("Budget review", { people: ["Priya Nair"] })], entry("Budget review"))).toEqual([[1, "with Priya Nair (calendar)"]]);
    expect(read("The budget call went long.", [planned("Budget call", { people: ["Priya Nair"] })], entry("Budget call"))).toEqual([[1, "with Priya Nair, call (calendar)"]]);
  });

  it("says nothing about who and where when it lasts all day, and makes no entries of its own", () => {
    expect(read("Dinner for the birthday.", [planned("Dana's birthday", { allDay: true, people: ["Dana Whitfield"] })], entry("Birthday dinner"))).toEqual([[1]]);
    expect(read("Quiet day.", [planned("Dentist", { newPlace: "Oak Street Dental" })])).toEqual([]);
  });

  it("answers the question where it was, so that is not asked", () => {
    const material = day("Went out for dinner.", { events: [planned("Dinner", atJoes)] });
    const questions = [{ text: "Who did you go with?", entry: 1, choices: [] }];
    expect(tidyReply({ outline: [], entries: [entry("Dinner")], questions }, material).questions).toEqual([]);
    expect(tidyReply({ outline: [], entries: [entry("Dinner")], questions: [] }, day("Went out for dinner.")).questions).toHaveLength(1);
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

describe("how you found something", () => {
  it("is taken from what you said right after naming it", () => {
    const say = (told: string, name = "short rib", others: string[] = ["trout", "Priya", "queso"]) => reactionSaid(name, told, others);
    expect(say("I had the short rib and it was amazing.")).toBe("loved");
    expect(say("I had the short rib at Joe's and I loved it.")).toBe("loved");
    expect(say("I had the short rib and she had the trout. The short rib was amazing.")).toBe("loved");
    expect(say("Had the Short Rib. It was pretty good.")).toBe("liked");
    expect(say("lunch w priya at little owl, short rib was so good")).toBe("loved");
    expect(say("I had a cortado which was fine, nothing special.", "Cortado")).toBe("fine");
    expect(say("We finished season 3 of The Bear, bit of a letdown honestly.", "The Bear")).toBe("disliked");
    expect(say("Had the amazing short rib with Priya.")).toBe("loved");
    expect(say("Mom made that casserole again. Still love it.", "casserole")).toBe("loved");
  });

  it("is left alone when it is about something or someone else, or not clear", () => {
    const say = (told: string, others: string[] = ["trout", "Priya", "queso"]) => reactionSaid("short rib", told, others);
    for (const told of [
      "Dinner was great, I had the short rib.",
      "I had the short rib and the place was great.",
      "I had the short rib, Priya loved hers.",
      "I had the short rib and she loved hers.",
      "The short rib and the trout. It was amazing.",
      "The short rib was not good.",
      "The short rib wasn't great.",
      "The short rib was good but dry.",
      "Had the short rib. We got home late, great day.",
      "Had the ribs, amazing.",
      "Short rib, great trout.",
      "Short rib, good wine, long chat.",
      "Not an amazing short rib.",
      "The short rib was solid, though a bit dry.",
    ]) {
      expect(say(told), told).toBeNull();
    }
  });

  it("goes on what the model left without, and never against what it wrote", () => {
    const given = (links: ExtractedLink[]) => tidyReply(reply("Dinner", links), day("Dinner with Priya. I had the ramen and it was amazing, then a beer.")).entries[0]?.links.map((one) => [one.name, one.reaction]);
    expect(given([link("ate", "Ramen"), link("drank", "Beer"), link("with", "Priya Nair")])).toEqual([["Ramen", "loved"], ["Beer", null], ["Priya Nair", null]]);
    expect(given([link("ate", "Ramen", { reaction: "liked" })])).toEqual([["Ramen", "liked"]]);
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

  it("takes the place from the title when it is missing among the links", () => {
    const places = (title: string, journal: string, links: ExtractedLink[] = []) =>
      tidyReply(reply(title, links), day(journal)).entries[0]?.links.filter((one) => one.role === "at").map((one) => one.name);
    expect(places("Ramen at Tatsuya", "Had ramen at Tatsuya.", [link("ate", "Ramen")])).toEqual(["Tatsuya"]);
    expect(places("Dinner at the Blue Door with Priya", "Dinner with Priya at the Blue Door.")).toEqual(["Blue Door"]);
    expect(places("Lunch at Joe's", "Lunch at joe's")).toEqual(["Joe's"]);
    // Already there, not said, no name, or someone's home.
    expect(places("Lunch at Joe's", "Lunch at joe's", [link("at", "Joe's Diner")])).toEqual(["Joe's Diner"]);
    expect(places("Lunch at Little Owl", "Had lunch.")).toEqual([]);
    expect(places("Dinner at Home", "Dinner at home.")).toEqual([]);
    for (const time of ["7", "7:30", "9 AM", "9:15 PM"]) expect(places(`Drinks at ${time}`, `Drinks at ${time}.`), time).toEqual([]);
    expect(places("Snack at 7-Eleven", "Got a snack at 7-Eleven.")).toEqual(["7-Eleven"]);
    expect(places("Dinner at Priya's", "Dinner at Priya's.")).toEqual([]);
  });

  it("leaves out the filler, and text that only says the title again", () => {
    const titles = (...entries: [title: string, body?: string, links?: ExtractedLink[], notes?: number[]][]) => {
      const given = { outline: [], entries: entries.map(([title, body = null, links = [], notes = []]) => ({ title, body, tags: [], notes, photos: [], links })), questions: [] };
      const material = day("Got home around nine. Stayed in and fixed the bike with Priya.", { notes: [{ time: "21:00", words: "home" }] });
      return tidyReply(given, material).entries.map((one) => [one.title, one.body]);
    };
    expect(titles(["Return home", "Got home around nine."], ["Work day"], ["Stayed in"])).toEqual([]);
    expect(titles(["Stayed in", "Fixed the bike."], ["Got home", undefined, [link("with", "Priya Nair")]], ["Home", undefined, [], [1]])).toEqual([["Stayed in", "Fixed the bike."], ["Got home", null], ["Home", null]]);
    expect(titles(["Fixed the bike with Priya", "Fixed the bike with Priya in the evening."], ["Bike", "It took hours."])).toEqual([["Fixed the bike with Priya", null], ["Bike", "It took hours."]]);
  });

  it("knows someone was there in person when they were a moment before", () => {
    const mediums = (...entries: ExtractedLink[][]) =>
      tidyReply({ outline: [], entries: entries.map((links, index) => ({ title: `Thing ${index}`, body: null, tags: [], notes: [], photos: [], links })), questions: [] }, day("Out with Priya at Otto's and Becker Vineyards."))
        .entries.map((one) => one.links.find((it) => it.role === "with")?.medium);
    const lunch = [link("with", "Priya Nair", { medium: "in_person" }), link("at", "Otto's")];
    expect(mediums(lunch, [link("with", "Priya Nair"), link("at", "Becker Vineyards")])).toEqual(["in_person", "in_person"]);
    expect(mediums(lunch, [link("with", "Priya Nair")], [link("with", "Priya Nair", { medium: "message" }), link("at", "Becker Vineyards")])).toEqual(["in_person", null, "message"]);
  });

  it("does not mention someone who was there", () => {
    expect(tidied(day("Called Grandma. She talked about Marcus."), reply("Call", [link("mentioned", "Grandma Jo", { kind: "person" }), link("with", "Grandma Jo"), link("mentioned", "Marcus", { kind: "person" })])).names).toEqual(["Grandma Jo", "Marcus"]);
  });

  it("offers no answers with names a model made up", () => {
    const choices = (given: string[]) => tidyReply({ outline: [], entries: [], questions: [{ text: "Who was it?", entry: null, choices: given }] }, day("Saw the dentist, then Marcus.")).questions[0]?.choices;
    expect(choices(["Dr. Smith", "Dr. Jones"])).toEqual([]);
    expect(choices(["Unnamed Dentist"])).toEqual([]);
    expect(choices(["Sam Okafor", "Sam Reyes", "Somebody else"])).toEqual(["Sam Okafor", "Sam Reyes", "Somebody else"]);
    expect(choices(["Marcus"])).toEqual(["Marcus"]);
  });

  it("does not eat a drink, drink a dish or watch a book", () => {
    const roles = (links: ExtractedLink[]) => tidyReply(reply("Out", links), day("Out.")).entries[0]?.links.map((one) => `${one.role} ${one.name}`);
    expect(roles([link("ate", "Cortado"), link("ate", "two beers"), link("ate", "Coffee cake"), link("drank", "Ramen"), link("drank", "fish tacos"), link("drank", "Topo Chico")])).toEqual(
      ["drank Cortado", "drank two beers", "ate Coffee cake", "ate Ramen", "ate fish tacos", "drank Topo Chico"],
    );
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
        { text: "who  with?", entry: 2, choices: [] },
      ],
    };
    const result = tidyReply(given, day("A walk in the park.", { notes: [{ time: "9:00", words: "walk" }, { time: "9:30", words: "sunny" }] }));
    expect(result.entries).toEqual([{ title: "Walk", body: null, tags: [], notes: [1, 2], photos: [], events: [], links: [] }]);
    expect(result.questions).toEqual([
      { text: "Who with?", entry: 1, choices: ["Sam"] },
      { text: "About nothing?", entry: null, choices: [] },
    ]);
  });
});
