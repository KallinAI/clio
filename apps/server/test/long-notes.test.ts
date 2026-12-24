import type { Company, ExtractedNote, NamedInNote } from "@forget-me-not/schema";
import { describe, expect, it } from "vitest";
import { isLong } from "../src/assist/longNote.ts";
import { type LogNames, readParts } from "../src/assist/oldNote.ts";
import { isPet } from "../src/assist/oldNoteRules.ts";
import { cutAt, cutsFor, headingOf, isSameHeading, placesOf, whereSaid } from "../src/assist/pieces.ts";
import { type Assistant, AssistantProblem, type AssistantRequest } from "../src/assist/provider.ts";

/**
 * A long note has a whole day in it. It is asked about in more ways than a
 * short one, taken apart by rules, and what it only speaks of stays out.
 */

type Form = ExtractedNote["entries"][number];
const form = (title: string, some: Partial<Form> = {}): Form => ({ title, people: [], how: null, place: null, ate: [], drank: [], works: [], ...some });
const plain = (...names: string[]) => names.map((name) => ({ name, reaction: null }));
const at = (name: string) => ({ name, reaction: null });
const work = (name: string, what: Form["works"][number]["what"] = "movie") => ({ name, what, progress: null, reaction: null });
const LOG: LogNames = { people: [{ name: "Dana Whitfield", aliases: [] }, { name: "Grandma Jo", aliases: ["Grandma"] }], places: [], tags: [] };

/** Who, where and what a note names, each a list of its own. */
type Named = NamedInNote & { people: string[]; places: string[] };
interface Lined {
  entries?: Form[];
  named?: Partial<Named> | AssistantProblem;
  /** How you were with somebody. Together, unless it says otherwise, and null when the answer leaves them out. */
  how?: Record<string, Company | null> | AssistantProblem;
  /** How you liked something, with the words that say so behind a colon. */
  found?: Record<string, string> | AssistantProblem;
  things?: [words: string, title: string][] | AssistantProblem;
  /** When something was, by words of the statement about it, with the words that say so behind a colon where they are others than the sentence it stands in. */
  when?: Record<string, string>;
  /** Which earlier part each part is about the same thing as, by their numbers. */
  same?: Record<number, number>;
}

/** Reads a note with a stand-in model that says what is lined up, and that everything else happened that day. */
async function read(text: string, { entries = [form("A day")], named = {}, how = {}, found = {}, things = [], when = {}, same = {} }: Lined = {}, options: Parameters<typeof readParts>[3] = {}) {
  const asked: AssistantRequest[] = [];
  const { people = [], places = [], ...rest } = named instanceof AssistantProblem ? {} : named;
  const numbered = (some: string) => [...some.replace(/<note>[\s\S]*<\/note>/, "").matchAll(/^(\d+)\. (.*)$/gm)].map(([, number, name = ""]) => ({ number: Number(number), name }));
  const sentences = text.split(/(?<=[.!?])\s+/);
  const assistant: Assistant = {
    provider: "test",
    model: "stand-in",
    extract: async ({ shape, ...request }) => {
      asked.push({ shape, ...request });
      const answers: Partial<Record<AssistantRequest["shape"], () => unknown>> = {
        note: () => ({ entries }),
        names: () => (named instanceof AssistantProblem ? named : { names: /every place/.test(request.instructions) ? places : people }),
        named: () => (named instanceof AssistantProblem ? named : { food: [], drinks: [], films: [], books: [], music: [], games: [], ...rest }),
        company: () => how instanceof AssistantProblem ? how : ({ people: numbered(request.text).flatMap(({ number, name }) => (how[name] === null ? [] : [{ number, words: "", did: "", how: how[name] ?? "together" }])) }),
        found: () => found instanceof AssistantProblem ? found : ({ things: numbered(request.text).map(({ number, name }) => { const [said = "not said", words = ""] = (found[name] ?? "not said").split(": "); return { number, words, how: said }; }) }),
        things: () => (things instanceof AssistantProblem ? things : { things: things.map(([words, title]) => ({ words, title })) }),
        together: () => ({ notes: [...request.text.matchAll(/^(\d+)\. /gm)].map(([, number]) => ({ number: Number(number), about: "", same: same[Number(number)] ?? null })) }),
        when: () => ({
          statements: [...request.text.matchAll(/^(\d+)\. (.*)\.$/gm)].map(([, number, statement = ""]) => {
            const [said = "today", words] = (Object.entries(when).find(([about]) => statement.includes(about))?.[1] ?? "today").split(": ");
            const name = (statement.split(" ").slice(1).filter((word) => /^\p{Lu}/u.test(word)).at(-1) ?? "").toLowerCase();
            return { number: Number(number), words: words ?? sentences.find((one) => name !== "" && one.toLowerCase().includes(name)) ?? "", when: said };
          }),
        }),
      };
      const value = answers[shape]?.();
      if (value instanceof AssistantProblem) throw value;
      return { value, model: null, usage: null };
    },
  };
  const { parts } = await readParts(assistant, { date: "2026-12-10", text }, LOG, options);
  const links = parts.map((part) => part.links.map(({ role, name, detail, isTown }) => [role, name, ...Object.values(detail), ...(isTown ? ["town"] : [])].join(" ")));
  return { asked, shapes: asked.map(({ shape }) => shape), parts, titles: parts.map(({ title }) => title), links, all: links.flat(), words: parts.map(({ words }) => words), aside: parts.flatMap(({ setAside }) => setAside) };
}

/** Forty words of nothing in particular, which make a long note of a short one. */
const REST = "Did two loads of laundry, paid the electric bill, and spent an hour on hold about the water heater, which still makes that noise. It rained all day and the windows stayed shut. Went to bed much too late once more, as usual.";
const linksOf = async (sentence: string, some: Partial<Form>, more: Lined = {}) => (await read(sentence, { entries: [form("A day", some)], ...more })).all;
/** What comes out of a sentence, in a short note and in a long one, given what the reading made of it and what a model says when asked. */
async function both(sentence: string, some: Partial<Form>, more: Lined = {}): Promise<string[]> {
  const [short, long] = [await linksOf(sentence, some, more), await linksOf(`${sentence} ${REST}`, some, more)];
  expect(long).toEqual(short);
  return short;
}

