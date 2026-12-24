import { randomUUID } from "node:crypto";
import { type EntryDTO, type ExtractedNote, type ImportReport, type ImportUndoneDTO, type KnownNotesDTO, noteKey, type NoteEntry, type OldNote, pastedFile, type ReadNote, splitDated, type TagPageDTO, type ThingDTO, type WhoItIs } from "@forget-me-not/schema";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type LogNames, readOldNote } from "../src/assist/oldNote.ts";
import { partSaid } from "../src/assist/oldNoteRules.ts";
import { type Assistant, AssistantProblem, type AssistantRequest } from "../src/assist/provider.ts";
import { createUser } from "../src/users.ts";
import { allThatDay, createTestContext, type TestContext } from "./helpers.ts";

type Form = ExtractedNote["entries"][number];
/** What goes with each of several things a note tells of: the words about it, and its details. */
type Each = [words: string, details: Record<string, string[]>];
/** What the model finds a note to be tagged with, by the first words of it, and what it says for the details of each. */
type Tagged = Record<string, { words: string; tag: string; details?: Record<string, string[]>; each?: Each[] }[]>;
const form = (title: string, some: Partial<Form> = {}): Form => ({ title, people: [], how: null, place: null, ate: [], drank: [], works: [], ...some });
const plain = (...names: string[]) => names.map((name) => ({ name, reaction: null }));

/** Everybody a note names, by the first words of it, and who some of them are. Somebody they know, unless it is said. */
interface Named {
  names?: Record<string, string[]>;
  who?: Record<string, WhoItIs>;
}

/** A stand-in model with an answer for each note, by the first words of it. */
function standIn(answers: Record<string, Form[] | AssistantProblem>, tagged: Tagged = {}, { names = {}, who = {} }: Named = {}) {
  const asked: AssistantRequest[] = [];
  const assistant: Assistant = {
    provider: "test",
    model: "stand-in",
    extract: async (request) => {
      if (request.shape === "when") return { value: allThatDay(request.text), model: "stand-in", usage: null };
      asked.push(request);
      const told = request.text.replace(/^[\s\S]*<note[^>]*>|<\/note>[\s\S]*$/g, "").trim();
      const its = Object.entries(tagged).find(([start]) => told.startsWith(start))?.[1] ?? [];
      if (request.shape === "names") return { value: { names: /every place/.test(request.instructions) ? [] : (Object.entries(names).find(([start]) => told.startsWith(start))?.[1] ?? []) }, model: "stand-in", usage: null };
      if (request.shape === "who") {
        const listed = [...(/<names>\n([\s\S]*?)\n<\/names>/.exec(request.text)?.[1] ?? "").matchAll(/^(\d+)\. (.*)$/gm)];
        return { value: { people: listed.map(([, number, name = ""]) => ({ number: Number(number), words: "", is: who[name] ?? "someone they know" })) }, model: "stand-in", usage: null };
      }
      if (request.shape === "tags") return { value: { tags: its.map(({ words, tag }) => ({ words, tag })) }, model: "stand-in", usage: null };
      if (request.shape === "details") {
        const details = its.find(({ tag }) => request.text.includes(`<note tag="${tag}">`))?.details ?? {};
        return { value: { details: Object.entries(details).map(([detail, said]) => ({ detail, said })) }, model: "stand-in", usage: null };
      }
      if (request.shape === "each") {
        const each = its.find(({ tag }) => request.text.includes(`<note tag="${tag}">`))?.each ?? [];
        return { value: { each: each.map(([words, details], at) => ({ number: at + 1, words, details: Object.entries(details).map(([detail, said]) => ({ detail, said })) })) }, model: "stand-in", usage: null };
      }
      const answer = Object.entries(answers).find(([start]) => told.startsWith(start))?.[1];
      if (!answer) throw new Error(`nothing lined up for: ${told}`);
      if (answer instanceof AssistantProblem) throw answer;
      return { value: { entries: answer }, model: "stand-in", usage: null };
    },
  };
  return { assistant, asked };
}

const LOG: LogNames = {
  people: [
    { name: "Grandma Jo", aliases: ["Grandma"] },
    { name: "Sam Okafor", aliases: [] },
    { name: "Sam Reyes", aliases: [] },
    { name: "Dana Whitfield", aliases: [] },
  ],
  places: [{ name: "Joe's Diner", aliases: [] }],
  tags: [],
};
const read = async (text: string, entries: Form[]) => (await readOldNote(standIn({ "": entries }).assistant, { date: "2019-05-12", text }, LOG)).entries;
const said = (entries: ReadNote["entries"]) => entries.flatMap(({ links }) => links.map(({ role, name, detail }) => [role, name, ...Object.values(detail)].join(" ")));

