import type { LinkRole } from "@forget-me-not/schema";
import { describe, expect, it } from "vitest";
import { areTwoThings, partsTogether, sortOut, type Told, whichTogether } from "../src/assist/together.ts";
import { TRIAL_TOGETHER, UNSEEN_TOGETHER, wrongInTogether } from "../src/assist/togetherTrial.ts";
import { type Assistant, AssistantProblem } from "../src/assist/provider.ts";

/** Which notes of a day are about the same thing: a model says so, and these rules have the last word. */

let count = 0;
/** "19:05", "At Joe's with Dana", "with Dana", "at Joe's". A call is "with Dana :call", and a whole town "in Denver". */
function told(at: string | null, words: string, ...links: string[]): Told {
  count += 1;
  return {
    at,
    words,
    noteIds: [String(count)],
    links: links.map((link) => {
      const [, role = "with", name = "", medium] = /^(\S+) (.*?)(?: :(\w+))?$/.exec(link) ?? [];
      return { role: (role === "in" ? "at" : role) as LinkRole, name, medium: medium ?? (role === "with" ? "in_person" : null), isTown: role === "in" };
    }),
  };
}

const dinner = [told("19:05", "At Joe's with Dana", "with Dana", "at Joe's"), told("19:48", "short rib is unreal", "ate Short rib"), told("22:10", "Dinner was so good. Dana paid, I owe her one", "with Dana")];

