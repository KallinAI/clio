import { describe, expect, it } from "vitest";
import { asSort, inYear, readPasted, splitDated } from "../src/index.ts";
import { DATED } from "./dated-notes.ts";

describe("notes that say when", () => {
  it.each(DATED.map((note) => [note.about, note] as const))("takes apart %s", (_, { text, right, lists }) => {
    const { dated, rest } = splitDated(text);
    expect(dated.map((piece) => [`${piece.date}${piece.guessed ? "?" : ""}`, piece.text])).toEqual(right);
    const left = readPasted(rest).map((list) => (list.sort ? list : asSort(list, { kind: "work", medium: "book" })));
    expect(Object.fromEntries(left.map((list) => [list.name, list.items.filter(({ out }) => !out).map(({ name }) => name)]))).toEqual(lists ?? {});
  });

  it("knows the line each piece is on, also behind a list", () => {
    const { dated, rest } = splitDated("Books to read\n- Dune\n\n5/12/19 dinner with Sam\n5/13/19 lunch with Priya");
    expect(dated.map(({ line }) => line)).toEqual([4, 5]);
    expect(rest.split("\n")).toEqual(["Books to read", "- Dune", "", "", ""]);
  });

  it("goes on from the year you give the first of them", () => {
    const days = (text: string, year: number) => inYear(splitDated(text).dated, year).map(({ date }) => date);
    expect(days("11/20 - dinner with Sam\n12/25 - lunch at Dana's\n1/3 - saw Dune with Ben", 2019)).toEqual(["2019-11-20", "2019-12-25", "2020-01-03"]);
    expect(days("1/3 - saw Dune with Ben\n12/25 - lunch at Dana's\n11/20 - dinner with Sam", 2020)).toEqual(["2020-01-03", "2019-12-25", "2019-11-20"]);
  });
});
