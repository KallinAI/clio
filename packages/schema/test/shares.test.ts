import { describe, expect, it } from "vitest";
import { firstChoices, MOST_SHARED_PHOTOS, namedIn, namesOn, pageOf, type ShareableEntry, shareChoices, type ShareChoices, type ShareLookDTO, spanInWords, wordsOf } from "../src/shares.ts";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const entry = (n: number, its: Partial<ShareableEntry> & { date: string }): ShareableEntry => ({
  id: uuid(n),
  title: `Entry ${n}`,
  body: null,
  where: null,
  whereUnnamed: null,
  who: [],
  photos: [],
  ...its,
});

const lookAt = (entries: ShareableEntry[]): ShareLookDTO => ({ of: { tag: "Lake trip" }, title: "Lake trip", entries, more: false, names: [] });
const pageWith = (entries: ShareableEntry[], change: Partial<ShareChoices> = {}) => pageOf({ ...firstChoices(lookAt(entries)), ...change }, entries);
const photo = (n: number) => ({ id: uuid(n), from: "immich" as const });

const TRIP = [
  entry(1, { date: "2018-11-03", title: "Drove up with Dana", where: "Dana's cabin, Duluth", whereUnnamed: "Duluth", who: ["Dana", "Omar"], photos: [photo(101), photo(102)] }),
  entry(2, { date: "2018-11-03", title: "Campfire", where: "Dana's cabin, Duluth", whereUnnamed: "Duluth", who: ["Dana", "Omar"], photos: [photo(103)] }),
  entry(3, { date: "2018-11-05", title: "Fish fry", body: "Best walleye I ever had. Omar agreed.", where: "Lakeside Grill, Duluth", whereUnnamed: "Lakeside Grill, Duluth" }),
  entry(4, { date: "2018-11-14", title: "Home again" }),
];

describe("a page before anything was chosen", () => {
  it("has dates, towns and photos, but no words of yours and nobody's name", () => {
    const page = pageWith(TRIP);
    expect(page).toEqual({
      title: "Lake trip",
      when: "November 3 to 5, 2018",
      intro: null,
      days: [
        {
          heading: "Saturday, November 3",
          parts: [
            { about: "Duluth", text: null, photos: [photo(101), photo(102)] },
            { about: null, text: null, photos: [photo(103)] },
          ],
        },
        { heading: "Monday, November 5", parts: [{ about: "Lakeside Grill, Duluth", text: null, photos: [] }] },
      ],
    });
    expect(JSON.stringify(page)).not.toMatch(/Dana|Omar|walleye|Campfire|Home again/);
  });

  it("takes no more photos than fit on a page", () => {
    const many = [1, 2, 3].map((n) => entry(n, { date: "2018-11-03", photos: Array.from({ length: 140 }, (_, at) => photo(n * 1000 + at)) }));
    const choices = firstChoices(lookAt(many));
    expect(choices.entries.map(({ photos }) => photos.length)).toEqual([140, 140, MOST_SHARED_PHOTOS - 280]);
    expect(shareChoices.safeParse(choices).success).toBe(true);
  });
});

describe("what you choose", () => {
  const { entries } = firstChoices(lookAt(TRIP));

  it("names people and their places only when you say so", () => {
    const [first] = pageWith(TRIP, { who: true }).days;
    expect(first?.parts.map(({ about }) => about)).toEqual(["Dana's cabin, Duluth · With Dana and Omar", null]);
  });

  it("says a place or a company once a day, also when only the other changes", () => {
    const [cabin, fire] = [TRIP[0]!, TRIP[1]!];
    const about = (...entries: ShareableEntry[]) => pageWith(entries, { who: true }).days.map(({ parts }) => parts.map((part) => part.about));
    expect(about(cabin, { ...fire, who: ["Omar"] })).toEqual([["Dana's cabin, Duluth · With Dana and Omar", "With Omar"]]);
    expect(about(cabin, { ...fire, where: "Duluth" })).toEqual([["Dana's cabin, Duluth · With Dana and Omar", "Duluth"]]);
    expect(about(cabin, { ...fire, where: null }, { ...fire, id: uuid(9) })).toEqual([["Dana's cabin, Duluth · With Dana and Omar", null, "Dana's cabin, Duluth"]]);
    // The next day it is news again.
    expect(about(cabin, { ...fire, date: "2018-11-04" })).toEqual([["Dana's cabin, Duluth · With Dana and Omar"], ["Dana's cabin, Duluth · With Dana and Omar"]]);
  });

  it("says nothing about where when you do not want that", () => {
    expect(pageWith(TRIP, { where: false }).days).toEqual([{ heading: null, parts: [{ about: null, text: null, photos: [photo(101), photo(102)] }, { about: null, text: null, photos: [photo(103)] }] }]);
    expect(pageWith(TRIP, { where: false, who: true }).days[0]?.parts[0]?.about).toBe("With Dana and Omar");
  });

  it("has the words you wrote for it, and the photos you left in", () => {
    const page = pageWith(TRIP, { intro: "  Two weeks at the lake.\n", entries: entries.map((choice, at) => ({ ...choice, text: at === 2 ? " Walleye! " : "", photos: at === 0 ? [uuid(102)] : [] })) });
    expect(page.intro).toBe("Two weeks at the lake.");
    expect(page.days.map(({ parts }) => parts.map(({ text, photos }) => [text, photos.length]))).toEqual([[[null, 1]], [["Walleye!", 0]]]);
  });

  it("goes by date, whatever the order you chose them in", () => {
    expect(pageWith(TRIP, { entries: [...entries].reverse() })).toEqual(pageWith(TRIP));
  });

  it("leaves out what you left out, and what is not there any more", () => {
    const page = pageWith(TRIP, { entries: [...entries.slice(2), { id: uuid(99), text: "Gone since", photos: [] }] });
    expect(page.when).toBe("Monday, November 5, 2018");
    expect(page.days).toEqual([{ heading: null, parts: [{ about: "Lakeside Grill, Duluth", text: null, photos: [] }] }]);
  });

  it("takes no photo that is not on the entry", () => {
    const page = pageWith(TRIP, { entries: [{ id: uuid(1), text: "", photos: [uuid(103), uuid(500)] }] });
    expect(page.days[0]?.parts[0]?.photos).toEqual([]);
  });

  it("needs a title and at least one entry, and has room for so many photos", () => {
    const choices = firstChoices(lookAt(TRIP));
    const problem = (change: Partial<ShareChoices>) => shareChoices.safeParse({ ...choices, ...change }).error?.issues[0]?.message;
    expect(problem({})).toBeUndefined();
    expect(problem({ title: "   " })).toBe("Give the page a title.");
    expect(problem({ entries: [] })).toBe("Leave at least one entry in.");
    expect(problem({ entries: [1, 2].map((n) => ({ id: uuid(n), text: "", photos: Array.from({ length: 200 }, (_, at) => uuid(n * 1000 + at)) })) })).toBe("That is too many photos for one page. 300 fit on it.");
  });
});