describe("reading a part of an old note", () => {
  it("does not take when somebody's birthday is for something that happened", async () => {
    const { assistant, asked } = standIn({ "Lunch with Dana": [form("Lunch with Dana", { people: ["Dana"], how: "in_person" })] });
    const { entries } = await readOldNote(assistant, { date: "2019", text: "Lunch with Dana. Grandma's birthday is March 14." }, LOG);
    expect(said(entries)).toEqual(["with Dana Whitfield in_person"]);
    expect(entries[0]?.body).toBe("Lunch with Dana. Grandma's birthday is March 14.");
    expect((await readOldNote(assistant, { date: "05-12", text: "Grandma's birthday is March 14" }, LOG)).entries).toMatchObject([{ links: [], tags: [] }]);
    // What happened is asked about without it. Whom the note names is asked about all of it.
    expect(asked.map(({ shape, text }) => [shape, text.includes("birthday")])).toEqual([["note", false], ["names", false], ["names", true], ["names", true]]);
  });

  it("fills in who, where and what, and calls whoever is in the log by their name there", async () => {
    const entries = await read("dinner w/ Dana @ Joe's, short rib was amazing", [form("Dinner at Joe's with Dana", { people: ["Dana"], how: "in_person", place: { name: "Joe's", reaction: null }, ate: plain("short rib") })]);
    expect(entries).toEqual([
      {
        title: "Dinner at Joe's with Dana",
        body: "dinner w/ Dana @ Joe's, short rib was amazing",
        links: [
          { role: "with", kind: "person", name: "Dana Whitfield", medium: null, detail: { medium: "in_person" } },
          { role: "at", kind: "place", name: "Joe's Diner", medium: null, detail: {} },
          { role: "ate", kind: "dish", name: "Short rib", medium: null, detail: { reaction: "loved" } },
        ],
        tags: [],
        details: [],
      },
    ]);
  });

  it("leaves a name as it was written when it could be two people", async () => {
    // Also when the model picked one of the two.
    for (const name of ["Sam", "Sam Okafor"]) expect(said(await read("Lunch with Sam", [form("Lunch with Sam", { people: [name], how: "in_person" })]))).toEqual(["with Sam in_person"]);
  });

  it("does not lose a word when it makes several entries of one", async () => {
    const text = "Called Grandma, she's fine.\nLong walk by the river, cold.\nFinished Dune. Slow start, great end.";
    const entries = await read(text, [
      form("Call with Grandma", { people: ["Grandma"], how: "call" }),
      form("Finished Dune", { works: [{ name: "Dune", what: "book", progress: "finished", reaction: "liked" }] }),
    ]);
    expect(entries.map(({ title }) => title)).toEqual(["Call with Grandma", "Finished Dune"]);
    expect(entries.map(({ body }) => body).join("\n")).toBe(text);
    expect(said(entries)).toEqual(["with Grandma Jo call", "read Dune liked finished"]);
  });

  it("does not ask about what was still to come, and keeps it as it was written", async () => {
    const { assistant, asked } = standIn({});
    const { entries } = await readOldNote(assistant, { date: "2019-05-12", text: "Need to try that new sushi place next week." }, LOG);
    expect(asked.map(({ shape }) => shape)).toEqual(["names"]);
    expect(entries).toEqual([{ title: "Need to try that new sushi place next week", body: null, links: [], tags: [], details: [] }]);
  });

  it("does not take the model's word for what the note does not say", async () => {
    // Nobody called Priya, no Dune watched, only talked about, and no praise for the pasta.
    expect(
      said(
        await read("Coffee with Dana, talked about Dune. Had the pasta, good wine.", [
          form("Coffee with Dana", { people: ["Dana", "Priya"], how: "in_person", ate: [{ name: "Pasta", reaction: "loved" }], drank: [{ name: "Good wine", reaction: "liked" }], works: [{ name: "Dune", what: "movie", progress: null, reaction: "loved" }] }),
        ]),
      ),
    ).toEqual(["with Dana Whitfield in_person", "ate Pasta", "drank Wine liked"]);
  });

  it("makes no place of somewhere without a name, and a person of whose home it was", async () => {
    expect(said(await read("Dinner at a Thai place downtown", [form("Dinner", { place: { name: "Thai place downtown", reaction: null }, ate: plain("Thai food") })]))).toEqual([]);
    // Without a capital in the note, a name with "the" in front may be one all the same, but not when it only says what sort of place it was.
    expect(said(await read("Walked to the harbor to see the ice", [form("Walk to the harbor", { place: { name: "the harbor", reaction: null } })]))).toEqual([]);
    expect(said(await read("a long lunch at a brewery", [form("Lunch", { place: { name: "brewery", reaction: null } })]))).toEqual([]);
    expect(said(await read("quiet pint at the anchor", [form("Pint", { place: { name: "the anchor", reaction: null } })]))).toEqual(["at The Anchor"]);
    expect(said(await read("two hours at the clay studio", [form("Clay", { place: { name: "the clay studio", reaction: null } })]))).toEqual(["at The Clay Studio"]);
    expect(said(await read("Dinner at Dana's, lasagna", [form("Dinner at Dana's", { place: { name: "Dana's", reaction: null }, ate: plain("lasagna") })]))).toEqual(["with Dana Whitfield in_person", "ate Lasagna"]);
  });
});