describe("a long note", () => {
  const day =
    "Six hours in the archive today and my eyes are done. Found the letters from the shipyard, which nobody has read since the war. Then dinner with Dana at Sakura House, the eel was great. Walt waved from across the street, on his bike in this weather. We should all go to Lisbon some time. Finished Circe in the bath and started crying a little.";
  const lined: Lined = {
    entries: [form("Dinner at Sakura House with Dana", { people: ["Dana"], how: "in_person", place: at("Sakura House"), ate: plain("Eel") }), form("Finished Circe", { works: [work("Circe", "book")] })],
    named: { people: ["Dana", "Walt"], places: ["Sakura House", "Lisbon"], food: ["eel"], books: ["Circe"] },
    things: [["Six hours in the archive today", "Long day in the archive"], ["Then dinner with Dana", "Dinner with Dana"], ["Finished Circe in the bath", "Finished Circe"]],
    when: { Lisbon: "later" },
  };

  it("is asked about in more ways than a short one", async () => {
    expect(isLong(day)).toBe(true);
    expect((await read(day, lined)).shapes).toEqual(["note", "names", "names", "named", "things", "company", "when", "when", "found", "together"]);
    // Of a short one only who else is in it, and what they had to do with it when the reading left them out.
    expect((await read("Dinner with Dana at Sakura House. The eel was great.", { ...lined, named: { people: ["Dana"] } })).shapes).toEqual(["note", "names"]);
    expect((await read("Dinner with Dana at Sakura House. Walt was late.", { ...lined, named: { people: ["Dana", "Walt"] } })).shapes).toEqual(["note", "names", "company"]);
    // What is written about old photos is always one thing, however long.
    expect((await read(day, lined, { aboutPhotos: true })).shapes).toEqual(["note", "when"]);
  });

  it("is taken apart into what it tells of, and no word of it gets lost", async () => {
    const { titles, links, words } = await read(day, lined);
    expect(titles).toEqual(["Long day in the archive", "Dinner at Sakura House with Dana", "Finished Circe"]);
    expect(links).toEqual([[], ["with Dana Whitfield in_person", "at Sakura House", "ate Eel liked", "with Walt in_person"], ["read Circe finished"]]);
    expect(words.join(" ")).toBe(day);
    expect(words[1]).toMatch(/^Then dinner with Dana.*some time\.$/);
  });

  it("asks about people by themselves, about everything else, and about how that was", async () => {
    const { asked } = await read(day, lined);
    const numbered = (wanted: string) => asked.filter(({ shape }) => shape === wanted).map(({ text }) => [...text.matchAll(/^\d+\. (.*)$/gm)].map(([, line]) => line));
    expect(numbered("company")).toEqual([["Dana", "Walt"]]);
    expect(numbered("found")).toEqual([["Eel", "Circe"]]);
    const [people, rest] = numbered("when");
    expect(people).toEqual(["The writer was with Dana.", "The writer was with Walt."]);
    expect(rest).toEqual(["The writer was at Sakura House.", "The writer ate Eel.", "The writer read Circe.", "The writer did this: Long day in the archive.", "The writer did this: Dinner with Dana.", "The writer did this: Finished Circe."]);
  });

  it("counts whoever was with you, by what they did and not by when that was", async () => {
    const walt = async (some: Lined) => (await read(day, { ...lined, ...some })).all.filter((link) => link.includes("Walt"));
    for (const how of ["apart", "another day", "only named"] as const) expect(await walt({ how: { Walt: how } })).toEqual([]);
    for (const how of ["call", "video", "message"] as const) expect(await walt({ how: { Walt: how } })).toEqual([`with Walt ${how}`]);
    expect(await walt({ how: { Walt: "together" } })).toEqual(["with Walt in_person"]);
    // Asked when it was, a no only says that the sentence does not put it that way. Another day is another day.
    expect(await walt({ when: { ...lined.when, Walt: "never" } })).toEqual(["with Walt in_person"]);
    for (const when of ["before: Walt when we were nineteen", "later: Walt next week"]) expect(await walt({ when: { ...lined.when, Walt: when } })).toEqual([]);
  });

  it("asks once more about somebody whom the answers do not agree on", async () => {
    const text = "Bowling tonight, and Walt was being Walt about the shoes again. Omar threw three strikes in a row and then none for an hour. I had a hundred and ten, which is what I always have. The lane next to us had a birthday, and there was glitter in the gutters. Home late, with that smell in my coat.";
    const walt = async (how: Company, when: string, some: Partial<Form> = { people: ["Walt", "Omar"], how: "in_person" }) =>
      (await read(text, { entries: [form("Bowling", some)], named: { people: ["Walt", "Omar"] }, how: { Walt: how }, when: { Walt: when } })).all.some((link) => link.startsWith("with Walt"));
    // The reading has him there, so it takes a second no.
    for (const how of ["apart", "only named"] as const) {
      expect(await walt(how, "today")).toBe(true);
      expect(await walt(how, "never")).toBe(false);
    }
    expect(await walt("another day", "today")).toBe(false);
    expect(await walt("apart", "today", { people: ["Omar"], how: "in_person" })).toBe(false);
  });

  it("knows a guess when the model copies the answer in place of the words", async () => {
    const text = `Omar came by with the ladder and we got the gutters done before the rain. ${REST}`;
    const omar = async (when: string) => (await read(text, { named: { people: ["Omar"] }, when: { Omar: when } })).all;
    expect(await omar("later: later")).toEqual(["with Omar in_person"]);
    expect(await omar("later: Omar came by with the ladder")).toEqual([]);
  });

  it("puts aside whoever it only speaks of, and is not called after them", async () => {
    const aside = await read(day, { ...lined, how: { Dana: "another day" } });
    expect(aside.all.filter((link) => link.includes("Dana"))).toEqual([]);
    expect(aside.aside).toEqual(["Dana"]);
    expect(aside.titles[1]).toBe("Dinner at Sakura House");
  });

  it("has whoever did something together with you there, whatever else is said of them", async () => {
    const text = "Omar had his solo tonight, eight bars of it. Walt had said before that he would sooner stay at home. I don't think Walt or I took a breath until it was over, and then the whole row stood up and made a noise. It rained on the way home and I carried my shoes.";
    const solo: Lined = { entries: [form("Omar's solo", { people: ["Omar"], how: "in_person" })], named: { people: ["Omar", "Walt"] } };
    expect((await read(text, { ...solo, how: { Walt: "apart" } })).all).toEqual(["with Omar in_person", "with Walt in_person"]);
    expect((await read(text, { ...solo, how: { Walt: "another day" } })).all).toEqual(["with Omar in_person"]);
    const library = async (sentence: string) => (await read(`${sentence} ${REST}`.toLowerCase(), { named: { people: ["omar", "walt"] }, how: { Omar: "only named", Walt: "only named" } })).all;
    expect(await library("Library since eight, me Omar and Walt, and nobody talked.")).toEqual(["with Omar in_person", "with Walt in_person"]);
    expect(await library("Library since eight, just me and Omar's old laptop, and Walt never wrote back.")).toEqual([]);
  });

  it("is put together again where two parts are about the same thing", async () => {
    const text = "Dinner at Sakura House with Dana, who had the day off and a lot to say about it. The eel was great. She paid, which I will hear about until spring. Home by ten and straight to bed, with the window open for once.";
    const two: Lined = {
      entries: [form("Dinner at Sakura House with Dana", { people: ["Dana"], how: "in_person", place: at("Sakura House") })],
      named: { people: ["Dana"], places: ["Sakura House"], food: ["eel"] },
      things: [["Dinner at Sakura House", "Dinner with Dana"], ["The eel was great", "Ate too much eel"]],
    };
    expect((await read(text, two)).titles).toEqual(["Dinner at Sakura House with Dana", "Ate too much eel"]);
    const { titles, links, words } = await read(text, { ...two, same: { 2: 1 } });
    expect(titles).toEqual(["Dinner at Sakura House with Dana"]);
    expect(links).toEqual([["with Dana Whitfield in_person", "at Sakura House", "ate Eel liked"]]);
    expect(words).toEqual([text]);
    // Two that name different places are never one, whatever the model says.
    const other = "Lunch at Sakura House was quick, soup and nothing else, since the line went out of the door and around the corner. I read my mail and paid a bill there. Later I sat at the Copper Kettle with a pile of forms until they closed, and none of the forms are done.";
    const places: Lined = { entries: [form("Lunch at Sakura House", { place: at("Sakura House") }), form("Forms at the Copper Kettle", { place: at("Copper Kettle") })], things: [["Lunch at Sakura House", "Lunch"], ["Later I sat at the Copper Kettle", "Did forms"]], same: { 2: 1 } };
    expect((await read(other, places)).titles).toHaveLength(2);
  });

  it("has what you did at the same time in one part, and what you did then in another", async () => {
    const parts = async (sentence: string) => (await read(`${sentence} ${REST}`, { entries: [form("Listened to Blue", { works: [work("Blue", "album")] })], named: { music: ["Blue"] }, things: [["Worked from home", "Worked from home"]] })).words;
    expect(await parts("Worked from home, with Blue on repeat.")).toHaveLength(1);
    expect(await parts("Worked from home, and then listened to Blue in the bath.")).toEqual(["Worked from home,", `and then listened to Blue in the bath. ${REST}`]);
  });

  it("is one part where two headings are about the same thing, and has no more parts than its length bears", async () => {
    const lease = `Signed the lease at noon, forty pages of it. Then soup at home to celebrate the new lease. ${REST}`;
    expect((await read(lease, { things: [["Signed the lease at noon", "Signed the lease"], ["Then soup at home", "Celebrated the new lease"]] })).words).toHaveLength(1);
    const five = "Painted the shed. Then I fixed the bike. Then I washed the car. Then I called the bank. Then I baked bread, and by then it was dark out, and the dog had not been anywhere all day, so we went around the block twice in the rain and came back wet.";
    const things = ["Painted the shed", "Then I fixed the bike", "Then I washed the car", "Then I called the bank", "Then I baked bread"].map((one): [string, string] => [one, one.replace("Then I ", "")]);
    expect((await read(five, { things })).words).toHaveLength(3);
    expect((await read(`${five} ${"It rained and rained. ".repeat(40)}`, { things })).words).toHaveLength(5);
  });

  it("begins with what it is called after, also when the heading was found a sentence too late", async () => {
    const text = `Fixed the bike. Read ninety pages of Circe on the porch. I stopped because my eyes gave up. ${REST}`;
    const circe: Lined = { entries: [form("Reading Circe", { works: [work("Circe", "book")] })], named: { books: ["Circe"] }, things: [["Fixed the bike", "Fixed the bike"], ["I stopped because my eyes", "Read some of Circe"]] };
    expect((await read(text, circe)).words).toEqual(["Fixed the bike.", text.slice("Fixed the bike. ".length)]);
    // Also when the reading calls it something else, as long as it has the book.
    const porch = await read(text, { ...circe, entries: [form("An hour outside", { works: [work("Circe", "book")] })] });
    expect(porch.words).toEqual(["Fixed the bike.", text.slice("Fixed the bike. ".length)]);
    expect(porch.links).toEqual([[], ["read Circe"]]);
  });

  it("is called after somebody or somewhere, when the heading says neither", async () => {
    const text = `The whole evening at Sakura House with Dana, who had a lot to say. ${REST}`;
    const evening: Lined = { entries: [form("Dinner at Sakura House", { people: ["Dana"], how: "in_person", place: at("Sakura House") })], things: [["The whole evening", "Went out late"], ["Did two loads of laundry", "Did the laundry"]] };
    expect((await read(text, evening)).titles).toEqual(["Dinner at Sakura House", "Did the laundry"]);
  });

  it("is still called after what somebody has who was not there", async () => {
    const text = `Baked a cake, and then an hour on the phone about Omar's boat, which leaks. ${REST}`;
    const boat = (title: string): Lined => ({ entries: [form(title)], named: { people: ["Omar"] }, how: { Omar: "only named" }, things: [["Baked a cake", title]] });
    expect((await read(text, boat("Cake and Omar's boat"))).titles).toEqual(["Cake and Omar's boat"]);
    expect((await read(text, boat("Cake and Omar"))).titles).toEqual(["Cake"]);
  });

  it("is called what says most, and has everything once", async () => {
    const text = `Signed the papers with Dana at noon. Then the whole evening at Sakura House with Dana and an eel. ${REST}`;
    const two: Lined = {
      entries: [form("Evening at Sakura House", { people: ["Dana"], how: "in_person", place: at("Sakura House") }), form("Signed the papers", { people: ["Dana"], how: "in_person" })],
      things: [["Signed the papers with Dana", "Paperwork"], ["Then the whole evening", "Went to Sakura"]],
    };
    expect((await read(text, two)).titles).toEqual(["Signed the papers", "Evening at Sakura House"]);
    const { titles, links } = await read(text, { ...two, same: { 2: 1 } });
    // The reading begins with what matters most.
    expect(titles).toEqual(["Evening at Sakura House"]);
    expect(links).toEqual([["with Dana Whitfield in_person", "at Sakura House"]]);
  });

  it("does not mix up a call with what you did besides", async () => {
    const text = "Omar called from the airport and went on the whole time about his seat. While he did I cleaned out the hall closet, which I have put off since the spring, and I found my other glove and a key that fits nothing at all. It is a good closet now. I may show it to people when they come over.";
    const closet: Lined = { entries: [form("Call from Omar", { people: ["Omar"], how: "call" })], named: { people: ["Omar"] }, how: { Omar: "call" }, things: [["Omar called from the airport", "Call from Omar"], ["I cleaned out the hall closet", "Cleaned out the hall closet"]], same: { 2: 1 } };
    const { titles, links } = await read(text, closet);
    expect(titles).toEqual(["Call from Omar", "Cleaned out the hall closet"]);
    expect(links).toEqual([["with Omar call"], []]);
  });

  it("goes by the entry that everything in a part of it is from", async () => {
    // The reading has the sandwiches with the hike, and knows nothing of a lunch.
    const text = "Up at five for the ridge trail, and Dana was already in the car with the good coffee. It was the first clear day in a month and we did not meet anybody. Turkey sandwiches at the lookout, with our legs hanging over. Then nine miles down on bad knees, and I was in bed by eight with ice on both of them.";
    const ridge: Lined = {
      entries: [form("Hiked the ridge trail with Dana", { people: ["Dana"], how: "in_person", ate: plain("Turkey sandwiches") })],
      things: [["Up at five for the ridge trail", "Hiked the ridge trail"], ["Turkey sandwiches at the lookout", "Lunch at the lookout"]],
    };
    const { titles, links } = await read(text, ridge);
    expect(titles).toEqual(["Hiked the ridge trail with Dana"]);
    expect(links).toEqual([["with Dana Whitfield in_person", "ate Turkey sandwiches"]]);
  });

  it("is one where the reading took two parts of it for the same", async () => {
    const text = "Bowled a two eleven tonight, my best since the shoulder, and Arne nearly dropped his beer when the last one went over. It is only the league and nobody is counting, but I am. We had onion rings after, the way they do them at Skyline, with the paprika. I drove home with the radio off just to think about it.";
    const lanes: Lined = { entries: [form("Bowling at Skyline", { people: ["Arne"], how: "in_person", place: at("Skyline"), ate: plain("Onion rings") })], things: [["Bowled a two eleven tonight", "Bowling in the league"], ["We had onion rings after", "Onion rings at Skyline"]] };
    const { titles, links } = await read(text, lanes);
    expect(titles).toEqual(["Bowling at Skyline"]);
    expect(links).toEqual([["with Arne in_person", "at Skyline", "ate Onion rings"]]);
  });

  it("is called what the reading calls it, which knows all of it", async () => {
    const text = "The shower went cold halfway through, so I turned it off and on again like everybody does. The boiler was out, it turned out, and there was a note about it on the notice board where nobody ever looks. So I washed my hair with the kettle, twice, and sat in front of the oven for a while after that.";
    const cold: Lined = { entries: [form("Boiler out at home")], things: [["The shower went cold", "Took a cold shower"], ["So I washed my hair", "Washed hair with the kettle"]], same: { 2: 1 } };
    expect((await read(text, cold)).titles).toEqual(["Boiler out at home"]);
    expect((await read(text, { ...cold, things: [["The shower went cold", "Stood in the bathroom"], ["So I washed my hair", "Washed hair with the kettle"]] })).titles).toEqual(["Boiler out at home"]);
    // What the reading has first is what mattered most.
    const baby = "I was on call, and at ten past three there was an emergency, nineteen minutes from the telephone to the baby. A girl, loud, and very cross about all of it. Home at six. Omar had left porridge on the stove with a note on the lid that said porridge. I slept until two and was no use to anyone after that.";
    const night: Lined = { entries: [form("Emergency at the hospital"), form("Home with Omar", { people: ["Omar"], how: "in_person" })], things: [["Home at six", "Home with Omar"], ["at ten past three there was an emergency", "Emergency in the night"]], same: { 2: 1 } };
    expect((await read(baby, night)).titles).toEqual(["Emergency at the hospital"]);
  });

  it("is read without the lists when nothing can be made of them, and waits when the model is away", async () => {
    const garbled = new AssistantProblem("Unreadable.", { invalid: true });
    const { titles, all, words } = await read(day, { ...lined, named: garbled, things: garbled });
    expect(titles).toEqual(["Dinner at Sakura House with Dana", "Finished Circe"]);
    expect(all).toEqual(["with Dana Whitfield in_person", "at Sakura House", "ate Eel liked", "read Circe finished"]);
    expect(words.join(" ")).toBe(day);
    for (const one of ["named", "things", "how", "found"]) await expect(read(day, { ...lined, [one]: new AssistantProblem("Away.", { away: true }) })).rejects.toThrow("Away.");
  });

  it("leaves out who and what was in an entry that is none of that day", async () => {
    const text = "Read ninety pages of Circe on the porch and let the phone ring. The tomatoes are done for this year, so I pulled them all out and swept up. Arne's going down to Arizona after New Year's, and he says Carol ought to come along. I said that somebody has to drive the bus. Early night, with the good blanket.";
    const { titles, all } = await read(text, {
      entries: [form("Reading Circe", { works: [work("Circe", "book")] }), form("Arne's trip to Arizona", { people: ["Arne", "Carol"], how: "in_person" })],
      things: [["Read ninety pages of Circe", "Reading Circe"]],
      when: { "this: Arne's trip": "later: Arne's going down to Arizona after New Year's", Arizona: "later" },
    });
    expect(titles).toEqual(["Reading Circe"]);
    expect(all).toEqual(["read Circe"]);
  });

  it("is not called after a memory once everybody in it is gone", async () => {
    const text = "Emptied the hall closet and found the program of our school play, with my name spelled wrong. Omar was the tree that year and he forgot his only line. Two bags are in the car now, and the shelf is clean, and I even wiped the inside of the door before I was too tired to go on with it.";
    const closet: Lined = {
      entries: [form("Emptied the hall closet"), form("School play with Omar", { people: ["Omar"], how: "in_person" })],
      named: { people: ["Omar"] },
      how: { Omar: "another day" },
      things: [["Emptied the hall closet", "Emptied the closet"], ["found the program of our school play", "Remembered the school play"]],
      when: { "Remembered the school play": "before: Omar was the tree that year" },
    };
    const { titles, all } = await read(text, closet);
    expect(titles).toEqual(["Emptied the hall closet"]);
    expect(all).toEqual([]);
    // Whoever was with you was there for something.
    const there = await read(text, { ...closet, how: { Omar: "together" } });
    expect(there.titles).toEqual(["Emptied the hall closet", "School play with Omar"]);
    expect(there.links).toEqual([[], ["with Omar in_person"]]);
  });

  it("keeps what you ate where the entry it was in is none", async () => {
    const text = "Hiked up to the falls with Dana before it got hot. We never made it to Lou's for lunch, the line was out of the door, so we had cherry pie from a gas station on the hood of the car. My knees are done. I watered the plants when I got home and then I slept for two hours with my boots on.";
    const hike: Lined = {
      entries: [form("Hike to the falls with Dana", { people: ["Dana"], how: "in_person" }), form("Lunch at Lou's", { place: at("Lou's"), ate: plain("Cherry pie") })],
      things: [["Hiked up to the falls", "Hiked to the falls"]],
      when: { "this: Lunch at Lou": "never: We never made it to Lou's", "at Lou": "never: We never made it to Lou's" },
    };
    const { titles, all } = await read(text, hike);
    expect(titles).toEqual(["Hike to the falls with Dana"]);
    expect(all).toEqual(["with Dana Whitfield in_person", "ate Cherry pie"]);
  });

  it("has seen to something that is for another day", async () => {
    const text = "I have two tickets for The National on the ninth of May. That took an hour and three tries, and my laptop is as old as my car. I baked bread after that and stood at the window until it was dark, and nobody called, and I did not mind it at all for once.";
    const called = async (title: string) => (await read(text, { entries: [form("A day"), form("A night")], things: [["I have two tickets", title], ["I baked bread after that", "Baked bread"]], when: { [title]: "later: I have two tickets for The National on the ninth of May" } })).titles;
    expect(await called("Purchased tickets for The National")).toEqual(["Purchased tickets for The National", "Baked bread"]);
    expect(await called("The National in May")).toEqual(["Baked bread"]);
  });

  it("does not become more entries than there is to tell", async () => {
    const text = "Coffee. Gym. Bank. Dentist. Lunch. Laundry. Dishes. Bills. And then I lay on the sofa and thought about how much of a day goes into things that nobody will ever ask about, and that I would not remember either if I did not write them down in here every night before bed.";
    const things = ["Coffee", "Gym", "Bank", "Dentist", "Lunch", "Laundry", "Dishes", "Bills"].map((one): [string, string] => [one, `${one} once more`]);
    const { titles, words } = await read(text, { things });
    expect(titles.length).toBeLessThanOrEqual(3);
    expect(words.join(" ")).toBe(text);
  });
});