describe("dates on a page", () => {
  it("says from when to when, only as exactly as all of it is known", () => {
    expect(spanInWords(["2018-11-03"])).toBe("Saturday, November 3, 2018");
    expect(spanInWords(["2018-11-14", "2018-11-03"])).toBe("November 3 to 14, 2018");
    expect(spanInWords(["2018-11-28", "2018-12-04"])).toBe("November 28 to December 4, 2018");
    expect(spanInWords(["2018-12-28", "2019-01-03"])).toBe("December 28, 2018 to January 3, 2019");
    expect(spanInWords(["2018-11", "2018-11-20"])).toBe("November 2018");
    expect(spanInWords(["2018-11", "2018-12-20"])).toBe("November to December 2018");
    expect(spanInWords(["2018-11", "2019-02"])).toBe("November 2018 to February 2019");
    expect(spanInWords(["2018", "2018-11-20"])).toBe("2018");
    expect(spanInWords(["2018", "2021-01-01", "unknown"])).toBe("2018 to 2021");
    expect(spanInWords(["unknown"])).toBeNull();
    expect(spanInWords([])).toBeNull();
  });

  it("names the year over a day only when there are several", () => {
    const headings = (...dates: string[]) => pageWith(dates.map((date, at) => entry(at, { date, where: `Place ${at}`, whereUnnamed: `Place ${at}` }))).days.map(({ heading }) => heading);
    expect(headings("2018-12-30", "2018-12-31")).toEqual(["Sunday, December 30", "Monday, December 31"]);
    expect(headings("2018-12-31", "2019-01-01")).toEqual(["Monday, December 31, 2018", "Tuesday, January 1, 2019"]);
    expect(headings("2018", "2018-06", "2018-06-02", "unknown")).toEqual(["2018", "June 2018", "Saturday, June 2", "No date"]);
    expect(headings("unknown")).toEqual([null]);
  });
});

describe("names in your words", () => {
  const names = ["Dana", "Sam Rivera", "Sam", "Grandma Jo", "Grandma", "Will", "Mia O'Brien", "J.R."];

  it("finds whoever is named, by the longest name that fits", () => {
    expect(namedIn("Sam Rivera drove, dana slept, and we stopped at Grandma's", names)).toEqual(["Sam Rivera", "dana", "Grandma"]);
    expect(namedIn("With Mia O'Brien and J.R. at the lake", names)).toEqual(["Mia O'Brien", "J.R."]);
  });

  it("does not take a part of a word, or a word that is also a name, for one", () => {
    expect(namedIn("The same Danae and a sample. We will see.", names)).toEqual([]);
    expect(namedIn("Will came too. Dana and Dana's sister", names)).toEqual(["Will", "Dana"]);
    expect(namedIn("Anything", [])).toEqual([]);
  });

  it("says whom a page names, in your words or as having been there", () => {
    const look = { ...lookAt([...TRIP.slice(0, 2), entry(5, { date: "2018-11-06", title: "Pie", who: ["Mia"] })]), names: ["Dana", "Dana Lee", "Omar", "Sam", "Joe"] };
    const choices = firstChoices(look);
    const words = (text: string) => choices.entries.map((choice, at) => (at === 1 ? { ...choice, text } : choice));
    expect(namesOn(choices, look)).toEqual([]);
    expect(namesOn({ ...choices, title: "Dana's lake", intro: "Sam was not there", entries: words("Omar and Dana Lee burned the marshmallows") }, look)).toEqual(["Sam", "Omar", "Dana Lee"]);
    expect(namesOn({ ...choices, who: true, entries: words("omar!") }, look)).toEqual(["Dana", "Omar", "Mia"]);
    // Whoever is only on what you left out is not on the page.
    expect(namesOn({ ...choices, who: true, entries: choices.entries.slice(2) }, look)).toEqual(["Mia"]);
  });
});

it("takes your words from the text, or from the title of a short note", () => {
  expect(TRIP.slice(1, 3).map(wordsOf)).toEqual(["Campfire", "Best walleye I ever had. Omar agreed."]);
  expect(wordsOf({ title: null, body: null })).toBe("");
});