describe("reading a note of a whole paragraph", () => {
  const book = (name: string, some: object = {}) => ({ name, what: "book" as const, progress: null, reaction: null, ...some });

  it("knows what stars come to, and which of the things in it they are for", async () => {
    const text = "I finished The Overstory this morning. It's long. I'd give it 4 out of 5 stars. I liked it less than Bewilderment.";
    expect(said(await read(text, [form("Finished The Overstory", { works: [book("Overstory", { progress: "finished" })] })]))).toEqual(["read The Overstory liked finished"]);
    expect(said(await read("Saw Megalopolis at the Music Box. One star, and that's for the costumes.", [form("Megalopolis", { place: { name: "Music Box", reaction: null }, works: [{ name: "Megalopolis", what: "movie", progress: null, reaction: null }] })]))).toEqual([
      "at Music Box",
      "watched Megalopolis disliked",
    ]);
  });

  it("does not take someone in a film for a film", async () => {
    const film = (name: string, some: object = {}) => ({ name, what: "movie" as const, progress: null, reaction: null, ...some });
    const text = "Saw The Lighthouse at last. Willem Dafoe acted circles around everybody. Robert Pattinson's accent took me a while. It was too long for me.";
    expect(said(await read(text, [form("The Lighthouse", { works: [film("The Lighthouse")] }), form("Willem Dafoe", { works: [film("Willem Dafoe")] }), form("Robert Pattinson", { works: [film("Robert Pattinson")] })]))).toEqual(["watched The Lighthouse"]);
    // What a film is called can be a name too, and films are played.
    expect(said(await read("Watched Amadeus again. They played the long version.", [form("Amadeus", { works: [film("Amadeus")] })]))).toEqual(["watched Amadeus"]);
  });

  it("goes by the note for how far you got with a book", async () => {
    const text = "I'm giving up on Infinite Jest, again. I started Project Hail Mary instead.";
    expect(said(await read(text, [form("Reading", { works: [book("Infinite Jest", { progress: "continued" }), book("Project Hail Mary", { progress: "continued" })] })]))).toEqual(["read Infinite Jest abandoned", "read Project Hail Mary started"]);
  });

  it("takes nobody for someone who was there who was only quoted, suspected or dreamt of", async () => {
    expect(said(await read("Thinking about the job in Denver. Dana says I should go and look.", [form("The job in Denver", { people: ["Dana"], how: "in_person" })]))).toEqual([]);
    expect(said(await read("Someone at work gave me a pan. I suspect Dana.", [form("A pan", { people: ["Dana"], how: "in_person" })]))).toEqual([]);
    expect(said(await read("Weird dream last night: Dana was checking passports at the gym.", [form("Weird dream", { people: ["Dana"], how: "in_person" })]))).toEqual([]);
    expect(said(await read("Stuck at the airport. Played cards with two brothers from Omaha.", [form("Playing cards", { people: ["two brothers from Omaha"], how: "in_person" })]))).toEqual([]);
    for (const name of ["Santa", "Santa Claus", "Father Christmas", "St. Nick", "The Tooth Fairy", "the Easter Bunny"]) expect(said(await read(`${name} came to breakfast, and Dana too`, [form("Breakfast", { people: [name, "Dana"], how: "in_person" })])), name).toEqual(["with Dana Whitfield in_person"]);
    // The way the note calls them, and not the way the model knows the name.
    expect(said(await read("last night for tess, we all sang", [form("Last night", { people: ["Tessa"], how: "in_person" })]))).toEqual(["with Tess in_person"]);
    for (const [text, name, right] of [
      ["last night at tess's party, we all sang", "Tessa", "Tess"],
      ["lunch with sam, sunny out", "Samantha", "Sam"],
      ["and then ande came by, we played cards", "Andee", "Ande"],
      ["the kids were at theos bday party", "Theo", "Theo"],
      ["her place was full, herbs party went on for ages", "Herb", "Herb"],
      ["cards with hermoine and her kids", "Hermione", "Hermione"],
      ["calra came by car, we played cards", "Carla", "Carla"],
      ["wila came for cards, will is next", "Willa", "Willa"],
      ["took mar to see marth, we played cards", "Martha", "Marth"],
    ] as const) expect(said(await read(text, [form("That day", { people: [name], how: "in_person" })])), text).toEqual([`with ${right} in_person`]);
    expect(said(await read("no rain today, so cards on the porch", [form("Cards on the porch", { people: ["Noah"], how: "in_person" })]))).toEqual([]);
    expect(said(await read("cards and coffee on the porch", [form("Cards on the porch", { people: ["Andee"], how: "in_person" })]))).toEqual([]);
    expect(said(await read("Dinner with Ann and Sandy at the beach, sand everywhere", [form("Dinner", { people: ["Ann", "Sandy"], how: "in_person" })]))).toEqual(["with Ann in_person", "with Sandy in_person"]);
    expect(said(await read("Cards with Nick Santos and Santana", [form("Cards", { people: ["Nick Santos", "Santana"], how: "in_person" })]))).toEqual(["with Nick Santos in_person", "with Santana in_person"]);
  });

  it("knows who did it together with you, and whose name only stands before the next thing", async () => {
    const arrival = [{ name: "Arrival", what: "movie" as const, progress: null, reaction: null }];
    expect(said(await read("Dana and I watched Arrival", [form("Watched Arrival", { works: arrival })]))).toEqual(["with Dana Whitfield in_person", "watched Arrival"]);
    expect(said(await read("dana and i watched arrival", [form("Watched arrival", { works: [{ ...arrival[0]!, name: "arrival" }] })]))).toEqual(["with Dana Whitfield in_person", "watched Arrival"]);
    expect(said(await read("Long day. Me and Marcus went to the pool.", [form("The pool")]))).toEqual(["with Marcus in_person"]);
    expect(said(await read("Priya, Omar and I finally tried the noodle bar.", [form("The noodle bar")])).sort()).toEqual(["with Omar in_person", "with Priya in_person"]);
    // Nothing the two of them did that day.
    for (const text of ["Dana and I used to go there all the time", "Dana and I should go to Lisbon", "Dana and I want to see Dune"]) expect(said(await read(text, [form("Dana")]))).toEqual([]);
    // Two things, one after the other.
    expect(said(await read("It rained in Lisbon and I got soaked", [form("Today")]))).toEqual(["at Lisbon"]);
    for (const text of ["Watched Arrival and I cried", "Ate at Kasama and I spilled my drink", "Got a card for Dana and I wrote it on the train"]) expect(said(await read(text, [form("Today")]))).toEqual([]);
  });

  it("knows a film that was seen from a band that was, and what somebody only craves", async () => {
    const album = (name: string) => ({ name, what: "album" as const, progress: null, reaction: null });
    expect(said(await read("Saw Sinners tonight!", [form("Saw Sinners", { works: [album("Sinners")] })]))).toEqual(["watched Sinners"]);
    expect(said(await read("Watched Whiplash", [form("Whiplash", { works: [album("Whiplash")] })]))).toEqual(["watched Whiplash"]);
    expect(said(await read("Saw Big Thief tonight, what a band", [form("Big Thief", { works: [album("Big Thief")] })]))).toEqual(["listened Big Thief"]);
    expect(said(await read("Saw Big Thief at the Riviera", [form("Big Thief", { place: { name: "Riviera", reaction: null }, works: [album("Big Thief")] })]))).toEqual(["at Riviera", "listened Big Thief"]);
    expect(said(await read("I'm craving tacos", [form("Craving tacos", { ate: plain("tacos") })]))).toEqual([]);
    expect(said(await read("Had been craving tacos, so I got tacos", [form("Tacos", { ate: plain("tacos") })]))).toEqual(["ate Tacos"]);
  });

  it("does not count a coffee twice that is said to be eaten and drunk", async () => {
    expect(said(await read("Coffee with Dana", [form("Coffee with Dana", { people: ["Dana"], how: "in_person", ate: plain("Coffee"), drank: plain("coffee") })]))).toEqual(["with Dana Whitfield in_person", "drank Coffee"]);
  });

  it("finds whose birthday it was, and the parents who are named later on", async () => {
    expect(said(await read("Leo turned five today! Grandma fell asleep in the garden chair.", [form("Leo's birthday")]))).toEqual(["with Leo in_person", "with Grandma Jo in_person"]);
    expect(said(await read("Took my parents to dinner. They brought Dad the wrong steak. Mom was a good sport.", [form("Dinner with my parents", { people: ["my parents"], how: "in_person" })]))).toEqual(["with Mom in_person", "with Dad in_person"]);
  });

  it("names a dish and a place the way someone would look for them", async () => {
    const text = "Lunch at a tiny place with no sign: a slice of lemon cake and the short ribs from the New York Times. The ribs were incredible.";
    const entries = await read(text, [form("Lunch", { place: { name: "tiny place with no sign", reaction: null }, ate: plain("slice of lemon cake", "short ribs from the New York Times") })]);
    expect(said(entries)).toEqual(["ate Lemon cake", "ate Short ribs loved"]);
  });

  it("does not end a sentence at Ms. or Dr., and gives a note without names a title", async () => {
    expect(said(await read("I wrote an email to the building manager, Ms. Crawford, about it.", [form("Email to Ms. Crawford", { people: ["Ms. Crawford"], how: "message" })]))).toEqual(["with Ms. Crawford message"]);
    const text = "Long day at work. The release got pushed again because the payment tests were failing, and I went straight to bed.";
    expect(await read(text, [form("Long day at work")])).toEqual([{ title: "Long day at work", body: text, links: [], tags: [], details: [] }]);
  });
});

