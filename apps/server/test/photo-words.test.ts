import type { ExtractedNote } from "@forget-me-not/schema";
import { describe, expect, it } from "vitest";
import type { LogNames } from "../src/assist/oldNote.ts";
import type { Assistant, AssistantRequest } from "../src/assist/provider.ts";
import { readNote } from "../src/assist/readNote.ts";

/** What somebody writes about old photos looks back, and means that very day. */

type Form = ExtractedNote["entries"][number];
const form = (some: Partial<Form> = {}): Form => ({ title: "A day", people: [], how: "in_person", place: null, ate: [], drank: [], works: [], ...some });
const LOG: LogNames = {
  people: [{ name: "Dana Whitfield", aliases: [] }, { name: "Grandma Jo", aliases: ["Grandma"] }, { name: "Sam Reyes", aliases: [] }, { name: "Sam Okafor", aliases: [] }],
  places: [],
  tags: [],
};

/** "before", or "before:" with the words that say so, when those are others than the statement. */
const answerTo = (statement: string, said: string | null) => ({ when: said?.split(":")[0] ?? null, words: said?.split(":")[1] ?? statement });

/** Reads words with a stand-in model: what it finds, and what it says of everyone and everything it is asked about. */
async function read(text: string, found: Partial<Form>, says: (statement: string) => string | null = () => "today", { aboutPhotos = true, tags = [] }: { aboutPhotos?: boolean; tags?: string[] } = {}) {
  const asked: AssistantRequest[] = [];
  const assistant: Assistant = {
    provider: "test",
    model: "stand-in",
    extract: async (request) => {
      asked.push(request);
      const answer = (value: unknown) => ({ value, model: null, usage: null });
      if (request.shape === "note") return answer({ entries: [form(found)] });
      if (request.shape === "tags") return answer({ tags: tags.map((tag) => ({ words: text.slice(0, 40), tag })) });
      if (request.shape === "lists") return answer({ items: [] });
      if (request.shape === "names") return answer({ names: [] });
      if (request.shape === "company") return answer({ people: [...request.text.matchAll(/^(\d+)\. (.*)$/gm)].map(([, number, name]) => ({ number: Number(number), words: name, did: "Was there too.", how: "together" })) });
      const statements = [...request.text.matchAll(/^(\d+)\. (.*)$/gm)].map(([, number, statement = ""]) => ({ number: Number(number), ...answerTo(statement, says(statement)) }));
      return answer({ statements: statements.filter(({ when }) => when !== null) });
    },
  };
  const { parts } = await readNote(assistant, { date: "2016-08-10", text, aboutPhotos }, { ...LOG, lists: [{ name: "Places to go", ranked: false, ticksOff: true, suggests: null }], inUse: [] });
  return { asked, parts, links: parts.flatMap(({ links }) => links.map(({ role, name }) => `${role} ${name}`)), about: asked.filter(({ shape }) => shape === "when").flatMap((one) => [...one.text.matchAll(/^\d+\. (.*)$/gm)].map(([, its]) => its)) };
}