describe("where a note is cut", () => {
  it("is found by words copied from it, also when a few of them are off", () => {
    const text = "Got up late. Then I painted the back door green, and Walt laughed.";
    expect(text.slice(whereSaid(text, "painted the back door") ?? 0)).toMatch(/^painted/);
    expect(text.slice(whereSaid(text, "I painted a back door green and") ?? 0)).toMatch(/^back door green/);
    expect(whereSaid(text, "went swimming in the lake")).toBeNull();
    // Two of its words are too few when it has five.
    expect(whereSaid(text, "swam in the green lake")).toBeNull();
    expect(whereSaid(text, "")).toBeNull();
  });

  it("is where a sentence begins, or where somebody goes on in the middle of one", () => {
    const text = "Got up late. This morning I painted the door. Ate soup.";
    expect(cutAt(text, cutsFor(text, [0, text.indexOf("painted")]))).toEqual(["Got up late.", "This morning I painted the door. Ate soup."]);
    const spoken = "so I had six lessons today one after the other and nobody had practiced not one of them and then I called the church about the hall and they had a Saturday in June and so I had eggs for dinner";
    const parts = cutAt(spoken, cutsFor(spoken, [0, spoken.indexOf("I called"), spoken.indexOf("I had eggs")]));
    expect(parts).toEqual(["so I had six lessons today one after the other and nobody had practiced not one of them", "and then I called the church about the hall and they had a Saturday in June", "and so I had eggs for dinner"]);
    expect(parts.join(" ")).toBe(spoken);
  });

  it("knows where a name stands, or the part of it that is there", () => {
    const text = "Mia's cake. The cake was gone by nine.";
    expect(placesOf(text, "cake")).toEqual([6, 16]);
    expect(placesOf(text, "Chocolate cake")).toEqual([6, 16]);
    expect(placesOf(text, "Mia Lund")).toEqual([0]);
    expect(placesOf(text, "Walt")).toEqual([]);
  });

  it("knows two headings for the same thing", () => {
    expect(isSameHeading("Signed the lease", "Celebrated the new lease")).toBe(true);
    expect(isSameHeading("Long day at work", "Work day")).toBe(false);
    expect(isSameHeading("Saw all six patients", "Finished all of Wolf Hall")).toBe(false);
    expect(headingOf("Dinner at Sakura House", ["Lunch with Dana", "Dinner with Omar", "Sakura House dinner"])).toBe(2);
    expect(headingOf("Dinner with Omar", ["Omar's dinner with Dana", "Dinner with Omar"])).toBe(1);
    expect(headingOf("Painted the door", ["Lunch with Dana"])).toBe(-1);
  });
});