describe("everybody an old note names", () => {
  const readNaming = async (text: string, entries: Form[], named: Named, log: LogNames = LOG) => (await readOldNote(standIn({ "": entries }, {}, named).assistant, { date: "2019-05-12", text }, log)).entries;

  it("is on its entry, by the name they have in the log", async () => {
    const text = "Lunch with Dana. We looked at the photos that Grandma mailed to Priscilla.";
    const entries = await readNaming(text, [form("Lunch with Dana", { people: ["Dana"], how: "in_person" })], { names: { Lunch: ["Dana", "Grandma", "Priscilla"] } });
    expect(said(entries)).toEqual(["with Dana Whitfield in_person", "mentioned Grandma Jo", "mentioned Priscilla"]);
  });

  it("is not mentioned as well when they were there under another name", async () => {
    const log = { ...LOG, people: [{ name: "Ellen Whitfield", aliases: ["Mom"] }] };
    expect(said(await readNaming("Lunch with Mom", [form("Lunch with Mom", { people: ["Mom"], how: "in_person" })], { names: { Lunch: ["Mom"] } }, log))).toEqual(["with Ellen Whitfield in_person"]);
  });

  it("says who somebody is where the note does, and who is known to everybody", async () => {
    const text = "My cousin Thaddeus lent me a book by Octavia Butler";
    const [entry] = await readNaming(text, [form("A book from Thaddeus")], { names: { "My cousin": ["Thaddeus", "Octavia Butler"] }, who: { "Octavia Butler": "famous" } });
    expect(entry?.links).toEqual([
      { role: "mentioned", kind: "person", name: "Thaddeus", medium: null, detail: {}, relationship: "cousin" },
      { role: "mentioned", kind: "person", name: "Octavia Butler", medium: null, detail: {}, isPublic: true },
    ]);
  });

  it("never takes somebody everyone has heard of for a friend of that first name", async () => {
    const log = { ...LOG, people: [{ name: "Octavia", aliases: [] }] };
    const [entry] = await readNaming("Reading Octavia Butler again", [form("Reading Octavia Butler")], { names: { Reading: ["Octavia Butler"] }, who: { "Octavia Butler": "famous" } }, log);
    expect(entry?.links).toMatchObject([{ role: "mentioned", name: "Octavia Butler", isPublic: true }]);
  });

  it("is there also when nothing else is made of the note", async () => {
    expect(said(await readNaming("Grandma's birthday is March 14", [], { names: { "Grandma's": ["Grandma"] } }))).toEqual(["mentioned Grandma Jo"]);
  });
});

