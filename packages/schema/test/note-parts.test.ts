import { describe, expect, it } from "vitest";
import { MAX_NOTE_CHARS, notesNeeded, partId, textInParts } from "../src/index.ts";

/** A text of about that many characters, with sentences, lines and paragraphs of different lengths. */
function longText(characters: number): string {
  const words = ["the", "lake", "was", "still", "and", "we", "rowed", "slowly", "past", "every", "boathouse", "until", "noon"];
  let text = "";
  for (let at = 0; text.length < characters; at += 1) {
    text += words[(at * 7) % words.length] ?? "";
    text += at % 191 === 190 ? ".\n\n" : at % 53 === 52 ? ".\n" : at % 11 === 10 ? ". " : " ";
  }
  return text;
}
const allWords = (texts: readonly string[]) => texts.flatMap((text) => text.split(/\s+/)).filter(Boolean);

describe("words that are too long for one note", () => {
  it("become as many as it takes, and none is lost", () => {
    for (const characters of [20_001, 45_000, 130_000]) {
      const text = longText(characters);
      const parts = textInParts(text);
      expect(parts.length).toBeGreaterThanOrEqual(Math.ceil(text.length / MAX_NOTE_CHARS));
      expect(parts.length).toBeLessThanOrEqual(Math.ceil(text.length / MAX_NOTE_CHARS) + 1);
      for (const part of parts) {
        expect(part.length).toBeLessThanOrEqual(MAX_NOTE_CHARS);
        expect(part.trim()).toBe(part);
        expect(part).not.toBe("");
      }
      expect(allWords(parts)).toEqual(allWords([text]));
      expect(notesNeeded(text)).toBe(parts.length);
    }
  });

  it("are parted at the best place there is", () => {
    const [first, second] = textInParts(`${"a".repeat(12_000)}\n\n${"b".repeat(5000)}. ${"c".repeat(9000)}`);
    expect([first?.length, second?.slice(0, 1)]).toEqual([12_000, "b"]);
    const lines = textInParts(`${"a".repeat(12_000)}\n${"b".repeat(5000)}. ${"c".repeat(9000)}`);
    expect(lines[0]?.length).toBe(12_000);
    const sentences = textInParts(`${"a".repeat(12_000)}. ${"b".repeat(5000)} ${"c".repeat(9000)}`);
    expect(sentences[0]?.length).toBe(12_001);
    const words = textInParts(`${"a".repeat(12_000)} ${"c".repeat(9000)}`);
    expect(words.map(({ length }) => length)).toEqual([12_000, 9000]);
    // An empty line near the beginning is no reason for a short note.
    expect(textInParts(`Hi\n\n${"a ".repeat(15_000)}`)[0]?.length).toBeGreaterThan(MAX_NOTE_CHARS / 2);
  });

  it("are cut where there is no end to a word, but never through an emoji", () => {
    expect(textInParts("x".repeat(20_001)).map(({ length }) => length)).toEqual([20_000, 1]);
    const parts = textInParts(`x${"\u{1f6f6}".repeat(15_000)}`);
    expect(parts.map(({ length }) => length)).toEqual([19_999, 10_002]);
    expect(parts.join("")).toBe(`x${"\u{1f6f6}".repeat(15_000)}`);
  });

  it("stay as they are when they fit", () => {
    const text = "x".repeat(MAX_NOTE_CHARS);
    expect(textInParts(text)).toEqual([text]);
    expect(textInParts("  Dinner was great \n")).toEqual(["  Dinner was great \n"]);
    expect(textInParts("")).toEqual([""]);
    // Too long for nothing but the empty space at its end.
    expect(textInParts(`Dinner was great${" ".repeat(30_000)}`)).toEqual(["Dinner was great"]);
    expect(notesNeeded(text)).toBe(1);
    expect(notesNeeded("")).toBe(1);
  });
});

describe("files that are too many for one note", () => {
  it("take several, too", () => {
    expect([0, 1, 20, 21, 40, 41].map((files) => notesNeeded("Lunch", files))).toEqual([1, 1, 1, 2, 2, 3]);
    expect(notesNeeded("x".repeat(50_000), 21)).toBe(3);
  });
});

describe("the ids of the parts", () => {
  it("are ids, different ones, and the same each time", () => {
    const id = "7d1c4c1e-5a53-4a6e-9f1b-3c1f0a9b7e10";
    expect(partId(id, 0)).toBe(id);
    expect([1, 2, 1].map((part) => partId(id, part))).toEqual(["7d1c4c1e-5a53-4a6e-9f1b-3c1f0a9b7e11", "7d1c4c1e-5a53-4a6e-9f1b-3c1f0a9b7e12", "7d1c4c1e-5a53-4a6e-9f1b-3c1f0a9b7e11"]);
    expect(partId("7d1c4c1e-5a53-4a6e-9f1b-ffffffffffff", 2)).toBe("7d1c4c1e-5a53-4a6e-9f1b-000000000001");
  });
});