describe("what a note only speaks of", () => {
  it("is not watched, read or played", async () => {
    expect(await both("Book club tonight, and four of the seven had read Circe.", { works: [work("Circe", "book")] })).toEqual([]);
    expect(await both("Had Dancing Queen in my head all day.", { works: [work("Dancing Queen", "song")] })).toEqual([]);
    expect(await both("Watched a twenty minute recap of Severance over breakfast.", { works: [work("Severance", "tv")] })).toEqual([]);
    expect(await both("Walt had Severance on again while I cooked.", { works: [work("Severance", "tv")] })).toEqual([]);
    expect(await both("The man across from me was watching Severance on the train.", { works: [work("Severance", "tv")] })).toEqual([]);
    expect(await both("My sister keeps telling me to watch Severance.", { works: [work("Severance", "tv")] })).toEqual([]);
    expect(await both("We saw the old one with the shark.", { works: [work("The old one with the shark")] })).toEqual([]);
    expect(await both("She was reading Circe on the train.", { works: [work("Circe", "book")] })).toEqual([]);
    expect(await both("Saw the Dune trailer at lunch.", { works: [work("Dune")] })).toEqual([]);
    expect(await both("Listened to a podcast about the Titanic.", { works: [work("Titanic podcast", "podcast")] })).toEqual([]);
    expect(await both("She kept telling me on the way home about Severance.", { works: [work("Severance", "tv")] })).toEqual([]);
    expect(await both("Everyone at the office is talking abt Severance.", { works: [work("Severance", "tv")] })).toEqual([]);
    expect(await both("Read nine pages abt Severance in the paper.", { works: [work("Severance", "tv")] })).toEqual([]);
    expect(await both("Walt was late, he's been watching Severance all week.", { works: [work("Severance", "tv")] })).toEqual([]);
    expect(await both("Found the old chess board in Dana's closet.", { works: [work("Chess", "game")] })).toEqual([]);
    // A team, and not a title.
    expect(await both("I was watching the Packers lose by three.", { works: [work("Packers", "tv")] })).toEqual([]);
  });

  it("is, once the note says that you did", async () => {
    expect(await both("Saw a clip from it at lunch and then watched Severance after all.", { works: [work("Severance", "tv")] })).toEqual(["watched Severance"]);
    expect(await both("Gave Circe one last chance.", { works: [work("Circe", "book")] })).toEqual(["read Circe"]);
    expect(await both("Walt recommended Severance. Watched it until two.", { works: [work("Severance", "tv")] })).toEqual(["watched Severance"]);
    expect(await both("Walt recommended it, so finally watched Severance.", { works: [work("Severance", "tv")] })).toEqual(["watched Severance"]);
    expect(await both("Then I read sixty pages of Circe on the porch.", { works: [work("Circe", "book")] })).toEqual(["read Circe"]);
    expect(await both("Four of us had seen the lake already, and then we watched one episode of Severance.", { works: [work("Severance", "tv")] })).toEqual(["watched Severance"]);
    expect(await both("They want to see the lake again, oh and tonight we watched Severance.", { works: [work("Severance", "tv")] })).toEqual(["watched Severance"]);
    expect(await both("Played two Catan games with the lights off.", { works: [work("Catan", "game")] })).toEqual(["played Catan"]);
    // Nobody writes the name of a game in capitals.
    expect(await both("Then we got canasta out, three rounds with Dana and I lost.", { people: ["Dana"], how: "in_person", works: [work("Canasta", "game")] })).toEqual(["with Dana Whitfield in_person", "played Canasta"]);
    expect(await both("Dana came by, and we played canasta and I lost.", { people: ["Dana"], how: "in_person", works: [work("Canasta", "game")] })).toEqual(["with Dana Whitfield in_person", "played Canasta"]);
  });

  it("goes by its whole name, in capitals", async () => {
    expect(await both("started a gentleman in moscow on the train.", { works: [work("a gentleman in moscow", "book")] })).toEqual(["read A Gentleman in Moscow started"]);
    expect(await both("Watched the Haunting of Hill House.", { works: [work("Haunting of Hill House", "tv")] })).toEqual(["watched The Haunting of Hill House"]);
    expect(await both("Watched the Dune movie.", { works: [work("Dune")] })).toEqual(["watched Dune"]);
  });

  it("is still told of, when it has no name", async () => {
    const entries = [form("Titanic podcast", { works: [work("Titanic podcast", "podcast")] }), form("Dinner with Dana", { people: ["Dana"], how: "in_person" })];
    expect((await read("Listened to a podcast about the Titanic. Dinner with Dana.", { entries })).titles).toEqual(["Titanic podcast", "Dinner with Dana"]);
    expect((await read("Dana told me about Severance. Dinner with Dana.", { entries: [form("Severance", { works: [work("Severance", "tv")] }), entries[1]!] })).titles).toEqual(["Dinner with Dana"]);
  });

  it("is nobody who was there", async () => {
    const people = async (sentence: string, ...names: string[]) => linksOf(sentence, { people: names, how: "in_person" });
    expect(await people("We buried Uncle Leo today, in the rain.", "Uncle Leo")).toEqual([]);
    expect(await people("Went to the funeral for Walt today.", "Walt")).toEqual([]);
    expect(await people("Carol was asleep when I got in.", "Carol")).toEqual([]);
    expect(await people("Walt has the flu.", "Walt")).toEqual([]);
    expect(await people("Walt says the soup place is closed.", "Walt")).toEqual([]);
    // Nobody is called Baker here, and Timmy is when he is little.
    expect(await linksOf("Joan Baker fell asleep on the bus.", {})).toEqual([]);
    expect(await linksOf("Little Timmy fell asleep on the bus.", {})).toEqual(["with Timmy in_person"]);
    // Without a name there is nobody to look up, however long the note is.
    expect(await both("The twins were loud all day, says my boss.", { people: ["Twins", "My boss"], how: "in_person" })).toEqual([]);
    expect(await both("a nurse came by twice and the boiler man never did", { people: ["nurse", "boiler man"], how: "in_person" })).toEqual([]);
  });

  it("is somebody who was, once the note says so", async () => {
    const people = async (sentence: string, ...names: string[]) => both(sentence, { people: names, how: "in_person" });
    expect(await people("Walt says come over, so we did.", "Walt")).toEqual(["with Walt in_person"]);
    expect(await people("We heard Isla's orchestra play in the gym.", "Isla")).toEqual(["with Isla in_person"]);
  });

  it("is nowhere you were", async () => {
    const place = async (sentence: string, name: string) => both(sentence, { place: at(name) });
    expect(await place("Called Saint Mark's about the hall for June.", "Saint Mark's")).toEqual([]);
    expect(await place("shoveled the driveway twice, then salted it", "driveway")).toEqual([]);
    expect(await place("Parked at the Petro outside York.", "Petro outside York")).toEqual(["at Petro"]);
    expect(await place("The cake was from Dinkel's.", "Dinkel's")).toEqual([]);
    expect(await linksOf(`There was glass all over Clark Street. ${REST}`, { place: at("Clark Street") })).toEqual([]);
  });

  it("is nothing on your plate", async () => {
    const ate = async (sentence: string, ...dishes: string[]) => both(sentence, { ate: plain(...dishes) });
    expect(await ate("She had the duck and I had the trout.", "Duck", "Trout")).toEqual(["ate Trout"]);
    expect(await ate("Walt gave me tomatoes from his garden.", "Tomatoes")).toEqual([]);
    expect(await ate("Lunch was tomatoes from our garden, with salt.", "Tomatoes")).toEqual(["ate Tomatoes"]);
    expect(await ate("I made her soup and drove it over.", "Soup")).toEqual([]);
    expect(await ate("Brought Walt soup.", "Soup")).toEqual([]);
    expect(await ate("They told us about the ramen there.", "Ramen")).toEqual([]);
    expect(await ate("Somebody else's sandwich was in my bag.", "Sandwich")).toEqual([]);
    expect(await ate("Her cracker fell on the floor.", "Cracker")).toEqual([]);
    expect(await ate("We picked apples until four.", "Apples")).toEqual([]);
    expect(await ate("Walt gave me a little jar of some honey.", "Honey")).toEqual([]);
    expect(await ate("Went to that burger joint again.", "Burger")).toEqual([]);
    expect(await ate("Her lasagna was amazing.", "Lasagna")).toEqual(["ate Lasagna loved"]);
    expect(await ate("Walt sent back his chowder.", "Chowder")).toEqual([]);
    expect(await ate("I was craving tacos the whole way.", "Tacos")).toEqual([]);
    expect(await ate("Grandma did her pot roast.", "Pot roast")).toEqual(["ate Pot roast"]);
    expect(await ate("Chili night at work, and the pineapple one was good.", "Chili", "Pineapple")).toEqual(["ate Chili"]);
    // A long note may speak of a dish first and have it later on.
    expect(await linksOf(`They told us about the ramen there. So I had ramen. ${REST}`, { ate: plain("Ramen") })).toEqual(["ate Ramen"]);
    expect(await ate("Mom made her lasagna.", "Lasagna")).toEqual(["with Mom in_person", "ate Lasagna"]);
    expect(await ate("Ate an entire sleeve of crackers and a sad little salad.", "Entire sleeve of crackers", "Sad little salad")).toEqual(["ate Crackers", "ate Salad"]);
    expect(await ate("Had two bowls of it, and deep dish for dinner.", "Two bowls", "Deep dish")).toEqual(["ate Deep dish"]);
    expect(await ate("The dog gets a quarter cup twice a day now.", "Quarter cup twice a day")).toEqual([]);
    expect(await ate("Everybody was telling me the whole way home about the ramen.", "Ramen")).toEqual([]);
    expect(await both("Had a glass of their own wine at noon.", { drank: plain("Wine") })).toEqual(["drank Wine"]);
    expect(await both("The man at the counter had his wine in a mug.", { drank: plain("Wine") })).toEqual([]);
  });
});