describe("the tags of an old note", () => {
  const text = "Gave Grandma a scarf for her birthday. Dentist in the morning, no cavities.";
  const parts = [form("Grandma's birthday", { people: ["Grandma"], how: "in_person" }), form("Dentist")];
  const said = { [text]: [{ words: "Gave Grandma a scarf for her birthday", tag: "gift", details: { "What it is": ["a scarf"], From: ["me"], To: ["Grandma"], Occasion: ["her birthday"] } }, { words: "Dentist in the morning", tag: "health" }] };
  const readWith = (log: Parameters<typeof readOldNote>[2], note = text, tagged: Tagged = said) => {
    const { assistant, asked } = standIn({ "": parts }, tagged);
    return readOldNote(assistant, { date: "2019-05-12", text: note }, log).then(({ entries }) => ({ entries, asked: asked.map(({ shape }) => shape) }));
  };

  it("are each on the entry they are about, with what it says for their details", async () => {
    const { entries } = await readWith({ ...LOG, inUse: [] });
    expect(entries.map(({ title, tags }) => [title, tags])).toEqual([["Grandma's birthday", ["gift"]], ["Dentist", ["health"]]]);
    // Whoever is in the log goes by their name there, as when they were with you.
    expect(entries[0]?.details).toEqual([
      { tag: "gift", detail: "What it is", kind: "words", words: "scarf" },
      { tag: "gift", detail: "From", kind: "person", words: "me" },
      { tag: "gift", detail: "To", kind: "person", words: "Grandma Jo" },
      { tag: "gift", detail: "Occasion", kind: "words", words: "birthday" },
    ]);
    expect(entries[1]?.details).toEqual([]);
  });

  it("say for each of several presents what goes with it", async () => {
    const note = "Xmas at home. Gave Grandma a scarf, and Dana sent me a book about owls.";
    const each: Each[] = [["Gave Grandma a scarf", { From: ["me"], To: ["Grandma"] }], ["Dana sent me a book about owls", { From: ["Dana"], To: ["me"] }]];
    const { entries, asked } = await readWith({ ...LOG, inUse: [] }, note, { [note]: [{ words: "Gave Grandma a scarf", tag: "gift", details: { "What it is": ["a scarf", "a book about owls"], From: ["me", "Dana"], To: ["Grandma", "me"], Occasion: ["Xmas"] }, each }] });
    expect(asked.filter((shape) => shape === "each")).toHaveLength(1);
    expect(entries.flatMap(({ details }) => details).map(({ detail, words, set }) => `${set ?? 0} ${detail}: ${words}`)).toEqual([
      "0 What it is: scarf",
      "0 From: me",
      "0 To: Grandma Jo",
      "0 Occasion: Xmas",
      "1 What it is: book about owls",
      "1 From: Dana Whitfield",
      "1 To: me",
      "1 Occasion: Xmas",
    ]);
  });

  it("are only looked for when it is said which there are", async () => {
    const { entries, asked } = await readWith(LOG);
    // Who was in it, as in any short note, and then everybody else it names.
    expect(asked).toEqual(["note", "names", "names"]);
    expect(entries.flatMap(({ tags }) => tags)).toEqual([]);
  });

  it("have the details that yours have, and no others", async () => {
    const own = { name: "Gift", before: [], details: [{ name: "For", kind: "person" as const }] };
    const { entries } = await readWith({ ...LOG, inUse: [own] }, text, { [text]: [{ words: "Gave Grandma a scarf for her birthday", tag: "Gift", details: { For: ["Grandma"], "What it is": ["a scarf"] } }] });
    expect(entries[0]).toMatchObject({ tags: ["Gift"], details: [{ tag: "Gift", detail: "For", kind: "person", words: "Grandma Jo" }] });
  });

  it("are there when somebody wrote them, spelled the way they are elsewhere", async () => {
    const { entries } = await readWith({ ...LOG, tags: ["Dentist"] }, "Gave Grandma a scarf #knitting. The usual checkup #dentist");
    expect(entries.map(({ tags }) => tags)).toEqual([["knitting"], ["Dentist"]]);
    // Nothing of this one happened, and a model is only asked whom it names.
    const later = await readWith({ ...LOG, inUse: [] }, "Need to buy new shoes next week #marathon");
    expect(later).toMatchObject({ asked: ["names"], entries: [{ tags: ["marathon"] }] });
  });
});

