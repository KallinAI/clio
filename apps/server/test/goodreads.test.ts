import type { ImportEntry, ImportList, ImportThing } from "@forget-me-not/schema";
import { describe, expect, it } from "vitest";
import { readCsv } from "../src/import/csv.ts";
import { readGoodreads } from "../src/import/goodreads.ts";
import { goodreadsFile } from "./goodreads-file.ts";

const things = (text: string) => new Map(readGoodreads(text).things.map(({ record }) => [record.id, record] as [string, ImportThing]));
const entries = (text: string): ImportEntry[] => readGoodreads(text).entries.map(({ record }) => record);
const lists = (text: string) => new Map(readGoodreads(text).lists.map(({ record }) => [record.name, record] as [string, ImportList]));

describe("tables with commas", () => {
  it("reads quotes, commas, line breaks and doubled quotes, and says where each row starts", () => {
    const rows = readCsv('\uFEFFa,b,c\r\n1,"two, and ""three""","four\nfive"\r\n\r\n,,\r\nlast');
    expect(rows).toEqual([
      { line: 1, values: ["a", "b", "c"] },
      { line: 2, values: ["1", 'two, and "three"', "four\nfive"] },
      { line: 5, values: ["", "", ""] },
      { line: 6, values: ["last"] },
    ]);
  });
});