describe("what goes together", () => {
  it("is one dinner told in three notes", () => {
    expect(sortOut(dinner, [null, 1, 1])).toEqual({ groups: [[0, 1, 2]], unsure: [] });
    // Whichever earlier note the model names.
    expect(sortOut(dinner, [null, 1, 2])).toEqual({ groups: [[0, 1, 2]], unsure: [] });
  });

  it("is never what the model does not put together", () => {
    expect(sortOut(dinner, [null, null, null])).toEqual({ groups: [], unsure: [] });
    // Nonsense for an answer: itself, a later one, one that is not there.
    expect(sortOut(dinner, [1, 3, 9])).toEqual({ groups: [], unsure: [] });
  });

  it("is not two meals, two places, two films, or a call about a dinner", () => {
    const lunch = told("12:15", "Lunch at Siam", "at Siam");
    expect(areTwoThings(lunch, told("19:30", "Dinner at Siam", "at Siam"))).toBe(true);
    expect(areTwoThings(lunch, told("12:50", "Coffee at Manny's", "at Manny's"))).toBe(true);
    expect(areTwoThings(told("18:00", "Watched Dune", "watched Dune"), told("20:00", "Watched Arrival", "watched Arrival"))).toBe(true);
    expect(areTwoThings(told("18:00", "Dinner with Priya", "with Priya"), told("19:00", "Priya called", "with Priya :call"))).toBe(true);
    // "Joe's" and "Joe's Diner" are one place.
    expect(areTwoThings(told("19:00", "At Joe's", "at Joe's"), told("20:00", "Joe's was great", "at Joe's Diner"))).toBe(false);
  });

  it("is not the same person at another time of the day", () => {
    const pickedUp = told("13:30", "Landed. Dana picked me up", "with Dana");
    expect(areTwoThings(pickedUp, told("19:00", "Dinner with Dana and Eric", "with Dana", "with Eric"))).toBe(true);
    expect(areTwoThings(told("12:30", "Lunch with Dad", "with Dad"), told("19:00", "Dad fell asleep during the game", "with Dad"))).toBe(true);
    // What is only looked back on is the same thing, however late.
    expect(areTwoThings(told("13:00", "Ran into Omar", "with Omar"), told("20:30", "Omar is getting divorced. Still thinking about it", "with Omar"))).toBe(false);
    // Seven in the evening is dinner time, said or not.
    expect(areTwoThings(told("19:05", "At Joe's with Dana", "with Dana", "at Joe's"), told("22:30", "Dinner was good. Dana paid", "with Dana"))).toBe(false);
  });

  it("is not the same once more", () => {
    expect(areTwoThings(told("11:00", "Called mom", "with Mom :call"), told("16:00", "Called mom again", "with Mom :call"))).toBe(true);
    expect(areTwoThings(told("20:00", "Ramen at Umi", "at Umi"), told("20:30", "Ramen again, please", "ate Ramen"))).toBe(false);
  });

  it("is not all that happens in one town", () => {
    // Joe's is in Duluth, so these are no two places. Denver and Boulder are.
    expect(areTwoThings(told("19:05", "At Joe's with Dana", "with Dana", "at Joe's"), told("22:10", "Dinner in Duluth was so good", "in Duluth"))).toBe(false);
    expect(areTwoThings(told("14:00", "Landed in Denver", "in Denver"), told("15:30", "Boulder is lovely", "in Boulder"))).toBe(true);
    // What both have is the town, or Dana and the town.
    const flight = told("09:10", "Flew to Denver with Dana", "with Dana", "in Denver");
    expect(sortOut([flight, told("19:00", "Steaks in Denver with Theo", "with Theo", "in Denver", "ate Steak")], [null, 1])).toEqual({ groups: [], unsure: [] });
    expect(sortOut([flight, told("19:00", "Dinner in Denver with Dana", "with Dana", "in Denver")], [null, 1])).toEqual({ groups: [], unsure: [] });
    expect(sortOut([flight, told("11:30", "Walked around Denver in the rain", "in Denver")], [null, 1])).toEqual({ groups: [], unsure: [[0, 1]] });
    // A few words right after it go on about it, also when they say again where that is.
    expect(sortOut([flight, told("09:40", "Denver is freezing", "in Denver")], [null, 1]).groups).toEqual([[0, 1]]);
  });

  it("is never two parts of one note", () => {
    const [first, second] = [told("22:00", "Dinner with Dana", "with Dana"), told("22:00", "Dinner was good", "ate Pasta")];
    expect(sortOut([first, { ...second, noteIds: first.noteIds }], [null, 1])).toEqual({ groups: [], unsure: [] });
  });

  it("is asked about when nothing but the model says so", () => {
    const pair = [told("18:00", "Heading to Nora's birthday", "with Nora"), told("20:00", "Met Theo", "with Theo")];
    expect(sortOut(pair, [null, 1])).toEqual({ groups: [], unsure: [[0, 1]] });
    // Hours apart it is not even worth a question.
    expect(sortOut([told("09:00", "Slept badly"), told("16:00", "Met Theo", "with Theo")], [null, 1])).toEqual({ groups: [], unsure: [] });
  });

  it("counts from when something was to begin", () => {
    const later = told("15:10", "Blood pressure is fine");
    expect(sortOut([told("10:00", "Doctor's appointment at 2"), later], [null, 1]).groups).toEqual([[0, 1]]);
    expect(sortOut([told("10:00", "Doctor's appointment"), later], [null, 1]).groups).toEqual([]);
  });
});

describe("asking the model", () => {
  const model = (reply: unknown): Assistant & { texts: string[] } => {
    const texts: string[] = [];
    return {
      provider: "test",
      model: "stand-in",
      texts,
      extract: ({ text }) => {
        texts.push(text);
        return reply instanceof Error ? Promise.reject(reply) : Promise.resolve({ value: reply, model: null, usage: null });
      },
    };
  };

  it("leaves out a photo without words, and keeps the numbers right", async () => {
    const [first, second, third] = dinner;
    if (!first || !second || !third) throw new Error("no dinner");
    const assistant = model({ notes: [1, 2, 3].map((number) => ({ number, about: "", same: number === 1 ? null : 1 })) });
    expect(await whichTogether(assistant, [first, told("19:20", ""), second, third])).toEqual({ groups: [[0, 2, 3]], unsure: [] });
    expect(assistant.texts[0]).toContain("2. 19:48 short rib is unreal");
  });

  it("asks nothing about a single note, and joins nothing on an answer it cannot read", async () => {
    const assistant = model({ notes: "all of them" });
    expect(await whichTogether(assistant, dinner.slice(0, 1))).toEqual({ groups: [], unsure: [] });
    expect(assistant.texts).toEqual([]);
    expect(await whichTogether(assistant, dinner)).toEqual({ groups: [], unsure: [] });
  });

  it("says so when the model is away", async () => {
    await expect(whichTogether(model(new AssistantProblem("Not now.", { away: true })), dinner)).rejects.toMatchObject({ away: true });
  });
});