describe("which part of a show it was", () => {
  it.each([
    ["Watched The Bear S2", 2, null],
    ["The Bear s2e3 tonight, so tense", 2, "3"],
    ["The Bear, season two, episodes 3-5", 2, "3-5"],
    ["Third season of The Bear is the best one", 3, null],
    ["Started The Bear with Sam. Season two is weirder than the first", 2, null],
    ["The Bear is good, and the salmon was too", null, null],
  ])("%s", (told, season, episodes) => {
    expect(partSaid("The Bear", told)).toEqual({ season, episodes });
  });
});

describe("the key of a part of a note", () => {
  it("stays when only its spaces and capitals change, and is another for other words or another day", () => {
    const key = noteKey({ date: "2019-05-12", text: "Dinner with Sam\nat Joe's" });
    expect(key).toMatch(/^note:2019-05-12:[0-9a-z]+$/);
    expect(noteKey({ date: "2019-05-12", text: " dinner  with Sam at Joe's " })).toBe(key);
    expect(new Set([key, noteKey({ date: "2019-05-13", text: "Dinner with Sam\nat Joe's" }), noteKey({ date: "2019-05-12", text: "Dinner with Sam\nat Joe" })]).size).toBe(3);
  });
});

describe("old notes from the app", () => {
  const NOTE = `Journal

5/12/19 - dinner w/ Sam at Joe's, short rib was amazing
5/14/19 - called Mom
May 2019 - watched Chernobyl, wow`;
  const { assistant } = standIn({
    "dinner with Sam": [form("Dinner at Joe's with Sam", { people: ["Sam"], how: "in_person", place: { name: "Joe's", reaction: null }, ate: plain("short rib") })],
    "called Mom": [form("Call with Mom", { people: ["Mom"], how: "call" })],
    "watched Chernobyl": [form("Watched Chernobyl", { works: [{ name: "Chernobyl", what: "tv", progress: null, reaction: "loved" }] })],
    "lunch with Sam": [form("Lunch with Sam", { people: ["Sam"], how: "in_person" })],
    broken: new AssistantProblem("The assistant did not answer.", { detail: "down" }),
    "Gave Mom": [form("Gave Mom a kettle", { people: ["Mom"], how: "in_person" })],
    "Uncle Ray": [form("A knife from Uncle Ray")],
    "Mom gave me": [form("Presents with Mom")],
    "Second day in Lisbon": [form("Rain in Lisbon")],
    "Third day in Lisbon": [form("Rain in Lisbon")],
    "My cousin": [form("A book from Thaddeus")],
    "Another one": [form("Another one by Octavia Butler")],
  }, {
    "Gave Mom": [{ words: "Gave Mom a kettle for Christmas", tag: "gift", details: { "What it is": ["a kettle"], From: ["me"], To: ["Mom"], Occasion: ["Christmas"] } }],
    "Uncle Ray": [{ words: "Uncle Ray sent me a knife", tag: "gift", details: { "What it is": ["a knife"], From: ["Uncle Ray"], To: ["me"] } }],
    "Mom gave me": [{
      words: "Mom gave me a teapot",
      tag: "gift",
      details: { "What it is": ["a teapot", "gloves"], From: ["Mom", "me"], To: ["me", "Mom"] },
      each: [["Mom gave me a teapot", { From: ["Mom"], To: ["me"] }], ["I had gloves for her", { From: ["me"], To: ["Mom"] }]],
    }],
  }, {
    names: { "Uncle Ray": ["Uncle Ray"], "My cousin": ["Thaddeus", "Octavia Butler"], "Another one": ["Octavia Butler"] },
    who: { "Octavia Butler": "famous" },
  });
  let t: TestContext;
  let bare: TestContext;
  let cookie: string;
  const auth = () => ({ cookie });
  const json = async <T>(answer: Response | Promise<Response>, status = 200): Promise<T> => {
    const got = await answer;
    expect(got.status).toBe(status);
    return (await got.json()) as T;
  };
  const readOne = (note: OldNote) => json<ReadNote>(t.post("/api/imports/notes/read", note, auth()));
  const known = async (keys: string[]) => (await json<KnownNotesDTO>(t.post("/api/imports/notes/known", { keys }, auth()))).known;
  /** Reads every part of a note that is not in the log yet, and makes the file of it. */
  async function fileOf(text: string): Promise<string> {
    const { dated } = splitDated(text);
    const there = await known(dated.map(noteKey));
    const notes: NoteEntry[] = [];
    for (const { date, text: words } of dated.filter((piece) => !there.includes(noteKey(piece)))) {
      const { entries } = await readOne({ date, text: words });
      notes.push(...entries.map((entry, at) => ({ ...entry, id: `${noteKey({ date, text: words })}:${at}`, date, tags: ["journal", ...entry.tags] })));
    }
    return pastedFile([], notes);
  }
  const look = (text: string, decisions = {}) => json<ImportReport>(t.post("/api/imports/look", { format: "clio", text, decisions }, auth()));
  const bring = (id: string, text: string, decisions = {}) =>
    json<ImportReport>(t.app.request(`/api/imports/${id}`, { method: "PUT", headers: { "content-type": "application/json", ...auth() }, body: JSON.stringify({ format: "clio", text, decisions }) }));

  beforeAll(async () => {
    t = await createTestContext({}, { assistant });
    bare = await createTestContext();
    for (const [context, email] of [[t, "owner@example.com"], [t, "other@example.com"], [bare, "owner@example.com"]] as const) await createUser(context.db, { email, name: "Someone" });
    cookie = await t.login("owner@example.com");
    // Two people called Sam, and a place that is only called Joe's in the note.
    for (const [kind, name] of [["person", "Sam Okafor"], ["person", "Sam Reyes"], ["place", "Joe's Diner"]] as const) {
      const entry = { date: "2020-01-01", title: `About ${name}`, body: null, tags: [], links: [{ role: "mentioned", thing: { id: randomUUID(), kind, name, data: {} }, detail: {} }] };
      const id = randomUUID();
      const thing = entry.links[0]?.thing;
      await json(
        t.app.request(`/api/entries/${id}`, {
          method: "PUT",
          headers: { "content-type": "application/json", ...auth() },
          body: JSON.stringify({ date: entry.date, title: entry.title, body: null, tags: [], newThings: [{ id: thing?.id, kind, name, data: {} }], links: [{ thingId: thing?.id, role: "mentioned", detail: {} }] }),
        }),
        201,
      );
    }
  });
  afterAll(async () => {
    await t.cleanup();
    await bare.cleanup();
  });

  it("go in with the day, who, where and what, and are known when they are pasted again", async () => {
    const text = await fileOf(NOTE);
    // Which Sam it was is anyone's guess, so that is asked. Joe's can only be one place.
    const first = await look(text);
    expect(first.errors).toEqual([]);
    expect(first.candidates.map(({ name, existing, likely }) => [name, existing.map((one) => one.name), likely !== null])).toEqual([
      ["Joe's Diner", ["Joe's Diner"], true],
      ["Sam", ["Sam Okafor", "Sam Reyes"], false],
    ]);
    const [joes, sam] = first.candidates;
    const decisions = { [sam?.id ?? ""]: sam?.existing[0]?.id ?? "", [joes?.id ?? ""]: joes?.likely ?? "" };
    const batch = randomUUID();
    expect(await bring(batch, text)).toMatchObject({ ok: false, batchId: null });
    expect(await bring(batch, text, decisions)).toMatchObject({ ok: true, inserted: { things: 3, entries: 3 }, matched: { things: 2 } });

    const log = await json<EntryDTO[]>(t.get("/api/entries?limit=100", auth()));
    const dinner = log.find(({ title }) => title === "Dinner at Joe's with Sam");
    expect(dinner).toMatchObject({ date: "2019-05-12", precision: "day", body: "dinner w/ Sam at Joe's, short rib was amazing", tags: ["journal"] });
    expect(dinner?.links.map(({ role, thing, detail }) => [role, thing.name, detail])).toEqual([
      ["with", "Sam Okafor", { medium: "in_person" }],
      ["at", "Joe's Diner", {}],
      ["ate", "Short rib", { reaction: "loved" }],
    ]);
    expect(log.find(({ title }) => title === "Watched Chernobyl")).toMatchObject({ date: "2019-05", precision: "month" });
    const things = await json<ThingDTO[]>(t.get("/api/things", auth()));
    expect(things.find(({ name }) => name === "Short rib")?.place?.name).toBe("Joe's Diner");

    // The same note with a line more: only that one is read, and Sam is not asked about again.
    const keys = splitDated(NOTE).dated.map(noteKey);
    expect(await known(keys)).toEqual(keys);
    const more = await look(await fileOf(`${NOTE}\n5/20/19 - lunch w/ Sam`));
    expect(more).toMatchObject({ ok: true, candidates: [], conflicts: [], inserted: { things: 0, entries: 1 }, settled: [{ name: "Sam", is: "Sam Okafor" }] });

    // And out again, as if it had never been there.
    expect(await json<ImportUndoneDTO>(t.app.request(`/api/imports/${batch}`, { method: "DELETE", headers: auth() }))).toMatchObject({ removed: { things: 3, entries: 3 }, kept: [] });
    expect(await known(keys)).toEqual([]);
  });

  it("bring old gifts along, with who they were from and for", async () => {
    const text = await fileOf("12/25/17 - Gave Mom a kettle for Christmas\n1/3/18 - Uncle Ray sent me a knife");
    const batch = randomUUID();
    // Besides "gift" and the tag all of them have, Christmas is a holiday.
    expect(await bring(batch, text)).toMatchObject({ ok: true, errors: [], inserted: { things: 2, entries: 2, tags: 3 } });
    const { items, details } = await json<TagPageDTO>(t.get("/api/tags/gift", auth()));
    expect(details.map(({ name }) => name)).toEqual(["What it is", "From", "To", "Occasion"]);
    // Mom was there that day, and Uncle Ray comes up, so both are in the file and the presents know them.
    expect(items.map(({ date, values }) => [date, ...values.map(({ name, thing, words }) => `${name}: ${thing ? `${thing.kind} ${thing.name}` : words}`)])).toEqual([
      ["2018-01-03", "What it is: knife", "From: person Uncle Ray", "To: me"],
      ["2017-12-25", "What it is: kettle", "From: me", "To: person Mom", "Occasion: Christmas"],
    ]);
    expect(await look(await fileOf("12/25/17 - Gave Mom a kettle for Christmas"))).toMatchObject({ conflicts: [], inserted: { entries: 0 } });
    expect(await json<ImportUndoneDTO>(t.app.request(`/api/imports/${batch}`, { method: "DELETE", headers: auth() }))).toMatchObject({ removed: { things: 2, entries: 2, tags: 3 }, kept: [] });
  });

  it("bring everybody they name, with who that is", async () => {
    const [friends, batch] = [randomUUID(), randomUUID()];
    // Somebody you know who only shares a first name with an author.
    await bring(friends, '{"type":"header","format":1,"source":"friends"}\n{"type":"thing","id":"o","kind":"person","name":"Octavia"}');
    const text = await fileOf("2/1/18 - My cousin Thaddeus lent me a book by Octavia Butler\n2/9/18 - Another one by Octavia Butler");
    expect(await bring(batch, text)).toMatchObject({ ok: true, errors: [], candidates: [], inserted: { things: 2, entries: 2 } });
    const people = await json<ThingDTO[]>(t.get("/api/things?kind=person", auth()));
    expect(people.find(({ name }) => name === "Thaddeus")?.data).toEqual({ relationship: "cousin" });
    expect(people.find(({ name }) => name === "Octavia Butler")?.data).toEqual({ public: true });
    const log = await json<EntryDTO[]>(t.get("/api/entries?limit=100", auth()));
    expect(log.find(({ date }) => date === "2018-02-01")?.links.map(({ role, thing }) => `${role} ${thing.name}`)).toEqual(["mentioned Thaddeus", "mentioned Octavia Butler"]);
    // A friend's first name is no short form of hers either.
    const plain = '{"type":"header","format":1,"source":"notes"}\n{"type":"thing","id":"person:octavia","kind":"person","name":"Octavia"}';
    expect((await look(plain)).candidates.map(({ existing }) => existing.map(({ name, hint }) => [name, hint]))).toEqual([[["Octavia", null]]]);
    for (const id of [batch, friends]) expect(await json<ImportUndoneDTO>(t.app.request(`/api/imports/${id}`, { method: "DELETE", headers: auth() }))).toMatchObject({ kept: [] });
  });

  it("bring several presents of one note, each with what goes with it", async () => {
    const note = "12/24/16 - Mom gave me a teapot, I had gloves for her";
    const batch = randomUUID();
    const file = await fileOf(note);
    expect(await bring(batch, file)).toMatchObject({ ok: true, errors: [], inserted: { entries: 1 } });
    const { items } = await json<TagPageDTO>(t.get("/api/tags/gift", auth()));
    expect(items.map(({ values }) => values.map(({ set, name, words }) => `${set} ${name}: ${words}`))).toEqual([["0 What it is: teapot", "0 From: Mom", "0 To: me", "1 What it is: gloves", "1 From: me", "1 To: Mom"]]);
    expect(await look(file)).toMatchObject({ conflicts: [], inserted: { entries: 0 } });
    expect(await json<ImportUndoneDTO>(t.app.request(`/api/imports/${batch}`, { method: "DELETE", headers: auth() }))).toMatchObject({ kept: [] });
  });

  it("bring the town you were in as one, and never ask whether it is a place that is called after it", async () => {
    const [bakery, note] = [randomUUID(), randomUUID()];
    await bring(bakery, '{"type":"header","format":1,"source":"places"}\n{"type":"thing","id":"b","kind":"place","name":"Lisbon Bakery"}');
    const text = await fileOf("6/2/19 - Second day in Lisbon, it rained all day");
    expect(await bring(note, text)).toMatchObject({ ok: true, candidates: [], inserted: { things: 1, entries: 1 } });
    const places = await json<ThingDTO[]>(t.get("/api/things?kind=place", auth()));
    expect(places.find(({ name }) => name === "Lisbon")?.data).toMatchObject({ category: "city" });
    // The next note about it means the same town.
    const again = await look(await fileOf("6/3/19 - Third day in Lisbon, it rained all day"));
    expect(again).toMatchObject({ candidates: [], inserted: { things: 0, entries: 1 } });
    for (const id of [note, bakery]) expect(await json<ImportUndoneDTO>(t.app.request(`/api/imports/${id}`, { method: "DELETE", headers: auth() }))).toMatchObject({ kept: [] });
  });

  it("say nothing to another account", async () => {
    const text = await fileOf(NOTE);
    const { candidates } = await look(text);
    await bring(randomUUID(), text, Object.fromEntries(candidates.map(({ id, existing }) => [id, existing[0]?.id ?? "new"])));
    const other = { cookie: await t.login("other@example.com") };
    expect(await json<KnownNotesDTO>(t.post("/api/imports/notes/known", { keys: splitDated(NOTE).dated.map(noteKey) }, other))).toEqual({ known: [] });
    expect((await t.post("/api/imports/notes/known", { keys: [] })).status).toBe(401);
    expect((await t.post("/api/imports/notes/read", { date: "2019", text: "called Mom" })).status).toBe(401);
  });

  it("are answered in plain words when they cannot be read", async () => {
    expect(await json(t.post("/api/imports/notes/read", { date: "2019-05-12", text: "broken" }, auth()), 502)).toEqual({ error: "The assistant did not answer." });
    expect(await json(t.post("/api/imports/notes/read", { date: "May", text: "called Mom" }, auth()), 400)).toMatchObject({ error: expect.stringContaining("too long to read") });
    const there = { cookie: await bare.login("owner@example.com") };
    expect(await json(bare.post("/api/imports/notes/read", { date: "2019-05-12", text: "called Mom" }, there), 409)).toMatchObject({ error: expect.stringContaining("No assistant is set up") });
  });
});
