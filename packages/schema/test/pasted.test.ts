import { describe, expect, it } from "vitest";
import { asSort, parseImportText, pastedFile, type PastedList, type PastedSort, readPasted } from "../src/index.ts";
import { MESSY, NOTES, type RightList } from "./pasted-notes.ts";

const inAWord = (sort: PastedSort | null) => sort && [sort.medium ?? sort.category ?? sort.kind, sort.tag].filter(Boolean).join(" ");
const empty = { by: [] as string[], year: null, where: null, birthday: null, from: null, reaction: null, done: false, on: null, tags: [] as string[] };

/** What was read, in the form the right readings are written in. A note counts only where the right reading has one. */
function asWritten(list: PastedList, right: RightList | undefined) {
  const items = list.items.filter(({ out }) => !out);
  return {
    name: list.name,
    sort: inAWord(list.sort),
    use: list.use,
    when: list.when,
    items: items.map((item, at) => {
      const { by, year, where, birthday, from, reaction, done, on, tags } = item;
      const its = right?.items[at]?.[1];
      return [item.name, { by, year, where, birthday, from, reaction, done, on, tags, ...(its?.note === undefined ? {} : { note: item.note }) }];
    }),
    out: list.items.filter(({ out }) => out).map(({ text }) => text),
  };
}
const asRight = ({ name, sort, use, when, items, out }: RightList) => ({ name, sort, use, when: when ?? null, items: items.map(([its, about]) => [its, { ...empty, done: about?.on !== undefined, ...about }]), out: out ?? [] });

describe("lists in pasted notes", () => {
  it.each([...NOTES, ...MESSY].map((note) => [note.about, note] as const))("reads %s", (_, { text, right }) => {
    const read = readPasted(text);
    expect(read.map((list, at) => asWritten(list, right[at]))).toEqual(right.map(asRight));
  });

  it("loses no word of a line", () => {
    const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
    /** What is understood and not kept: that it is wanted or done, who says so, and dates and rating signs. */
    const understood = /^(?:need|to|check|out|see|by|at|from|rec|recommended|recommendation|told|me|watched|finished|done|podcast|album|coffee|bar|\d+|st|march|may|july)$/;
    for (const { about, text } of [...NOTES, ...MESSY]) {
      for (const { items } of readPasted(text)) {
        for (const { text: written, ...item } of items.filter(({ out }) => !out)) {
          const kept = words(Object.values(item).flat().filter((value) => typeof value === "string" || typeof value === "number").join(" "));
          for (const word of words(written).filter((one) => !understood.test(one))) expect(kept, `${about}: ${written}`).toContain(word);
        }
      }
    }
  });
});

