import type { SaidWhen } from "@clio/schema";
import { describe, expect, it } from "vitest";
import { type Assistant, AssistantProblem, type AssistantRequest } from "../src/assist/provider.ts";
import { type OwnTag, whichTags } from "../src/assist/tagging.ts";

/** What a note is tagged with: the model picks, looks at it once more, and rules have the last word. */

type Answer = { words: string; tag: string }[] | AssistantProblem;
/** `when` is what the second look says about the statements it is given, by a word in them. */
async function tags(text: string, answer: Answer = [], own: OwnTag[] = [], when: Record<string, SaidWhen["when"] | null> = {}, fits: string[] | null = []) {
  const asked: AssistantRequest[] = [];
  const assistant: Assistant = {
    provider: "test",
    model: "stand-in",
    extract: async (request) => {
      asked.push(request);
      if (answer instanceof AssistantProblem) throw answer;
      if (request.shape === "when") {
        const lines = /<statements>\n([\s\S]*?)\n<\/statements>/.exec(request.text)?.[1]?.split("\n") ?? [];
        const statements = lines.map((line, at) => ({ number: at + 1, words: "", when: Object.entries(when).find(([word]) => line.includes(word))?.[1] ?? "never" }));
        return { value: { statements }, model: null, usage: null };
      }
      if (request.shape === "fits") {
        if (fits === null) throw new AssistantProblem("Unreadable.", { invalid: true });
        return { value: { tags: [...request.text.matchAll(/^(\d+)\. ([^,\n]+)/gm)].map(([, number, name = ""]) => ({ number: Number(number), for: "", tells: "", fits: fits.includes(name) })) }, model: null, usage: null };
      }
      return { value: { tags: answer }, model: null, usage: null };
    },
  };
  return { asked, got: (await whichTags(assistant, text, own)).map(({ tag }) => tag) };
}