describe("the parts of one long note", () => {
  const says = (...same: (number | null)[]): Assistant => ({ provider: "test", model: "stand-in", extract: async () => ({ value: { notes: same.map((one, at) => ({ number: at + 1, about: "", same: one })) }, model: null, usage: null }) });
  const parts = [told(null, "Dinner at Sakura House with Dana", "with Dana", "at Sakura House"), told(null, "The eel was great", "ate Eel"), told(null, "Finished Circe", "read Circe")];

  it("go together as the model says", async () => {
    expect(await partsTogether(says(null, 1, null), parts)).toEqual([[0, 1]]);
    expect(await partsTogether(says(null, null, null), parts)).toEqual([]);
    // Nonsense for an answer.
    expect(await partsTogether(says(1, 3, 9), parts)).toEqual([]);
  });

  it("stay apart when they name different things", async () => {
    expect(await partsTogether(says(null, 1), [told(null, "Lunch at Siam", "at Siam"), told(null, "Coffee at Manny's", "at Manny's")])).toEqual([]);
    expect(await partsTogether(says(null, 1), [told(null, "Dinner with Dana", "with Dana"), told(null, "Dana called", "with Dana :call")])).toEqual([]);
    // "Again" says nothing here: it is all told in one go.
    expect(await partsTogether(says(null, 1), [told(null, "Interview with Marta", "with Marta"), told(null, "Would work with Marta again any day", "with Marta")])).toEqual([[0, 1]]);
  });

  it("go together too where the reading took them for one thing", async () => {
    expect(await partsTogether(says(null, null, null), [{ ...told(null, "Bowling in the league", "with Arne"), of: 0 }, told(null, "Fed the dog"), { ...told(null, "Onion rings at Skyline", "at Skyline"), of: 0 }])).toEqual([[0, 2]]);
    expect(await partsTogether(says(null, null), [{ ...told(null, "Lunch at Siam", "at Siam"), of: 0 }, { ...told(null, "Coffee at Manny's", "at Manny's"), of: 0 }])).toEqual([]);
  });

  it("need nobody to say so when there is only one, and wait when the model is away", async () => {
    const away: Assistant = { provider: "test", model: "stand-in", extract: () => Promise.reject(new AssistantProblem("Away.", { away: true })) };
    const garbled: Assistant = { ...away, extract: () => Promise.reject(new AssistantProblem("Unreadable.", { invalid: true })) };
    expect(await partsTogether(away, parts.slice(0, 1))).toEqual([]);
    await expect(partsTogether(away, parts)).rejects.toThrow("Away.");
    expect(await partsTogether(garbled, parts)).toEqual([]);
  });
});

it("has right answers that are about notes that are there", () => {
  for (const trial of [...TRIAL_TOGETHER, ...UNSEEN_TOGETHER]) {
    for (const group of [...trial.together, ...(trial.may ?? [])]) {
      expect(group.length).toBeGreaterThan(1);
      for (const at of group) expect(trial.notes[at], JSON.stringify(trial.notes)).toBeDefined();
    }
    expect(wrongInTogether(trial.together, trial)).toMatchObject({ apart: [], joined: [] });
  }
});
