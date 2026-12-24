import type { ExtractedLink, Extraction } from "@forget-me-not/schema";
import { describe, expect, it } from "vitest";
import type { DayMaterial } from "../src/assist/prompt.ts";
import { type Assistant, AssistantProblem, type AssistantRequest } from "../src/assist/provider.ts";
import { leftOut, readDay } from "../src/assist/read.ts";
import type { StoredExchange } from "../src/db/schema.ts";

const material: DayMaterial = {
  date: "2026-03-15",
  journal: "Called Priya, she's moving to Denver. Watched Severance, liked it.",
  notes: [],
  photos: [],
  events: [],
  saved: [],
  turnedDown: [],
  asked: [],
  lists: [],
  people: [{ name: "Priya Nair", aliases: [] }],
  places: [],
  tags: [],
};

const link = (role: ExtractedLink["role"], name: string, more: Partial<ExtractedLink> = {}): ExtractedLink => ({
  role, name, kind: null, workMedium: null, medium: null, reaction: null, progress: null, season: null, episodes: null, ...more,
});
const entry = (title: string, links: ExtractedLink[] = [], body: string | null = null) => ({ title, body, tags: [], notes: [], photos: [], links });
const reply = (outline: string[], entries: Extraction["entries"], questions: Extraction["questions"] = []): Extraction => ({ outline, entries, questions });

const call = entry("Call with Priya", [link("with", "Priya Nair", { medium: "call" })]);
const show = entry("Watched Severance", [link("watched", "Severance", { workMedium: "tv", reaction: "liked", season: 2, episodes: "3 and 4" })]);
const OUTLINE = ["Called Priya about her moving to Denver.", "Watched two episodes of Severance, and liked it."];

/** A stand-in model that gives these answers in turn. */
function answering(...answers: unknown[]) {
  const asked: AssistantRequest[] = [];
  const assistant: Assistant = {
    provider: "fake",
    model: "fake-1",
    async extract(request) {
      asked.push(request);
      const value = answers.shift();
      if (value instanceof Error) throw value;
      return { value, model: "fake-1", usage: null };
    },
  };
  return { assistant, asked };
}

describe("what a reply left out", () => {
  /** Only the outline to go by. */
  const unsaid = { ...material, journal: "" };

  it("is every line of the outline that no entry came out of", () => {
    expect(leftOut(reply(OUTLINE, [call]), unsaid)).toEqual([OUTLINE[1]]);
    expect(leftOut(reply(OUTLINE, [show]), unsaid)).toEqual([OUTLINE[0]]);
    expect(leftOut(reply(OUTLINE, []), unsaid)).toEqual(OUTLINE);
    expect(leftOut(reply(OUTLINE, [call, show]), unsaid)).toEqual([]);
  });

  it("does not count two lines that became one entry", () => {
    const dinner = entry("Dinner at Joe's with Grandma", [link("ate", "short rib", { reaction: "loved" })], "Afterwards we walked through Riverside Park.");
    expect(leftOut(reply(["Had dinner at Joe's with Grandma.", "Loved the short rib.", "Walked through Riverside Park."], [dinner]), unsaid)).toEqual([]);
  });

  it("does not take someone's name alone for the thing they were in", () => {
    const visit = "Had lunch and went shopping with Priya.";
    expect(leftOut(reply([OUTLINE[0] ?? "", visit], [call]), unsaid)).toEqual([visit]);
  });

  it("looks past other forms of a word and lines that say nothing", () => {
    const text = entry("Text about weekend trip", [link("with", "Sam Reyes", { medium: "message" })]);
    expect(leftOut(reply(["Texted Sam Reyes about the weekend trip.", "And then it was night."], [text]), unsaid)).toEqual([]);
  });

  it("is also a sentence you told that is in neither the outline nor an entry", () => {
    const told = (journal: string, entries = [call]) => leftOut(reply([OUTLINE[0] ?? ""], entries), { ...material, journal });
    expect(told("Called Priya. Finished watching season 2 of Severance, loved it.")).toEqual(["Finished watching season 2 of Severance, loved it."]);
    expect(told("Called Priya.\nhad lunch with my sister")).toEqual(["had lunch with my sister"]);
    expect(told("Called Priya. Watched Severance.", [call, show])).toEqual([]);
    // Names count before what you did: a call with someone else is another call.
    expect(told("I called Priya. Then I called Marcus.")).toEqual(["Then I called Marcus."]);
    // One detail that did not make it is not a thing left out, and neither is a sentence that says nothing.
    expect(told("Called Priya, who is moving to Denver with Tom. It was a slow Sunday and I went to bed early.")).toEqual([]);
  });

  it("does not ask for what is saved already or was turned down", () => {
    const saved = [{ title: "Lunch with Dana", body: "We made tacos.", links: [{ role: "with", thing: { name: "Dana Whitfield" } }] }];
    expect(leftOut(reply(["Had lunch with Dana and made tacos.", "Went for a walk.", OUTLINE[0] ?? ""], [call]), { ...unsaid, saved, turnedDown: ["A walk"] })).toEqual([]);
  });
});