describe("what a note is tagged with", () => {
  it("offers the tags of the log first, each with what it was used for, and then the usual ones", async () => {
    const { asked } = await tags("Planted the garlic", [], [{ name: "garden", before: ["The tomatoes are in the ground"] }, { name: "Gift", before: [] }]);
    const said = asked[0]?.instructions ?? "";
    expect(asked[0]?.shape).toBe("tags");
    expect(said).toContain(`- garden: used for "The tomatoes are in the ground"`);
    // Spelled the way it is in the log, and offered once.
    expect(said).toContain("- Gift: a present");
    expect(said).not.toContain("- gift:");
    expect(said.indexOf("- garden")).toBeLessThan(said.indexOf("- work"));
    // A trip that is over takes nothing new.
    expect((await tags("Landed in Tokyo", [{ words: "Landed in Tokyo", tag: "Japan 2018" }], [{ name: "Japan 2018", before: [] }])).got).toEqual([]);
  });

  it("takes only tags there are, each once, and three at most", async () => {
    const answer = [
      { words: "at the vet", tag: "#Pet" },
      { words: "at the vet", tag: "pet" },
      { words: "at the vet", tag: "animals" },
      { words: "$400", tag: "money" },
      { words: "limping", tag: "health" },
      { words: "drove", tag: "car" },
    ];
    expect((await tags("At the vet, $400, she was limping. Drove home.", answer)).got).toEqual(["pet", "money", "health"]);
  });

  it("does not take a word that only comes up for the thing itself", async () => {
    expect((await tags("Lost an hour on the way to work", [{ words: "on the way to work", tag: "work" }])).got).toEqual([]);
    expect((await tags("Drinks after work", [{ words: "Drinks after work", tag: "work" }])).got).toEqual([]);
    expect((await tags("The boss kept us after work", [{ words: "The boss kept us after work", tag: "work" }])).got).toEqual(["work"]);
    expect((await tags("Bought myself a lamp", [{ words: "Bought myself a lamp", tag: "gift" }])).got).toEqual([]);
    expect((await tags("Flat tire on the bike", [{ words: "Flat tire on the bike", tag: "car" }])).got).toEqual([]);
  });

  it("leaves out what somebody else did", async () => {
    const cake = "My sister Nora made the cake";
    expect((await tags(`Big day. ${cake}.`, [{ words: cake, tag: "cooking" }])).got).toEqual([]);
    expect((await tags("Priya and I made the cake", [{ words: "Priya and I made the cake", tag: "cooking" }])).got).toEqual(["cooking"]);
    expect((await tags("Made the cake for Leo", [{ words: "Made the cake", tag: "cooking" }])).got).toEqual(["cooking"]);
    const party = "The neighbors had a party until three";
    expect((await tags(party, [{ words: party, tag: "party" }])).got).toEqual([]);
    expect((await tags("The neighbors invited us to their party", [{ words: "invited us to their party", tag: "party" }])).got).toEqual(["party"]);
  });

  it("looks again when a note is long or speaks of another time", async () => {
    const marina = "Found a picture of me and Marcus from the summer we worked at the marina.";
    const said = [{ words: "worked at the marina", tag: "work" }];
    expect((await tags(marina, said, [], { job: "before" })).got).toEqual([]);
    expect((await tags(marina, said, [], { job: "today" })).got).toEqual(["work"]);
    const { asked } = await tags("Stayed until eight, the boss wants it by Monday", [{ words: "the boss wants it by Monday", tag: "work" }]);
    expect(asked.map(({ shape }) => shape)).toEqual(["tags"]);

    const long = `${"We sat on the porch and talked about nothing much. ".repeat(4)}Biscuit chased a squirrel. Booked the cabin for May, and thought about visiting Grandpa.`;
    const found = [{ words: "Biscuit chased a squirrel", tag: "pet" }, { words: "visiting Grandpa", tag: "travel" }];
    expect((await tags(long, found, [], { pet: "today", trip: "later" })).got).toEqual(["pet"]);
    // Booking one is something done that day.
    expect((await tags(long, [{ words: "Booked the cabin for May", tag: "travel" }], [], { trip: "later" })).got).toEqual(["travel"]);
  });

  it("asks whether a tag of your own fits, going by what it was used for", async () => {
    const own = [{ name: "garden", before: ["The tomatoes are in the ground"] }, { name: "birthday", before: ["Dinner at Joe's with Grandma"] }];
    const { asked, got } = await tags("Short rib at Joe's", [{ words: "at Joe's", tag: "birthday" }], own, {}, []);
    expect(got).toEqual([]);
    expect(asked.map(({ shape }) => shape)).toEqual(["tags", "fits"]);
    expect(asked[1]?.text).toContain(`2. birthday, on the note "Dinner at Joe's with Grandma"`);
    expect((await tags("Theo turned forty", [{ words: "turned forty", tag: "birthday" }], own, {}, ["birthday"])).got).toEqual(["birthday"]);
    // The first look may not have thought of it. Yours come before the usual ones.
    expect((await tags("Theo turned forty, so we got him a kite", [{ words: "got him a kite", tag: "gift" }], own, {}, ["birthday"])).got).toEqual(["birthday", "gift"]);
    expect((await tags("Pulled weeds", [], own, {}, null)).got).toEqual([]);
    // The usual ones are known, however often you used them.
    expect((await tags("Got Dana a lamp", [{ words: "Got Dana a lamp", tag: "gift" }], [{ name: "gift", before: ["A kite for Leo"] }])).asked.map(({ shape }) => shape)).toEqual(["tags"]);
  });

  it("asks about a word the first look read past, and leaves the tag off unless the answer is yes", async () => {
    const text = "Went to the Halloween thing at Omar's as a traffic cone";
    const { asked, got } = await tags(text, [], [{ name: "Holiday", before: [] }], { holiday: "today" });
    expect(got).toEqual(["Holiday"]);
    expect(asked.map(({ shape }) => shape)).toEqual(["tags", "when"]);
    expect((await tags(text, [], [], { holiday: "before" })).got).toEqual([]);
    expect((await tags(text, [], [], { holiday: null })).got).toEqual([]);
  });

  it("knows a present that the note calls one, whatever the model makes of it", async () => {
    for (const text of ["Got Priya a scarf for her birthday", "Gave Dad a radio for Christmas", "Wrapped the presents until midnight", "Bought flowers for Dana", "Found something for Leah's birthday"]) expect([text, (await tags(text)).got]).toEqual([text, ["gift"]]);
    for (const text of ["Got the table for his birthday dinner at six", "Ordered a cake for Dana's birthday", "Bought a tree for Christmas", "The gift shop was closed", "Bought flowers for the balcony"]) expect([text, (await tags(text)).got]).toEqual([text, []]);
    expect((await tags("Phoned Grandpa for his birthday", [{ words: "Phoned Grandpa for his birthday", tag: "gift" }])).got).toEqual([]);
    // Whoever is at the vet is there with an animal.
    expect((await tags("Two hours at the vet, all good")).got).toEqual(["pet"]);
  });

  it("goes without tags when nothing can be made of the answer, and waits when the model is away", async () => {
    expect((await tags("At the dentist", new AssistantProblem("Unreadable.", { invalid: true }))).got).toEqual([]);
    await expect(tags("At the dentist", new AssistantProblem("Away.", { away: true }))).rejects.toThrow("Away.");
  });
});