describe("somebody or something that a long note only names", () => {
  /** What comes of what only the lists have, when the model says it was that day, going by the sentence it is in. */
  const named = async (sentence: string, some: Partial<Named>, more: Lined = {}) => (await read(`${sentence} ${REST}`, { named: some, ...more })).all;

  it("is on your plate or on the screen once it is sure that it was that day", async () => {
    for (const when of ["never", "before", "later"]) expect(await named("Found peas from 2021 in the freezer.", { food: ["peas"] }, { when: { Peas: when } })).toEqual([]);
    expect(await named("Had peas with butter for lunch.", { food: ["peas"] })).toEqual(["ate Peas"]);
    expect(await named("Soup for dinner was what the sign promised.", { food: ["soup"] }, { when: { Soup: "never: what the sign promised" } })).toEqual([]);
    // Who talks into a phone goes on to the next thing in the middle of a sentence.
    expect(await named("Walt told us about his boat and the price of it and the place where he keeps it in the winter and then there was soup for dinner and I was glad of it and we went home late.", { food: ["soup"] })).toEqual(["ate Soup"]);
    expect(await named("The peas were great.", { food: ["peas"] })).toEqual(["ate Peas liked"]);
    expect(await named("Cole picked Alien out of the box.", { films: ["Alien"] }, { when: { Alien: "never" } })).toEqual([]);
    expect(await named("Cole picked Alien and we watched it twice.", { films: ["Alien"] })).toEqual(["watched Alien"]);
    expect(await named("Listened to Hardcore History the whole way.", { music: ["Hardcore History"] })).toEqual(["listened Hardcore History"]);
  });

  it("takes more than a yes", async () => {
    // The stand-in model says of all of these that it was that day.
    expect(await named("Found peas from 2021 in the freezer.", { food: ["peas"] })).toEqual([]);
    expect(await named("Taught plate tectonics with graham crackers and frosting.", { food: ["graham crackers", "frosting"] })).toEqual([]);
    expect(await named("Did water aerobics with a lot of old ladies.", { drinks: ["water"] })).toEqual([]);
    expect(await named("Had six coffees and found the old peas in the freezer.", { food: ["peas"], drinks: ["coffees"] })).toEqual(["drank Coffees"]);
    expect(await named("It moved me even more than Bewilderment.", { books: ["Bewilderment"] })).toEqual([]);
    expect(await named("The kids sang something from The Lion King at the bus stop tonight.", { films: ["The Lion King"] })).toEqual([]);
    // Once the name stands there whole, a part of it says nothing.
    expect(await named("Dropped my water bottle off the bridge, and then we had our feet in the water.", { drinks: ["water bottle"] })).toEqual([]);
    expect(await named("Turkey sandwich. Then back to the lab.", { food: ["Turkey sandwich"] })).toEqual(["ate Turkey sandwich"]);
    expect(await named("Turkey sandwich, then back to the lab.", { food: ["Turkey sandwich"] })).toEqual(["ate Turkey sandwich"]);
    expect(await named("They came over for canasta and we played until three.", { games: ["canasta"] })).toEqual(["played Canasta"]);
    expect(await named("Omar knew the music of Severance after a second, and he has never even seen it.", { films: ["Severance"] })).toEqual([]);
    expect(await named("Asked the doctor whether he could still play canasta. Then we lost the car keys.", { games: ["canasta"] })).toEqual([]);
    // Nothing but the dish, next in the day.
    expect(await named("Church at nine, then chicken stew and rice, then I slept.", { food: ["chicken stew", "rice"] })).toEqual(["ate Chicken stew", "ate Rice"]);
    expect(await named("Church at nine, then we talked about rice.", { food: ["rice"] })).toEqual([]);
  });

  it("is what the lists say it is, when the reading has it for something else", async () => {
    const evening = (what: Form["works"][number]["what"], name = "Mario Kart") => ({ entries: [form("Evening with Omar", { people: ["Omar"], how: "in_person", works: [work(name, what)] })] });
    const text = `Then Omar beat me at Mario Kart, twice, and I made him do the dishes. ${REST}`;
    expect((await read(text, { ...evening("movie"), named: { people: ["Omar"], games: ["Mario Kart"] } })).all).toEqual(["with Omar in_person", "played Mario Kart"]);
    // On both lists, the words before it settle it.
    expect((await read(text, { ...evening("movie"), named: { people: ["Omar"], films: ["Mario Kart"], games: ["Mario Kart"] } })).all).toEqual(["with Omar in_person", "played Mario Kart"]);
    expect((await read(`Then we watched Clue with Omar, twice. ${REST}`, { ...evening("movie", "Clue"), named: { people: ["Omar"], films: ["Clue"], games: ["Clue"] } })).all).toEqual(["with Omar in_person", "watched Clue"]);
    expect((await read(`Then we heard Wicked with Omar on the train. ${REST}`, { ...evening("book", "Wicked"), named: { people: ["Omar"], music: ["Wicked"] } })).all).toEqual(["with Omar in_person", "listened Wicked"]);
    // On two lists, and nothing before it says which: the reading knows best.
    expect((await read(`Then we heard Wicked with Omar on the train. ${REST}`, { ...evening("album", "Wicked"), named: { people: ["Omar"], films: ["Wicked"], books: ["Wicked"] } })).all).toEqual(["with Omar in_person", "listened Wicked"]);
    // A musical is on the list of music, and was watched.
    expect((await read(`Then we saw Wicked with Omar downtown. ${REST}`, { ...evening("movie", "Wicked"), named: { people: ["Omar"], music: ["Wicked"] } })).all).toEqual(["with Omar in_person", "watched Wicked"]);
    // Once is enough.
    const twice = await read(text, { entries: [form("Evening with Omar", { people: ["Omar"], how: "in_person", works: [work("Mario Kart", "movie"), work("Mario Kart", "game")] })], named: { people: ["Omar"], games: ["Mario Kart"] } });
    expect(twice.all).toEqual(["with Omar in_person", "played Mario Kart"]);
    expect(twice.asked.filter(({ text: one }) => one.includes("The writer played Mario Kart.")).map(({ text: one }) => one.split("The writer played Mario Kart.").length - 1)).toEqual([1]);
  });

  it("is no place, when it is a game or a play", async () => {
    expect((await read(`Lost at Wingspan again, by nine points. ${REST}`, { entries: [form("Lost at Wingspan", { place: at("Wingspan") })], named: { games: ["Wingspan"] } })).all).toEqual(["played Wingspan"]);
    expect(await named("Omar was the mayor in The Music Man tonight.", { people: ["Omar"], places: ["The Music Man"], music: ["The Music Man"] })).toEqual(["with Omar in_person"]);
    expect(await named("We clapped for The Music Man until our hands hurt.", { places: ["The Music Man"], music: ["The Music Man"] })).toEqual([]);
    // Unless there is one that is called that.
    expect((await read(`Lunch at Wingspan again, soup and bread. ${REST}`, { entries: [form("Lunch at Wingspan", { place: at("Wingspan") })], named: { places: ["Wingspan"], games: ["Wingspan"] } })).all).toEqual(["at Wingspan"]);
  });

  it("is no place either when the reading got its name wrong", async () => {
    expect(await linksOf(`Lunch was chapo madondo behind the library. ${REST}`, { place: at("Chapol Madondo") })).toEqual([]);
    expect(await linksOf(`lunch was at bettys pies behind the library. ${REST}`.toLowerCase(), { place: at("Betty's Pies") })).toEqual(["at Betty's Pies"]);
    expect(await linksOf(`Lunch was at Betty's Pies behind the library. ${REST}`, { place: at("Bettys Pies") })).toEqual(["at Bettys Pies"]);
  });

  it("is a title or a dish or somebody, and not two of them", async () => {
    expect(await named("Read Butter until the bus came, and then had butter on toast.", { food: ["Butter"], books: ["Butter"] })).toEqual(["read Butter"]);
    expect(await named("Noor played for us after dinner.", { people: ["Noor"], music: ["Noor"] })).toEqual(["with Noor in_person"]);
    expect(await named("We heard Isla's orchestra play in the gym.", { people: ["Isla"], music: ["Isla's orchestra"] })).toEqual(["with Isla in_person"]);
    expect(await named("Watched one of those videos where they clean rugs.", { films: ["one of those videos"] })).toEqual([]);
    // Milo's tooth is nothing to watch, whatever the reading makes of it.
    expect((await read(`Milo lost a tooth, the front one. ${REST}`, { entries: [form("Milo's tooth", { works: [work("Milo", "other")] })], named: { people: ["Milo"] } })).all).toEqual(["with Milo in_person"]);
  });

  it("goes by the name that the note has for them", async () => {
    expect(await named("Pastor Jim came by with the keys.", { people: ["Jim"] })).toEqual(["with Pastor Jim in_person"]);
    expect(await named("Pastor Jim came by with the keys. Jim never stays long.", { people: ["Jim"] })).toEqual(["with Jim in_person"]);
    expect(await named("Professor Dana came by with the keys.", { people: ["Dana"] })).toEqual(["with Dana Whitfield in_person"]);
    expect(await named("Got falafel after n talked for an hour.", { people: ["n"] })).toEqual([]);
    expect(await named("hans came by with the ladder.", { people: ["hans"] })).toEqual(["with Hans in_person"]);
    expect(await named("Omar came by and I showed him the shelf.", { people: ["I", "me", "Omar"] })).toEqual(["with Omar in_person"]);
    expect((await read(`omar came by and we showed him the shelf, and he told us and me what it was worth. ${REST}`.toLowerCase(), { named: { people: ["we", "us", "me", "omar"] } })).all).toEqual(["with Omar in_person"]);
  });

  it("is where a heading has you, when no list does", async () => {
    const went = async (sentence: string, title: string, some: Partial<Named> = {}) => (await read(`${sentence} ${REST}`, { named: some, things: [[sentence.split(" ").slice(0, 4).join(" "), title]] })).all;
    expect(await went("then i went to king soopers for eggs.", "Went to King Soopers")).toEqual(["at King Soopers"]);
    expect(await went("then i went to king soopers for eggs.", "Went to King Soopers", { places: ["king soopers"] })).toEqual(["at King Soopers"]);
    // The heading may say more than the note does, or mean somebody.
    expect(await went("then i went shopping for eggs.", "Went to King Soopers")).toEqual([]);
    expect(await went("then i talked to omar for an hour.", "Talked to Omar", { people: ["omar"] })).toEqual(["with Omar in_person"]);
  });

  it("was at work there, or on a stage", async () => {
    expect(await named("The chef, Kenji, talked to every table.", { people: ["Kenji"] })).toEqual([]);
    expect(await named("Kenji, the chef, talked to every table.", { people: ["Kenji"] })).toEqual([]);
    expect(await named("Our waiter Marco told us to skip the soup.", { people: ["Marco"] })).toEqual([]);
    expect(await named("Joan Baker was ten feet away from us the whole time.", { people: ["Joan Baker"] })).toEqual([]);
    expect(await named("Joan Baker sat ten feet away from the stage with us.", { people: ["Joan Baker"] })).toEqual(["with Joan Baker in_person"]);
  });

  it("was in the film, or wrote the book", async () => {
    // The stand-in model has all of them with you.
    const film = async (sentence: string) => named(`Saw Alien at last. ${sentence}`, { people: ["Joan Baker"], films: ["Alien"] });
    for (const sentence of ["Joan Baker acted well, but the ending dragged on.", "Joan Baker's performance was the best thing in it.", "Joan Baker was really the star of it.", "The last speech was played by Joan Baker, of all people.", "Joan Baker directed it when she was thirty."]) expect(await film(sentence)).toEqual(["watched Alien"]);
    expect(await film("Joan Baker fell asleep on my shoulder.")).toEqual(["with Joan Baker in_person", "watched Alien"]);
    // Somebody in your log may well have been in a play, and whoever the reading has there was there.
    expect(await named("Dana Whitfield acted well, and the whole row stood up.", { people: ["Dana Whitfield"] })).toEqual(["with Dana Whitfield in_person"]);
    expect(await linksOf(`Joan Baker acted well, and the whole row stood up. ${REST}`, { people: ["Joan Baker"], how: "in_person" }, { named: { people: ["Joan Baker"] } })).toEqual(["with Joan Baker in_person"]);
  });

  it("is known by what kind of thing it is", async () => {
    const medium = async (sentence: string, some: Partial<Named>) => (await read(`${sentence} ${REST}`, { named: some })).parts[0]?.links[0]?.medium;
    expect(await medium("Watched two episodes of Severance.", { films: ["Severance"] })).toBe("tv");
    expect(await medium("Watched Alien, a movie I have seen before.", { films: ["Alien"] })).toBe("movie");
    expect(await medium("Listened to an episode of Hardcore History.", { music: ["Hardcore History"] })).toBe("podcast");
    expect(await medium("Played Catan and lost.", { games: ["Catan"] })).toBe("game");
    expect(await medium("Listened to a song called Blue.", { music: ["Blue"] })).toBe("song");
    expect(await medium("Listened to Blue.", { music: ["Blue"] })).toBe("album");
  });

  it("is not whoever a thing or a restaurant is called after", async () => {
    expect(await named("Dinner at Percy's, soup and bread.", { people: ["Percy"], places: ["Percy's"] })).toEqual(["at Percy's"]);
    expect(await named("priyas biryani is still the best, i had two plates", { people: ["priyas"], food: ["biryani"] })).toEqual(["ate Biryani loved"]);
    expect(await named("Priya's biryani is still the best, I had two plates.", { people: ["Priya"], food: ["biryani"] })).toEqual(["ate Biryani loved"]);
    expect((await read(`priyas biryani is still the best, i had two plates. ${REST}`.toLowerCase(), { named: { people: ["priyas"], food: ["biryani"] } })).all).toEqual(["ate Biryani loved"]);
    expect(await named("callums knee went again so we sat down", { people: ["callums"] })).toEqual(["with Callum in_person"]);
    expect(await named("Read The Goldfinch until noon.", { people: ["The Goldfinch"], books: ["The Goldfinch"] })).toEqual(["read The Goldfinch"]);
  });

  it("is nowhere you were when somebody else is there, or it is only what sort of place it was", async () => {
    expect(await named("Teresa from Omaha brought pie.", { places: ["Omaha"] })).toEqual([]);
    expect(await named("Swept the back porch again.", { places: ["the back porch"] })).toEqual([]);
    expect((await read(`lunch at copper kettle cafe, just me and a book. ${REST}`.toLowerCase(), { named: { places: ["copper kettle cafe"] } })).all).toEqual(["at Copper Kettle Cafe"]);
    expect(await named("Got us a room in Leith for August.", { places: ["Leith"] })).toEqual([]);
    expect(await named("I have gone past the sign for Palo Duro Canyon my whole life.", { places: ["Palo Duro Canyon"] })).toEqual([]);
    expect(await named("Walked past the Copper Kettle and then sat down in it after all, at the Copper Kettle, for an hour.", { places: ["Copper Kettle"] })).toEqual(["at Copper Kettle"]);
  });

  it("is a town only where that is not part of another name", async () => {
    expect(await named("The three of us went to Lakes 10 and saw a film.", { places: ["Lakes 10"] })).toEqual(["at Lakes 10"]);
    expect(await named("Flew to Denver and ate at the Denver Biscuit Company.", { places: ["Denver Biscuit Company"] })).toEqual(["at Denver Biscuit Company", "at Denver town"]);
  });

  it("is of that day where the words around it say so, whatever the model makes of them", async () => {
    // Before something else of that day.
    const place = async (sentence: string, name: string, when: string) => named(sentence, { places: [name] }, { when: { [name]: `${when}: ${sentence}` } });
    expect(await place("I had been to Betty's Pies first.", "Betty's Pies", "before")).toEqual(["at Betty's Pies"]);
    expect(await place("I had been to Betty's Pies when I was nine.", "Betty's Pies", "before")).toEqual([]);
    const drop = "Noor dropped the twins off at seven this morning, and I thought of when she was that small.";
    expect(await named(drop, { people: ["Noor"] }, { when: { Noor: `before: ${drop}` } })).toEqual(["with Noor in_person"]);
    expect(await named("Noor dropped the twins off, the way she used to.", { people: ["Noor"] }, { when: { Noor: "before: the way she used to" } })).toEqual([]);
  });

  it("is not of that day where nothing came of it", async () => {
    expect(await named("We were going to see Alien, and then the car died.", { films: ["Alien"] })).toEqual([]);
    expect(await named("We were going to stay in but then we watched Alien.", { films: ["Alien"] })).toEqual(["watched Alien"]);
    expect(await linksOf(`We were going to see Alien, and then the car died. ${REST}`, { works: [work("Alien")] })).toEqual([]);
    expect(await linksOf(`We were going to stay in but then we watched Alien. ${REST}`, { works: [work("Alien")] })).toEqual(["watched Alien"]);
    expect(await linksOf(`My cousins wanted to show Alien on the wall, but the projector gave up. ${REST}`, { works: [work("Alien")] })).toEqual([]);
    expect(await linksOf(`My cousins wanted to show Alien on the wall, and we all sat on the floor. ${REST}`, { works: [work("Alien")] })).toEqual(["watched Alien"]);
    expect(await linksOf(`Asked the doctor whether he could still play Catan with that wrist. ${REST}`, { works: [work("Catan", "game")] })).toEqual([]);
    // Of no call in particular, unless there was one.
    expect(await named("Omar brings up the boat every time we talk.", { people: ["Omar"] }, { how: { Omar: "call" } })).toEqual([]);
    expect(await named("Omar called today, and every time it is the boat.", { people: ["Omar"] }, { how: { Omar: "call" } })).toEqual(["with Omar call"]);
    expect(await named("Three bags that can go to Goodwill now.", { places: ["Goodwill"] })).toEqual([]);
    expect(await named("Took three bags to Goodwill.", { places: ["Goodwill"] })).toEqual(["at Goodwill"]);
    expect(await named("Missed Noor's birthday at the lake tonight.", { people: ["Noor"] })).toEqual([]);
    expect(await named("Noor is flying in just for it.", { people: ["Noor"] }, { when: { Noor: "never: Noor is flying in just for it" } })).toEqual([]);
    expect(await named("Booked the cabin for next weekend, Noor and the rest of us.", { people: ["Noor"] })).toEqual([]);
    for (const words of ["Looked at shoes", "shoes for Noor's wedding"]) expect(await named("Looked at shoes for Noor's wedding in January.", { people: ["Noor"] }, { when: { Noor: `today: ${words}` } })).toEqual([]);
    expect(await named("Remembered this morning how Noor laughed.", { people: ["Noor"] }, { when: { Noor: "before: Remembered this morning how Noor laughed" } })).toEqual([]);
    expect(await linksOf(`She ordered the crispy skin duck. ${REST}`, { ate: plain("Duck") }, { when: { Duck: "never: She ordered the crispy skin duck" } })).toEqual([]);
  });

  it("is not counted twice when the reading has it by a longer name", async () => {
    const { all } = await read(`Dinner with Dana Whitfield, and Dana paid. ${REST}`, { entries: [form("Dinner", { people: ["Dana Whitfield"], how: "in_person" })], named: { people: ["Dana Whitfield", "Dana"] } });
    expect(all).toEqual(["with Dana Whitfield in_person"]);
  });
});