describe("a Goodreads library", () => {
  it("says so when it is another file", () => {
    expect(readGoodreads("Name,Year\nDune,1984").errors).toEqual([{ line: 1, message: 'This is not a Goodreads library export. It has no column called "Book Id".' }]);
    expect(readGoodreads("").errors).toHaveLength(1);
  });

  it("takes over a book with who wrote it, when, and its numbers", () => {
    const text = goodreadsFile([{ id: 1, title: "Good Omens", author: "Terry  Pratchett", others: "Neil Gaiman", isbn13: "9780060853983", published: 2006, first: 1990 }]);
    expect(readGoodreads(text).errors).toEqual([]);
    expect(things(text).get("book:1")).toEqual({
      type: "thing",
      id: "book:1",
      kind: "work",
      name: "Good Omens",
      data: { medium: "book", creators: ["Terry Pratchett", "Neil Gaiman"], year: 1990 },
      ids: { goodreads: "1", isbn13: "9780060853983" },
    });
  });

  it("takes the series off a title and keeps it as another name", () => {
    const text = goodreadsFile([
      { id: 1, title: "Dune (Dune, #1)" },
      { id: 2, title: "Gideon the Ninth (The Locked Tomb #1)" },
      { id: 3, title: "Mostly Harmless (Not a Series)" },
    ]);
    expect([...things(text).values()].map(({ name, aliases }) => [name, aliases])).toEqual([
      ["Dune", ["Dune (Dune, #1)"]],
      ["Gideon the Ninth", ["Gideon the Ninth (The Locked Tomb #1)"]],
      ["Mostly Harmless (Not a Series)", undefined],
    ]);
  });

  it("knows a book by its title without the subtitle, unless several start alike", () => {
    const text = goodreadsFile([
      { id: 1, title: "Medium Raw: A Bloody Valentine to the World of Food" },
      { id: 2, title: "Star Wars: Heir to the Empire (Star Wars: The Thrawn Trilogy, #1)" },
      { id: 3, title: "Star Wars: Lost Stars" },
    ]);
    expect([...things(text).values()].map(({ aliases }) => aliases)).toEqual([["Medium Raw"], ["Star Wars: Heir to the Empire (Star Wars: The Thrawn Trilogy, #1)"], undefined]);
  });

  it("makes an entry of a book you finished, with the stars, the review and how you read it", () => {
    const text = goodreadsFile([
      {
        id: 7,
        title: "Dune (Dune, #1)",
        rating: 5,
        read: "2019/05/14",
        binding: "Kindle Edition",
        review: 'Worms.<br/><br/>So <i>many</i> worms &amp; sand. &quot;Fear&quot; &#39;is&#39;<br />the end.',
        notes: "Lent to Sam",
        times: 2,
      },
    ]);
    expect(entries(text)).toEqual([
      {
        type: "entry",
        id: "read:7:2019-05-14",
        date: "2019-05-14",
        title: "Read Dune",
        body: "5 of 5 stars.\n\nWorms.\n\nSo many worms & sand. \"Fear\" 'is'\nthe end.\n\nLent to Sam\n\nRead 2 times by then.",
        links: [{ thing: "book:7", role: "read", detail: { progress: "finished", reaction: "loved", format: "ebook" } }],
      },
    ]);
    expect(lists(text).size).toBe(0);
  });

  it("means by stars what Goodreads says they mean", () => {
    const text = goodreadsFile([0, 1, 2, 3, 4, 5].map((rating) => ({ id: rating + 1, title: `Book ${rating}`, rating, read: "2020/01/01" })));
    expect(entries(text).map(({ links }) => links?.[0]?.detail?.reaction)).toEqual([undefined, "disliked", "fine", "liked", "liked", "loved"]);
  });

  it("takes a date that is only a month or a year, and says so when there is none", () => {
    const text = goodreadsFile([
      { id: 1, title: "A", read: "2014/06" },
      { id: 2, title: "B", read: "2014" },
      { id: 3, title: "C", read: "sometime" },
    ]);
    expect(entries(text).map(({ id, date }) => [id, date])).toEqual([["read:1:2014-06", "2014-06"], ["read:2:2014", "2014"], ["read:3", "unknown"]]);
  });

  it("makes an entry without a date of a book you read who knows when, with what you thought of it", () => {
    const text = goodreadsFile([{ id: 1, title: "Emma", rating: 2, review: "Long.", added: "2012/03/04", times: 3 }]);
    expect(entries(text)).toEqual([
      {
        type: "entry",
        id: "read:1",
        date: "unknown",
        title: "Read Emma",
        body: "2 of 5 stars.\n\nLong.\n\nRead 3 times.",
        links: [{ thing: "book:1", role: "read", detail: { progress: "finished", reaction: "fine" } }],
      },
    ]);
    expect(lists(text).size).toBe(0);
  });

  it("does not take a book for read that is on another shelf, unless that says you gave up on it", () => {
    const text = goodreadsFile([
      { id: 1, title: "A", shelf: "to-read", rating: 4 },
      { id: 2, title: "B", shelf: "currently-reading" },
      { id: 3, title: "C", shelf: "on-hold" },
      { id: 4, title: "D", shelf: "abandoned", rating: 1 },
    ]);
    expect(entries(text).map(({ id, date, title, links }) => [id, date, title, links?.[0]?.detail?.progress])).toEqual([["read:4", "unknown", "Stopped reading D", "abandoned"]]);
    expect(lists(text).get("Abandoned")?.items).toEqual([{ thing: "book:4", added: "2020-01-01", note: "1 of 5 stars.", reaction: "disliked" }]);
  });

  it("makes lists of the shelves you are on and tags of the others", () => {
    const text = goodreadsFile([
      { id: 1, title: "A", shelf: "to-read", shelves: "to-read, sci-fi", added: "2021/01/01" },
      { id: 2, title: "B", shelf: "currently-reading", shelves: "currently-reading", owned: 1 },
      { id: 3, title: "C", shelf: "did-not-finish", shelves: "did-not-finish", read: "2022/02/02" },
      { id: 4, title: "D", shelf: "on-hold", shelves: "on-hold" },
      { id: 5, title: "E", read: "2022/02/02", shelves: "favorites, book-club", places: "favorites (#2), book-club (#1)", rating: 5 },
      { id: 6, title: "F", read: "2022/02/03", shelves: "favorites", places: "favorites (#1)" },
    ]);
    const made = lists(text);
    expect([...made.values()].map(({ name, ticksOff, ranked, items }) => ({ name, ticksOff, ranked, books: items.map(({ thing }) => thing) }))).toEqual([
      { name: "To read", ticksOff: true, ranked: undefined, books: ["book:1"] },
      { name: "Reading now", ticksOff: true, ranked: undefined, books: ["book:2"] },
      { name: "Did not finish", ticksOff: undefined, ranked: undefined, books: ["book:3"] },
      { name: "On hold", ticksOff: undefined, ranked: undefined, books: ["book:4"] },
      { name: "Favorite books", ticksOff: undefined, ranked: true, books: ["book:6", "book:5"] },
    ]);
    expect([...things(text).values()].map(({ tags }) => tags)).toEqual([["sci-fi"], ["owned"], undefined, undefined, ["book-club"], undefined]);
    expect(entries(text).map(({ title, links }) => [title, links?.[0]?.detail?.progress])).toEqual([
      ["Stopped reading C", "abandoned"],
      ["Read E", "finished"],
      ["Read F", "finished"],
    ]);
  });

  it("keeps the order of a shelf you sorted, and has the newest on top of one you did not", () => {
    const shelf = (places: number[]) =>
      goodreadsFile(places.map((at, index) => ({ id: index + 1, title: `Book ${index + 1}`, shelf: "to-read", shelves: "to-read", places: `to-read (#${at})`, added: `2021/01/0${index + 1}` })));
    const order = (text: string) => lists(text).get("To read")?.items.map(({ thing }) => thing);
    expect(order(shelf([1, 2, 3]))).toEqual(["book:3", "book:2", "book:1"]);
    expect(order(shelf([2, 3, 1]))).toEqual(["book:3", "book:1", "book:2"]);
  });
});
