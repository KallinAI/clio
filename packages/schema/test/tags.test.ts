import { describe, expect, it } from "vitest";
import { bySet, linesOf, saidOfEach, setsBeside, tagValueSave } from "../src/index.ts";

/** An entry can tell of several things with one tag, and who gave the scarf is not who gave the record. */

interface Said {
  tag: string;
  detail: string;
  thing: { name: string } | null;
  words: string | null;
  set: number;
}
/** "0 To: Mom" or "1 wine Bottle: Malbec". A gift, when no tag is named, and [Mom] is someone in the log. */
const value = (line: string): Said => {
  const [, set, tag = "gift", detail = "", what = ""] = /^(\d+) (?:(\p{Ll}+) )?([^:]+): (.+)$/u.exec(line) ?? [];
  const [, name] = /^\[(.+)\]$/.exec(what) ?? [];
  return { tag, detail, set: Number(set), thing: name ? { name } : null, words: name ? null : what };
};
const values = (...lines: string[]) => lines.map(value);
const lines = (all: readonly Said[]) => all.map(({ tag, detail, thing, words, set }) => `${set} ${tag === "gift" ? "" : `${tag} `}${detail}: ${thing ? `[${thing.name}]` : words}`);
const beside = (mine: string[], theirs: string[]) => lines(setsBeside(values(...mine), values(...theirs), ({ detail }) => detail));

describe("several things with one tag", () => {
  const two = values("1 What: record", "1 From: Theo", "0 What: scarf", "0 From: Mom");

  it("are taken apart, in their order", () => {
    expect(bySet(two).map(lines)).toEqual([["0 What: scarf", "0 From: Mom"], ["1 What: record", "1 From: Theo"]]);
    expect(bySet([])).toEqual([]);
  });

  it("are a line each, and an entry that says nothing of any is one line", () => {
    expect(linesOf({ id: "a", values: two } as unknown as Parameters<typeof linesOf>[0]).map((line) => [(line as unknown as { id: string }).id, line.values.length])).toEqual([["a", 2], ["a", 2]]);
    expect(linesOf({ values: [] })).toEqual([{ values: [] }]);
  });

  it("are saved with a number, or without one by an app that knows of none", () => {
    expect(tagValueSave.parse({ tag: "gift", detail: "To", words: "Mom" })).toEqual({ tag: "gift", detail: "To", words: "Mom" });
    expect(tagValueSave.parse({ tag: "gift", detail: "To", words: "Mom", set: 3 }).set).toBe(3);
    for (const set of [-1, 1.5, 100, "1"]) expect(tagValueSave.safeParse({ tag: "gift", detail: "To", words: "Mom", set }).success, String(set)).toBe(false);
  });

  it("are asked for by their numbers", () => {
    expect(saidOfEach.safeParse({ each: [{ number: 1, words: "Mom gave me a scarf", details: [{ detail: "From", said: ["Mom"] }] }] }).success).toBe(true);
    expect(saidOfEach.safeParse({ each: [{ words: "Mom gave me a scarf", details: [] }] }).success).toBe(false);
  });
});

describe("what two entries say of things with one tag", () => {
  it("is of one thing where neither speaks against the other", () => {
    expect(beside(["0 What: blanket", "0 To: [Mom]"], ["0 What: wool blanket", "0 Occasion: birthday"])).toEqual(["0 What: wool blanket", "0 Occasion: birthday"]);
    // "Sam" may well be Sam Okafor, and capitals and accents are no difference.
    expect(beside(["0 From: [Sam Okafor]"], ["0 From: Sam", "0 What: kite"])).toEqual(["0 From: Sam", "0 What: kite"]);
    expect(beside(["0 What: Café mug"], ["0 What: cafe mug"])).toEqual(["0 What: cafe mug"]);
    // One of the two it is from is enough.
    expect(beside(["0 From: me"], ["0 From: me", "0 From: [Dana]"])).toEqual(["0 From: me", "0 From: [Dana]"]);
    // Nothing that both say, so nothing against it.
    expect(beside(["0 To: [Mom]"], ["0 Occasion: Christmas"])).toEqual(["0 Occasion: Christmas"]);
  });

  it("is of another thing where they do", () => {
    expect(beside(["0 What: scarf", "0 To: [Mom]"], ["0 What: record", "0 To: [Theo]"])).toEqual(["1 What: record", "1 To: [Theo]"]);
    // The same to somebody else is not the same.
    expect(beside(["0 What: mug", "0 To: [Mom]"], ["0 What: mug", "0 To: [Theo]"])).toEqual(["1 What: mug", "1 To: [Theo]"]);
    // "Art" is no part of "party".
    expect(beside(["0 What: party hat"], ["0 What: art"])).toEqual(["1 What: art"]);
  });

  it("finds its own among several, and no two of one entry are the same", () => {
    const mine = ["0 What: scarf", "0 From: [Mom]", "1 What: record", "1 From: [Theo]"];
    expect(beside(mine, ["0 What: record", "0 Occasion: Christmas"])).toEqual(["1 What: record", "1 Occasion: Christmas"]);
    expect(beside(mine, ["0 What: kite", "1 What: scarf", "2 What: puzzle"])).toEqual(["2 What: kite", "0 What: scarf", "3 What: puzzle"]);
    expect(beside(["0 What: mug"], ["0 What: mug", "0 To: [Mom]", "1 What: mug", "1 To: [Theo]"])).toEqual(["0 What: mug", "0 To: [Mom]", "1 What: mug", "1 To: [Theo]"]);
  });

  it("is looked at tag by tag, and starts at 0 where there is nothing yet", () => {
    expect(beside(["0 What: scarf", "1 What: record"], ["0 wine Bottle: Malbec", "1 wine Bottle: Rioja"])).toEqual(["0 wine Bottle: Malbec", "1 wine Bottle: Rioja"]);
    expect(beside(["0 wine Bottle: Cava", "1 wine Bottle: Port", "5 What: scarf"], ["0 wine Bottle: Malbec", "0 WINE Grape: Malbec"].map((line) => line.replace("WINE", "wine")))).toEqual(["2 wine Bottle: Malbec", "2 wine Grape: Malbec"]);
    expect(beside([], ["0 What: scarf"])).toEqual(["0 What: scarf"]);
    expect(beside(["0 What: scarf"], [])).toEqual([]);
  });
});