describe("somebody whom a short note names in passing", () => {
  const passing = (sentence: string, people: string[], how: Lined["how"] = {}, some: Partial<Form> = {}) => linksOf(sentence, some, { named: { people }, how });

  it("was there when that is how you had to do with them", async () => {
    expect(await passing("noodles after class, then the bus home w tam in the rain", ["tam"])).toEqual(["with Tam in_person"]);
    expect(await passing("Dinner at Dana's. Walt was asleep on the coats by nine.", ["Dana", "Walt"], {}, { people: ["Dana"], how: "in_person" })).toEqual(["with Dana Whitfield in_person", "with Walt in_person"]);
    // Whatever the answer makes of Theo, the two of you did it.
    expect(await passing("Theo and I painted the shed.", ["Theo"], { Theo: "apart" })).toEqual(["with Theo in_person"]);
    expect(await passing("library since 8, me tam and ines", ["tam", "ines"], { Tam: "only named", Ines: "apart" })).toEqual(["with Tam in_person", "with Ines in_person"]);
  });

  it("was not, when they did something without you or only come up", async () => {
    for (const how of ["apart", "only named", "another day", null] as const) expect(await passing("Painted the shed. Walt still has my good ladder.", ["Walt"], { Walt: how })).toEqual([]);
    expect(await passing("Painted the shed. Walt still has my good ladder.", ["Walt"], new AssistantProblem("Nothing to be made of it.", { invalid: true }))).toEqual([]);
  });

  it("is somebody you talked to only where the note says so", async () => {
    expect(await passing("Worked late. Priya texted me a picture of the harbor.", ["Priya"], { Priya: "message" })).toEqual(["with Priya message"]);
    expect(await passing("Rain all day, called Grandma from the porch.", ["Grandma"], { Grandma: "call" })).toEqual(["with Grandma Jo call"]);
    expect(await passing("Us for Noa: a paint set. Us for Eli: a wooden train.", ["Noa", "Eli"], { Noa: "message", Eli: "call" })).toEqual([]);
    expect(await passing("ximena keeps texting me pics of her lunch", ["ximena"], { Ximena: "message" })).toEqual(["with Ximena message"]);
  });

  it("is an entry when the reading has nothing else to link", async () => {
    const { parts } = await read("Last night at the bar for Tess after six years. She cried.", { entries: [form("Today")], named: { people: ["Tess"] } });
    expect(parts).toMatchObject([{ words: "Last night at the bar for Tess after six years. She cried.", links: [{ role: "with", name: "Tess" }] }]);
    expect((await read("Long day. My back hurts.", { entries: [form("Today")], named: { people: [] } })).parts).toEqual([]);
  });

  it("goes with the part of the note that names them", async () => {
    const { links } = await read("Lunch with Dana at the harbor. Then watched Dune, and Theo talked all the way through it.", {
      entries: [form("Lunch with Dana", { people: ["Dana"], how: "in_person" }), form("Watched Dune", { works: [work("Dune")] })],
      named: { people: ["Dana", "Theo"] },
    });
    expect(links).toEqual([["with Dana Whitfield in_person"], ["watched Dune", "with Theo in_person"]]);
  });

  it("is nobody who acts in the film, cooked your dinner or is called after a place", async () => {
    expect(await passing("Watched Paddington. Hugh Grant was in it and steals every scene.", ["Hugh Grant"], {}, { works: [work("Paddington")] })).toEqual(["watched Paddington"]);
    // Whoever is in your log may well have been in a play.
    expect(await passing("Watched Paddington. Dana was in it and steals every scene.", ["Dana"], {}, { works: [work("Paddington")] })).toEqual(["watched Paddington", "with Dana Whitfield in_person"]);
    expect(await passing("Great seats at the counter. The chef, Kenji, talked to everyone.", ["Kenji"])).toEqual([]);
    expect(await passing("Pancakes at Percy's.", ["Percy"], { Percy: "a business" }, { place: at("Percy's"), ate: plain("Pancakes") })).toEqual(["at Percy's", "ate Pancakes"]);
    // Whoever has you over is there, and only the model can tell their home from a restaurant.
    expect(await passing("potluck at zeynep's, three pies", ["zeynep"], {}, { place: at("zeynep's"), ate: plain("Pies") })).toEqual(expect.arrayContaining(["with Zeynep in_person", "ate Pies"]));
  });

  it("is asked about in words that also know pets and restaurants, which a long note has sorted out by then", async () => {
    const said = async (text: string) => (await read(text, { named: { people: ["Walt"] } })).asked.find(({ shape }) => shape === "company")?.instructions ?? "";
    expect(await said("Rain all day. Walt was late.")).toMatch(/a pet: .*\n.*a business: /);
    expect(await said(`Rain all day. Walt was late. ${REST}`)).not.toMatch(/a pet|a business/);
    expect(await said(`Rain all day. Walt was late. ${REST}`)).toContain("or something is called after them");
  });

  it("is no pet, whether the words or the answer say so", async () => {
    expect(await passing("Miso the cat came and sat on my keyboard.", ["Miso"])).toEqual([]);
    expect(await passing("Pepper slept on my feet all afternoon.", ["Pepper"], { Pepper: "a pet" })).toEqual([]);
    expect(await passing("Walked the dog with Theo.", ["Theo"])).toEqual(["with Theo in_person"]);
  });


  it("goes by their name, and not by what is theirs", async () => {
    const bday = (sentence: string, title: string, name: string) => read(sentence, { entries: [form(title, { ate: plain("Cake") })], named: { people: [name] } }).then(({ all }) => all);
    expect(await bday("ollies 4th bday. cake, meltdown, home by six", "Ollie's 4th birthday", "ollies")).toEqual(["ate Cake", "with Ollie in_person"]);
    // Nothing says that it is not Jules.
    expect(await bday("cake w jules after work", "Cake with Jules", "jules")).toEqual(["ate Cake", "with Jules in_person"]);
    expect(await bday("Ollie's 4th bday, cake. Jules's cake, really.", "Jules's cake", "Jules")).toEqual(["ate Cake", "with Jules in_person"]);
    // A note that writes "mom's" would write "jule's" too, whatever the reading calls it.
    expect(await bday("mom's cake w jules after work", "Jule's cake", "jules")).toEqual(["ate Cake", "with Jules in_person"]);
    // Whoever does something is called that, whatever their name ends in. "Callums knee" does nothing by itself.
    expect(await bday("mags chewed me out over the cake", "Cake at work", "mags")).toEqual(["ate Cake", "with Mags in_person"]);
    expect(await bday("callums knee went again, cake helped", "Cake", "callums")).toEqual(["ate Cake", "with Callum in_person"]);
  });

  it("waits when the model is away, and is read without when nothing can be made of the list", async () => {
    await expect(passing("The bus home w tam.", ["tam"], new AssistantProblem("Not there.", { away: true }))).rejects.toThrow("Not there.");
    const { all, shapes } = await read("Soup with Dana, and Walt was late.", { entries: [form("Soup with Dana", { people: ["Dana"], how: "in_person", ate: plain("Soup") })], named: new AssistantProblem("Nothing to be made of it.", { invalid: true }) });
    expect(all).toEqual(["with Dana Whitfield in_person", "ate Soup"]);
    expect(shapes).not.toContain("company");
  });
});