describe("words about old photos", () => {
  it("are read as what they are: a look back at one day", async () => {
    const text = "I remember this one! Dana drove us to the lake.";
    const photos = await read(text, { people: ["Dana"] });
    const note = await read(text, { people: ["Dana"] }, undefined, { aboutPhotos: false });
    expect(photos.links).toEqual(["with Dana Whitfield"]);
    expect(photos.about).toEqual(["Dana was there."]);
    expect(note.about).toEqual(["The writer was with Dana.", "The writer did this: A day."]);
    // Everybody in a note of today is asked for besides. Who only comes up in words about photos is found by rules.
    expect(note.asked.slice(0, 3).map(({ shape }) => shape)).toEqual(["note", "names", "when"]);
    expect(photos.asked.slice(0, 2).map(({ shape }) => shape)).toEqual(["note", "when"]);
    for (const { shape, instructions } of photos.asked.slice(0, 2)) {
      expect(note.asked.find((one) => one.shape === shape)?.instructions).not.toBe(instructions);
      expect(instructions).toContain("old photos");
    }
  });

  it("have nothing in them that is still to come", async () => {
    const text = "Must have been Dana's birthday. Should have worn a coat.";
    const { asked } = await read(text, { people: ["Dana"] });
    expect(asked[0]?.text).toBe(`<note>\n${text}\n</note>`);
    // Not in a note of today either, while a to-do is kept from it.
    const today = await read(`${text} Must call the bank.`, { people: ["Dana"] }, undefined, { aboutPhotos: false });
    expect(today.asked[0]?.text).toBe(`<note>\n${text}\n</note>`);
  });

  it("leave out whoever is from another day", async () => {
    const says = (statement: string) => (statement.startsWith("Marcus") ? "before" : statement.startsWith("Eric") ? "later" : statement.includes("Dana") ? "today" : "never");
    const { links } = await read("The haircut that Marcus talked me into the week before. I sold the car to Eric later. Dana laughed all day about it, like Omar would.", { people: ["Marcus", "Eric", "Dana", "Omar"] }, says);
    expect(links).toEqual(["with Dana Whitfield"]);
  });

  it("may begin with what was so every time", async () => {
    const habit = await read("We used to go to Lou's every single Friday. This was the night of the snow.", { place: { name: "Lou's", reaction: null } }, () => "before");
    expect(habit.links).toEqual([]);
    const assistant = (words: string) => (statement: string) => (statement.includes("Lou's") ? `before:${words}` : "today");
    expect((await read("We used to go to Lou's every single Friday. This was the night of the snow.", { place: { name: "Lou's", reaction: null } }, assistant("We used to go to Lou's every single Friday"))).links).toEqual(["at Lou's"]);
    expect((await read("Lou's had closed the year before. This was the night of the snow.", { place: { name: "Lou's", reaction: null } }, assistant("Lou's had closed the year before"))).links).toEqual([]);
  });

  it("count nothing as had that somebody left", async () => {
    const tasted = (...names: string[]) => names.map((name) => ({ name, reaction: null }));
    expect((await read("I took this before Dana told me. She wouldn't touch her wine.", { people: ["Dana"], drank: tasted("Wine") })).links).toEqual(["with Dana Whitfield"]);
    expect((await read("Dana and I couldn't finish the wine.", { people: ["Dana"], drank: tasted("Wine") })).links).toEqual(["with Dana Whitfield", "drank Wine"]);
  });

  it("know who could not come from who could not stop laughing", async () => {
    for (const text of ["Nora couldn't stop laughing.", "Nora wasn't impressed at all.", "Nora can't dance and did it anyway."]) expect([text, (await read(text, { people: ["Nora"] })).links]).toEqual([text, ["with Nora"]]);
    for (const text of ["Nora couldn't make it.", "Nora couldn't, sadly.", "Nora wasn't there.", "Nora wasn't feeling well, so it was just us.", "Nora didn't join us."]) expect([text, (await read(text, { people: ["Nora"] })).links]).toEqual([text, []]);
  });

  it("ask about whoever the model read past, and take nobody without a yes", async () => {
    const text = "We all look so young. This was Ben's graduation party, because Chloe is wearing that awful dress. Leo fell asleep under the table and mom took the picture. Grandma is in the back.";
    const { about, links } = await read(text, { people: ["Chloe"] });
    expect(about.filter((one) => one?.endsWith(" was there.")).sort()).toEqual(["Ben was there.", "Chloe was there.", "Grandma was there.", "Leo was there.", "Mom was there."]);
    expect([...links].sort()).toEqual(["with Ben", "with Chloe", "with Grandma Jo", "with Leo", "with Mom"]);
    // Whom the model found itself stays without an answer. A name that only stands there does not.
    expect((await read(text, { people: ["Chloe"] }, () => null)).links).toEqual(["with Chloe"]);
    expect((await read(text, { people: ["Chloe"] }, (statement) => (statement.startsWith("Ben") ? "never" : statement.startsWith("Leo") ? "today" : null))).links.sort()).toEqual(["with Chloe", "with Leo"]);
    // A note of today has rules of its own.
    expect((await read(text, { people: ["Chloe"] }, undefined, { aboutPhotos: false })).about).not.toContain("The writer was with Ben.");
  });

  it("ask about nobody who is no one of yours", async () => {
    const { about, links } = await read("Drove there in his mom's van. Hannah's dad cried. My uncle was late. School was out, and everybody came. Dana's old car broke down.", { people: ["Mom", "Dad"] });
    expect(about).toEqual([]);
    expect(links).toEqual([]);
  });

  it("begin with where it was, and that is nobody", async () => {
    for (const text of ["Zion, the Narrows. Water up to my chest.", "Lisbon, 2016. So hot.", "Rome, day two. Everything hurt.", "Porto, late summer. We were broke."]) {
      const where = text.split(",")[0] ?? "";
      expect([text, (await read(text, { people: [where] })).links]).toEqual([text, []]);
    }
    expect((await read("Dana, the Queen of karaoke.", { people: ["Dana"] })).links).toEqual(["with Dana Whitfield"]);
    expect((await read("Marcus, day after his wedding.", { people: ["Marcus"] })).links).toEqual(["with Marcus"]);
  });

  it("do not give someone the last name of another", async () => {
    expect((await read("Omar and Sam Okafor carried the couch.", { people: ["Omar Okafor", "Sam Okafor"] })).links).toEqual(["with Omar", "with Sam Okafor"]);
    expect((await read("Omar, Priya and Tessa Lindqvist carried the couch.", { people: ["Omar Lindqvist", "Priya Lindqvist", "Tessa Lindqvist"] })).links).toEqual(["with Omar", "with Priya", "with Tessa Lindqvist"]);
    // The Sam in your log is the one they mean.
    expect((await read("Omar and Sam carried the couch.", { people: ["Omar", "Sam Okafor"] })).links).toEqual(["with Omar", "with Sam"]);
  });

  it("tell of one Sam where one is named in full, though your log has two", async () => {
    for (const name of ["Sam Reyes", "Sam Okafor"]) {
      for (const aboutPhotos of [true, false]) {
        const { links, asked } = await read(`Concert on the hill. I went with ${name} and her sister.`, { people: [name] }, undefined, { aboutPhotos });
        expect([aboutPhotos, links]).toEqual([aboutPhotos, [`with ${name}`]]);
        expect(asked.map(({ shape }) => shape)).not.toContain("company");
      }
    }
    // Two that are named are two.
    expect((await read("Concert on the hill. I went with Sam Reyes and Sam Okafor.", { people: ["Sam Reyes", "Sam Okafor"] })).links).toEqual(["with Sam Reyes", "with Sam Okafor"]);
  });

  it("want nothing on a list, unless they say so", async () => {
    const shapes = async (text: string, aboutPhotos = true) => (await read(text, {}, undefined, { aboutPhotos })).asked.map(({ shape }) => shape);
    expect(await shapes("Zion. I've wanted to go back every year since.")).not.toContain("lists");
    expect(await shapes("Zion. I've wanted to go back every year since.", false)).toContain("lists");
    expect(await shapes("Put Zion on my Places to go list.")).toContain("lists");
  });

  it("have tags that are held against that day", async () => {
    const text = "Back when we still had the boat. This was the night of the big party on the roof, with everybody we knew.";
    const { asked, parts } = await read(text, {}, undefined, { tags: ["party"] });
    const look = asked.filter(({ shape }) => shape === "when").at(-1);
    expect(look?.instructions).toContain("old photos");
    expect(look?.text).toContain("The writer was at a party or a celebration.");
    expect(parts.flatMap(({ tags }) => tags)).toEqual(["party"]);
  });
});