describe("reading a day", () => {
  it("asks once more, for what was left out and nothing else", async () => {
    const { assistant, asked } = answering(reply(OUTLINE, [call], [{ text: "Which number?", entry: 1, choices: [] }]), reply([OUTLINE[1] ?? ""], [show], [{ text: "Which season?", entry: 1, choices: [] }]));
    const transcript: StoredExchange[] = [];
    const { reply: found, model } = await readDay(assistant, material, transcript);
    expect(found.entries.map((one) => one.title)).toEqual(["Call with Priya", "Watched Severance"]);
    // Each question still points at its own entry.
    expect(found.questions.map((question) => [question.text, question.entry])).toEqual([["Which number?", 1], ["Which season?", 2]]);
    expect(model).toBe("fake-1");
    expect(asked).toHaveLength(2);
    expect(asked[0]?.text).not.toContain("<left_out>");
    expect(asked[1]?.text).toContain(`<left_out>\n- ${OUTLINE[1]}\n</left_out>`);
    // What it did write is passed on as saved, which keeps it from writing that again.
    expect(asked[1]?.text).toContain("<already_saved>\n- Call with Priya\n");
    expect(asked[0]?.text).not.toContain("<already_saved>");
    // The standing part is the same, so a service that keeps what it has read does not read it again.
    expect(asked[1]?.instructions).toBe(asked[0]?.instructions);
    expect(asked[1]?.known).toBe(asked[0]?.known);
    expect(transcript).toHaveLength(2);
  });

  it("asks no more than that when nothing is missing, or when the rest is still not there", async () => {
    const whole = answering(reply(OUTLINE, [call, show]));
    expect((await readDay(whole.assistant, material)).reply.entries).toHaveLength(2);
    expect(whole.asked).toHaveLength(1);
    const stubborn = answering(reply(OUTLINE, [call]), reply([], []));
    expect((await readDay(stubborn.assistant, material)).reply.entries).toHaveLength(1);
    expect(stubborn.asked).toHaveLength(2);
  });

  it("does not take the same thing twice", async () => {
    const again = entry("Severance", [link("watched", "severance")]);
    const visit = entry("Dinner with Priya", [link("with", "Priya Nair", { medium: "in_person" })]);
    const { assistant } = answering(
      reply([...OUTLINE, "Dinner at a restaurant, very nice food."], [call, show]),
      reply([], [again, visit], [{ text: "About the repeat?", entry: 1, choices: [] }, { text: "About the dinner?", entry: 2, choices: [] }]),
    );
    const { reply: found } = await readDay(assistant, material);
    expect(found.entries.map((one) => one.title)).toEqual(["Call with Priya", "Watched Severance", "Dinner with Priya"]);
    expect(found.questions.map((question) => [question.text, question.entry])).toEqual([["About the dinner?", 3]]);
  });

  it("does not suggest again what is saved or was turned down", async () => {
    const saved = [{ title: "Lunch with Dana", body: "Dana came over and we made tacos.", links: [{ role: "with", thing: { name: "Dana Whitfield" } }, { role: "ate", thing: { name: "Tacos" } }] }];
    const { assistant } = answering(
      reply([], [entry("Tacos with Dana", [link("with", "Dana Whitfield")]), entry("Walk with Dana", [link("with", "Dana Whitfield")]), entry("An evening call", [link("with", "Priya Nair", { medium: "call" })])], [
        { text: "About the lunch?", entry: 1, choices: [] },
        { text: "About the walk?", entry: 2, choices: [] },
      ]),
    );
    const journal = "Dana came over for tacos and a walk. Called Priya.";
    const { reply: found } = await readDay(assistant, { ...material, journal, saved, turnedDown: ["Call in the evening"], people: [...material.people, { name: "Dana Whitfield", aliases: [] }] });
    expect(found.entries.map((one) => one.title)).toEqual(["Walk with Dana"]);
    expect(found.questions.map((question) => [question.text, question.entry])).toEqual([["About the walk?", 1]]);
  });

  it("keeps what it has when asking for the rest goes wrong", async () => {
    for (const wrong of [new AssistantProblem("Busy."), "not even an object"]) {
      const { assistant } = answering(reply(OUTLINE, [call]), wrong);
      const transcript: StoredExchange[] = [];
      expect((await readDay(assistant, material, transcript)).reply.entries.map((one) => one.title)).toEqual(["Call with Priya"]);
      expect(transcript[1]?.problem).toBeTruthy();
    }
  });
});