describe("a pet", () => {
  it("is known by what is said around its name", () => {
    const pets: [string, string][] = [
      ["Biscuit", "her cat biscuit sat in the mashed potatoes"],
      ["Olive", "Her cat called Olive hid under the couch"],
      ["Pickle", "met sofia and her puppy pickle"],
      ["Miso", "Miso the cat came & sat on me"],
      ["Pepper", "Pepper, our old dog, slept all day"],
      ["Murphy", "Took Murphy to the vet because he ate half a glue stick"],
      ["Bruno", "took bruno to the dog park"],
      ["Biscuit", "Biscuit had surgery at the vet today, Nina drove us both home"],
      ["Pepper", "Walked Pepper round the pond twice"],
      ["Gravy", "gravy brought a live mouse in thru the window"],
      ["Biscuit", "Biscuit barked all night"],
      ["Ziggy", "Fixed Ziggy's leash"],
    ];
    for (const [name, text] of pets) expect([text, isPet(name, text)]).toEqual([text, true]);
  });

  it("is nobody who only stands next to one, or does what a pet would", () => {
    const people: [string, string][] = [
      ["Theo", "Walked the dog with Theo"],
      ["Theo", "had a hot dog Theo made"],
      ["Theo", "Theo drove us to the vet"],
      ["Theo", "Went with Theo to the vet"],
      ["Theo", "Walked the dog, Theo came along"],
      ["Dana", "Dana the dog walker came by"],
      ["Dana", "Dana, my old friend, called"],
      ["Dana", "Fed Dana's cat"],
      ["Ana", "Ana, her cat and I"],
      ["Ana", "Ana, her dog, both kids and a cake"],
      ["Sofia", "met sofia and her puppy pickle"],
      ["Nina", "Biscuit had surgery at the vet today, Nina drove us both home"],
      ["Grace", "Walked Grace to school"],
      ["Mia", "walked Mia around campus"],
      ["Omar", "Omar brought us a live lobster dinner"],
      ["Priya", "Priya brought a cake"],
      ["Joe", "Joe's tail light is out"],
    ];
    for (const [name, text] of people) expect([text, isPet(name, text)]).toEqual([text, false]);
  });
});

describe("what others did, and where they were", () => {
  const named = async (sentence: string, some: Partial<Named>, more: Lined = {}) => (await read(`${sentence} ${REST}`, { named: some, ...more })).all;
  const place = async (sentence: string, name: string) => both(sentence, { place: at(name) });

  it("is no place of yours", async () => {
    expect(await place("A guy who came all the way from Santa Rosa wanted his money back.", "Santa Rosa")).toEqual([]);
    expect(await place("Omar's sister in Amarillo is selling the house.", "Amarillo")).toEqual([]);
    expect(await place("Mom is still in Amarillo, and the house is quiet.", "Amarillo")).toEqual([]);
    expect(await place("He is on a course in Leicester until Friday.", "Leicester")).toEqual([]);
    expect(await place("We ate late, and then the kids drove to Leicester.", "Leicester")).toEqual([]);
    expect(await place("A client from Leicester wanted it by noon.", "Leicester")).toEqual([]);
    expect(await place("Then he put his coat on and drove to some shop in Leicester.", "Leicester")).toEqual([]);
    expect(await place("We bought it from a stall near the Leicester gate.", "Leicester")).toEqual([]);
    expect(await place("You can't drive to Leicester in this weather.", "Leicester")).toEqual([]);
    expect(await place("The kids drove to Leicester without us, and the house was quiet.", "Leicester")).toEqual([]);
    expect(await named("Vikram called from Leicester.", { people: ["Vikram"], places: ["Leicester"] }, { how: { Vikram: "call" } })).toEqual(["with Vikram call"]);
  });

  it("is no place of yours either when it only comes up in what they told", async () => {
    const story = "Omar is back from the desert and we heard about it all evening. He also left his wallet at Caesars Palace.";
    expect(await named(story, { people: ["Omar"], places: ["Caesars Palace"] })).toEqual(["with Omar in_person"]);
    expect(await linksOf(`${story} ${REST}`, { place: at("Caesars Palace") })).toEqual([]);
    expect(await linksOf(`He left us at Caesars Palace with the bags. ${REST}`, { place: at("Caesars Palace") })).toEqual(["at Caesars Palace"]);
    // Whoever tells of somebody by name most often was along.
    expect(await linksOf(`Omar had his eye done at Mercy Hospital today. ${REST}`, { place: at("Mercy Hospital") })).toEqual(["at Mercy Hospital"]);
    expect(await linksOf(`Walt's funeral was at Mercy Hospital today. ${REST}`, { place: at("Mercy Hospital") })).toEqual(["at Mercy Hospital"]);
  });

  it("may still be yours when it is no town, or they are not said to be in it", async () => {
    expect(await place("Omar is in Sakura House until nine.", "Sakura House")).toEqual(["at Sakura House"]);
    expect(await linksOf("Omar is at Lincoln until nine.", { place: at("Lincoln") })).toEqual(["at Lincoln"]);
    // Whoever was named long before says nothing of it.
    const drove = async (sentence: string) => (await both(sentence, { people: ["Omar"], how: "in_person", place: at("Leicester") })).filter((link) => link.startsWith("at "));
    expect(await drove("Omar had the keys and drove to Leicester.")).toEqual([]);
    expect(await drove("Saw Omar near the gate and drove to Leicester.")).toEqual(["at Leicester town"]);
    expect(await drove("Omar lost the keys in Leicester.")).toEqual(["at Leicester town"]);
    expect(await place("Got home from Leicester at nine.", "Leicester")).toEqual(["at Leicester town"]);
    expect(await drove("Omar had the keys the whole time and never said one word about it to anybody who asked, and drove to Leicester.")).toEqual(["at Leicester town"]);
  });

  it("is one once you were along", async () => {
    expect(await place("We drove to Leicester in the rain.", "Leicester")).toEqual(["at Leicester town"]);
    expect(await place("She drove us to Leicester in the rain.", "Leicester")).toEqual(["at Leicester town"]);
    expect(await place("Drove to Leicester and back for a tent.", "Leicester")).toEqual(["at Leicester town"]);
    expect(await place("Picked up the kids at six and drove to Leicester.", "Leicester")).toEqual(["at Leicester town"]);
    expect(await place("We picked up the tent, and the kids from school, and drove to Leicester.", "Leicester")).toEqual(["at Leicester town"]);
    expect(await place("Me and my brother drove to Leicester in the rain.", "Leicester")).toEqual(["at Leicester town"]);
    expect(await place("The whole family drove to Leicester in the rain.", "Leicester")).toEqual(["at Leicester town"]);
    expect(await place("Everybody drove to Leicester in the rain.", "Leicester")).toEqual(["at Leicester town"]);
  });

  it("is nothing you ate", async () => {
    expect(await named("Omar had the soup and I just sat there.", { people: ["Omar"], food: ["soup"] })).toEqual(["with Omar in_person"]);
    expect(await named("The kids were eating popsicles on the step.", { food: ["popsicles"] })).toEqual([]);
    expect(await named("The man across from me ate a whole onion.", { food: ["onion"] })).toEqual([]);
    expect(await named("Watched Omar eating crackers in the car.", { people: ["Omar"], food: ["crackers"] })).toEqual(["with Omar in_person"]);
    // Whoever only comes along does not eat it for you.
    expect(await named("Took the kids along and had soup.", { food: ["soup"] })).toEqual(["ate Soup"]);
    expect(await named("Me and Omar had the soup.", { people: ["Omar"], food: ["soup"] })).toEqual(["with Omar in_person", "ate Soup"]);
    expect(await named("Myself and Omar had the soup.", { people: ["Omar"], food: ["soup"] })).toEqual(["with Omar in_person", "ate Soup"]);
    expect(await named("She had me do six kilos of broad beans.", { food: ["broad beans"] })).toEqual([]);
    expect(await named("We picked apples until four.", { food: ["apples"] })).toEqual([]);
    expect(await named("Sat on the porch shelling peas.", { food: ["peas"] })).toEqual([]);
    expect(await named("He gave me a little bottle of some herb liquor.", { drinks: ["herb liquor"] })).toEqual([]);
    expect(await named("Went to Mass and then a buffet.", { food: ["Mass", "buffet"] })).toEqual([]);
  });

  it("is what you ate when it was for you", async () => {
    expect(await named("He bought me a pretzel at the station.", { food: ["pretzel"] })).toEqual(["ate Pretzel"]);
    expect(await named("Had six coffees and a gas station egg salad.", { food: ["egg salad"], drinks: ["coffees"] })).toEqual(["ate Egg salad", "drank Coffees"]);
    expect(await named("I'm eating my last pretzel on the step.", { food: ["pretzel"] })).toEqual(["ate Pretzel"]);
    expect(await named("I ate the apples that we picked.", { food: ["apples"] })).toEqual(["ate Apples"]);
  });

  it("is nothing you watched, read or played", async () => {
    expect(await named("Omar is on about Severance again.", { films: ["Severance"] })).toEqual([]);
    expect(await named("Found the two of them in front of Severance at noon.", { films: ["Severance"] })).toEqual([]);
    expect(await named("Omar sent me four pages about Severance and told me to watch it.", { films: ["Severance"] })).toEqual([]);
    expect(await named("Omar wants to see Severance, oh and tonight we watched Alien.", { films: ["Severance", "Alien"] })).toEqual(["watched Alien"]);
    expect(await named("Got the dominoes out. Dad says he is no good at it. We played until ten.", { games: ["dominoes"] })).toEqual(["played Dominoes"]);
    expect(await named("The kids had the dominoes all over the floor.", { games: ["dominoes"] })).toEqual([]);
  });
});