describe("pasted lists as a file to import", () => {
  const ANY: PastedSort = { kind: "work", medium: "book" };
  /** As you would leave it after looking it over: every list has a name, and says what is on it. */
  const reviewed = (text: string) => readPasted(text).map((list) => ({ ...(list.sort ? list : asSort(list, ANY)), name: list.name || "My list" }));
  const recordsOf = (text: string) => parseImportText(pastedFile(reviewed(text)));

  it("makes a file without a mistake out of every note, however it is read", () => {
    const sorts: PastedSort[] = [ANY, { kind: "work", medium: "movie" }, { kind: "work", medium: "album" }, { kind: "place", category: "restaurant" }, { kind: "dish" }, { kind: "person" }];
    for (const { about, text } of [...NOTES, ...MESSY]) {
      expect(recordsOf(text).errors, about).toEqual([]);
      for (const sort of sorts) {
        for (const use of ["todo", "best", "list", "did", "log"] as const) {
          const lists = readPasted(text).map((list) => ({ ...asSort(list, sort), name: list.name || "My list", use }));
          expect(parseImportText(pastedFile(lists)).errors, `${about} as ${use} of ${sort.medium ?? sort.kind}`).toEqual([]);
        }
      }
    }
  });

  it("makes entries of what is ticked off, with or without a date, and puts the rest on the list", () => {
    const { things, entries, lists } = recordsOf("Movies to watch\n[x] Past Lives - watched 12/2/2023\n[ ] Perfect Days (rec by Sam)\n[x] Poor Things, so odd (rec by Sam)\n[ ] Aftersun (2022)");
    expect(things.map(({ record }) => [record.id, record.name, record.data])).toEqual([
      ["movie:past lives", "Past Lives", { medium: "movie" }],
      ["movie:perfect days", "Perfect Days", { medium: "movie" }],
      ["person:sam", "Sam", undefined],
      ["movie:poor things", "Poor Things", { medium: "movie" }],
      ["movie:aftersun", "Aftersun", { medium: "movie", year: 2022 }],
    ]);
    expect(entries.map(({ record }) => record)).toEqual([
      { type: "entry", id: "did:movie:past lives:2023-12-02", date: "2023-12-02", title: "Watched Past Lives", links: [{ thing: "movie:past lives", role: "watched" }] },
      { type: "entry", id: "did:movie:poor things", date: "unknown", title: "Watched Poor Things", body: "so odd\n\nSuggested by Sam.", links: [{ thing: "movie:poor things", role: "watched" }] },
    ]);
    expect(lists.map(({ record }) => record)).toEqual([
      {
        type: "list",
        id: "list:movies to watch",
        name: "Movies to watch",
        ticksOff: true,
        suggests: { kind: "work", medium: "movie" },
        items: [{ thing: "movie:perfect days", suggestedBy: "person:sam" }, { thing: "movie:aftersun" }],
      },
    ]);
  });

  it("makes one entry of something ticked off twice without a date", () => {
    const { entries, lists } = recordsOf("Books to read\n[x] Dune, loved it\n[x] Dune");
    expect(entries.map(({ record: { id, date, links } }) => ({ id, date, links }))).toEqual([
      { id: "did:book:dune", date: "unknown", links: [{ thing: "book:dune", role: "read", detail: { progress: "finished", reaction: "loved" } }] },
    ]);
    expect(lists).toEqual([]);
  });

  it("makes entries of what was read in a year", () => {
    const { entries, lists } = recordsOf("Books 2023\nDemon Copperhead 5/5\nTrust - Hernan Diaz - 4/5");
    expect(lists).toEqual([]);
    expect(entries.map(({ record: { date, title, body, links } }) => ({ date, title, body, links }))).toEqual([
      { date: "2023", title: "Read Demon Copperhead", body: "5/5", links: [{ thing: "book:demon copperhead", role: "read", detail: { progress: "finished", reaction: "loved" } }] },
      { date: "2023", title: "Read Trust", body: "4/5", links: [{ thing: "book:trust", role: "read", detail: { progress: "finished", reaction: "liked" } }] },
    ]);
  });

  it("knows a thing again that is on two lists, and keeps two of one name apart", () => {
    const { things, lists } = recordsOf("Books to read\n- Home by Toni Morrison\n- Dune\n\nFavorite books\n1. Dune (Frank Herbert, 1965)\n2. Home by Marilynne Robinson\n3. Dune");
    expect(things.map(({ record }) => [record.name, record.data])).toEqual([
      ["Home", { medium: "book", creators: ["Toni Morrison"] }],
      ["Dune", { medium: "book", creators: ["Frank Herbert"], year: 1965 }],
      ["Home", { medium: "book", creators: ["Marilynne Robinson"] }],
    ]);
    expect(lists.map(({ record }) => record.items.length)).toEqual([2, 2]);
  });

  it("puts places, dishes and people in the log as what they are", () => {
    const { things, lists } = recordsOf("Best dishes\n- Short rib at Joe's Diner\n\nBest ramen\n1. Ichiran (Midtown)\n\nBirthdays\nMom - March 3, likes orchids");
    expect(things.map(({ record: { kind, name, data, tags } }) => ({ kind, name, data, tags }))).toEqual([
      { kind: "place", name: "Joe's Diner", data: undefined, tags: undefined },
      { kind: "dish", name: "Short rib", data: { place: "place:joe's diner" }, tags: undefined },
      { kind: "place", name: "Ichiran", data: { category: "restaurant", city: "Midtown" }, tags: ["ramen"] },
      { kind: "person", name: "Mom", data: { birthday: "03-03", notes: "likes orchids" }, tags: undefined },
    ]);
    expect(lists.map(({ record: { name, suggests } }) => [name, suggests])).toEqual([
      ["Best dishes", { kind: "dish" }],
      ["Best ramen", { kind: "place", category: "restaurant", tag: "ramen" }],
    ]);
  });
});