describe("what you dreamed or wished for", () => {
  it("is not of that day, and the rest of the note is", async () => {
    const some: Lined = { named: { people: ["Omar", "Noor"], places: ["Lisbon"], food: ["soup"] } };
    expect((await read(`Dreamed that Omar and I were in Lisbon. Then soup with Noor for lunch. ${REST}`, some)).all).toEqual(["with Noor in_person", "ate Soup"]);
    expect((await read(`In a better world Omar and I are in Lisbon now. Then soup with Noor for lunch. ${REST}`, some)).all).toEqual(["with Noor in_person", "ate Soup"]);
    expect((await read(`I wish Omar was here. Then soup with Noor for lunch. ${REST}`, some)).all).toEqual(["with Noor in_person", "ate Soup"]);
  });

  it("stays in the words", async () => {
    const text = `Dreamed that Omar and I were in Lisbon. Then soup with Noor for lunch. ${REST}`;
    expect((await read(text)).words.join(" ")).toBe(text);
  });
});

describe("what is on your plate and in your glass", () => {
  const named = async (sentence: string, some: Partial<Named>, entry: Partial<Form> = {}) => (await read(`${sentence} ${REST}`, { named: some, entries: [form("A day", entry)] })).all;

  it("is one of the two", async () => {
    expect(await named("Had a Scotch egg at the counter.", { food: ["Scotch egg"], drinks: ["Scotch egg"] })).toEqual(["ate Scotch egg"]);
    expect(await named("Had a mug of atole at the counter.", { food: ["atole"], drinks: ["atole"] })).toEqual(["drank Atole"]);
    expect(await named("Made horchata and drank it on the step.", { food: ["horchata"], drinks: ["horchata"] })).toEqual(["drank Horchata"]);
    // The model is asked about it once, too.
    const { all, asked } = await read(`Had a mug of atole at the counter. ${REST}`, { entries: [form("A day", { ate: plain("Atole"), drank: plain("Atole") })], named: { food: ["atole"], drinks: ["atole"] } });
    expect(all).toEqual(["drank Atole"]);
    expect(asked.flatMap(({ shape, text }) => (shape === "when" ? [text.split("Atole").length - 1] : []))).toEqual([1]);
  });

  it("goes by the lists, which know better than the reading", async () => {
    expect(await named("Had a Scotch egg at the counter.", { food: ["Scotch egg"] }, { drank: plain("Scotch egg") })).toEqual(["ate Scotch egg"]);
    expect(await named("Had horchata at the counter.", { drinks: ["horchata"] }, { ate: plain("Horchata") })).toEqual(["drank Horchata"]);
    // Where they say nothing, the reading does.
    expect(await named("Had horchata at the counter.", {}, { drank: plain("Horchata") })).toEqual(["drank Horchata"]);
  });
});

describe("how you were with somebody", () => {
  const how = async (sentence: string, name: string, given: Form["how"] = "in_person", said: Company | null = null) => (await both(sentence, { people: [name], how: given }, { how: { [name]: said } }))[0]?.replace(`with ${name}`, "").trim();

  it("goes by who wrote, called or was on a screen", async () => {
    expect(await how("Isla sent three messages to ask whether it was over. It was not over.", "Isla")).toBe("message");
    expect(await how("Mum rang, couldn't face it, texted her that I'm alive.", "Mum")).toBe("message");
    expect(await how("Mum rang and we talked for an hour.", "Mum")).toBe("call");
    expect(await how("Mum rang, couldn't face it.", "Mum")).toBe("call");
    expect(await how("Mum rang, and then texted me the number.", "Mum")).toBe("call");
    expect(await how("Got a call from Walt tonight.", "Walt")).toBe("call");
    expect(await how("Walt texted that he was outside, and then we had dinner.", "Walt")).toBe("in_person");
    expect(await how("Anjali and I spoke by video at ten.", "Anjali", null)).toBe("video");
  });

  it("is left open when you worked from home, and the note does not say", async () => {
    expect(await how("Worked from home. Interview with Marta at ten.", "Marta")).toBe("");
    expect(await how("Worked from home. Interview with Marta by video at ten.", "Marta")).toBe("video");
    expect(await how("Worked from home. Interview with Marta on the phone at ten.", "Marta")).toBe("call");
    expect(await how("Worked from home. Marta came by for lunch.", "Marta")).toBe("in_person");
  });

  const named = async (sentence: string, name: string, said: Company | null = null) => (await read(`${sentence} ${REST}`, { named: { people: [name] }, how: { [name]: said } })).all[0];

  it("is left open for somebody a long note only names, unless it says so", async () => {
    expect(await named("Noor made a spreadsheet of every pastry place in town.", "Noor")).toBe("with Noor");
    expect(await named("Noor picked me up with the good car.", "Noor")).toBe("with Noor in_person");
    expect(await named("Noor texted a picture of the cat.", "Noor")).toBe("with Noor message");
    expect(await named("It was Noor's turn to choose, so we saw a play.", "Noor")).toBe("with Noor in_person");
    expect(await named("The gym was full for Noor's recital.", "Noor")).toBe("with Noor in_person");
  });

  it("goes by the answer in a long note, unless the words know better", async () => {
    // Neither the cat nor the phone makes it a call.
    expect(await named("Helped Noor move, and she wants to get a cat called Kevin.", "Noor", "together")).toBe("with Noor in_person");
    expect(await named("Noor filmed it all, because I hold my phone the wrong way around.", "Noor", "together")).toBe("with Noor in_person");
    expect(await named("Noor had the cat on her shoulder for the whole video call.", "Noor", "together")).toBe("with Noor video");
    // Unless you were at home all day, and then nobody knows but you.
    expect(await named("Worked from home. Interview with Noor at ten.", "Noor", "together")).toBe("with Noor");
    expect(await named("Worked from home. Noor fell asleep on the rug.", "Noor", "together")).toBe("with Noor in_person");
    expect(await named("In at eight. Interview with Noor at ten.", "Noor", "together")).toBe("with Noor in_person");
    // A card is no message, and it takes a yes that there was one.
    expect(await named("Picked up a card for Noor.", "Noor", "message")).toBe("with Noor message");
    expect((await read(`Picked up a card for Noor after lunch. ${REST}`, { named: { people: ["Noor"] }, how: { Noor: "message" }, when: { Noor: "never" } })).all).toEqual([]);
    // Once it is known that they were not there, the words know which of the three it was.
    expect(await named("Mum rang, couldn't face it, texted her that I'm alive.", "Mum", "call")).toBe("with Mum message");
    expect(await named("Kendra wants to trade Saturdays, so I said fine.", "Kendra", "message")).toBe("with Kendra message");
    expect(await named("Kendra wants to trade Saturdays, so I said fine.", "Kendra", "together")).toBe("with Kendra in_person");
    expect(await named("Kendra wants to trade Saturdays.", "Kendra", "together")).toBeUndefined();
    // What a call was about does not say that there was none.
    expect(await named("Noor was on video from the hospital. She wants to call him Truck.", "Noor", "video")).toBe("with Noor video");
    expect((await read(`I have not seen Noor since May. She had emailed back. ${REST}`, { named: { people: ["Noor"] }, how: { Noor: "message" }, when: { Noor: "today: She had emailed back" } })).all).toEqual(["with Noor message"]);
    // Neither does everything that is called.
    expect(await named("Noor called dibs on the couch, so I had the floor.", "Noor", "together")).toBe("with Noor in_person");
  });
});

describe("how you liked it", () => {
  it("is said of what you had, and not of where that was", async () => {
    expect(await both("Got ramen after at Slurping Turtle, the spicy one, really good.", { place: at("Slurping Turtle"), ate: plain("Spicy ramen") })).toEqual(["at Slurping Turtle", "ate Spicy ramen liked"]);
    expect(await both("Fish and chips from Leo Burdock's, nothing has ever tasted that good.", { place: at("Leo Burdock's"), ate: plain("Fish and chips") })).toEqual(["at Leo Burdock's", "ate Fish and chips loved"]);
    // Also when only the list has what you had there.
    expect((await read(`Had ramen after at Slurping Turtle, really good. ${REST}`, { entries: [form("Slurping Turtle", { place: at("Slurping Turtle") })], named: { food: ["ramen"] } })).all).toEqual(["at Slurping Turtle", "ate Ramen liked"]);
    expect(await both("Leo Burdock's was great, we had fish.", { place: at("Leo Burdock's"), ate: plain("Fish") })).toEqual(["at Leo Burdock's liked", "ate Fish"]);
    expect(await both("Stopped at Leo Burdock's, nothing has ever tasted that good. Had the fish on a wall.", { place: at("Leo Burdock's"), ate: plain("Fish") })).toEqual(["at Leo Burdock's", "ate Fish"]);
  });

  it("may be said a sentence or two later", async () => {
    expect(await both("Gave Circe one last chance. I stopped on page ninety. I can't stand a single person in it.", { works: [work("Circe", "book")] })).toEqual(["read Circe disliked"]);
    expect(await both("Watched Dune with Dana. She hated it.", { people: ["Dana"], how: "in_person", works: [work("Dune")] })).toEqual(["with Dana Whitfield in_person", "watched Dune"]);
    // Past the next thing it is about that.
    expect(await both("Watched Dune. Had soup. I loved every spoon of it.", { ate: plain("Soup"), works: [work("Dune")] })).toEqual(["ate Soup loved", "watched Dune"]);
  });

  it("is asked about by itself in a long note, and only believed where the words judge something", async () => {
    const ate = async (sentence: string, found: string, dish = "congee") => (await read(`${sentence} ${REST}`, { named: { food: [dish] }, found: { [`${dish[0]?.toUpperCase()}${dish.slice(1)}`]: found } })).all[0];
    expect(await ate("Tash made me congee in her lunch break, honestly best thing that happened to me all week.", "loved: honestly best thing that happened to me all week")).toBe("ate Congee loved");
    expect(await ate("We had congee on the floor, and then nobody said a word. Way too salty.", "disliked: Way too salty")).toBe("ate Congee disliked");
    // What plain words come to is known.
    expect(await ate("Linda made dumplings. They were good, too.", "loved: They were good, too", "dumplings")).toBe("ate Dumplings liked");
    expect(await ate("The congee was cold when we got it.", "disliked: was cold when we got it")).toBe("ate Congee disliked");
    expect(await ate("Had cold congee over the sink.", "disliked: cold congee over the sink")).toBe("ate Congee");
    expect(await ate("Had the congee, one star.", "disliked: one star")).toBe("ate Congee disliked");
    // Neither tears nor a coat say anything about it, and neither do words that the note does not have.
    expect(await ate("Had congee, and I cried.", "loved: I cried")).toBe("ate Congee");
    expect(await ate("Had congee and got some of it on my good coat.", "disliked: got some of it on my good coat")).toBe("ate Congee");
    expect(await ate("Had congee with my best friend.", "loved: with my best friend")).toBe("ate Congee");
    expect(await ate("Had congee on the train.", "liked: it was good")).toBe("ate Congee");
  });

  it("is of what stands in the same sentence as the points", async () => {
    expect(await both("Then we played Mario Kart until midnight. Walt did nachos w/ way too many jalapeños, 10/10 no notes.", { ate: plain("Nachos with too many jalapeños"), works: [work("Mario Kart", "game")] })).toEqual(["ate Nachos with too many jalapeños loved", "played Mario Kart"]);
  });
});
