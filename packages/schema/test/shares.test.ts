import { describe, expect, it } from "vitest";
import { daysAround, firstChoices, MOST_SHARED_PHOTOS, namesOn, pageOf, type ShareableEntry, shareChoices, type ShareChoices, type ShareLookDTO, type ShareOf, versionOf, wordsOf } from "../src/shares.ts";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const entry = (n: number, its: Partial<ShareableEntry> & { date: string }): ShareableEntry => ({
  id: uuid(n),
  at: null,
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
            { entries: 1, about: "Duluth", text: null, photos: [photo(101), photo(102)] },
            { entries: 1, about: null, text: null, photos: [photo(103)] },
          ],
        },
        { heading: "Monday, November 5", parts: [{ entries: 1, about: "Lakeside Grill, Duluth", text: null, photos: [] }] },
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
    expect(pageWith(TRIP, { where: false }).days).toEqual([{ heading: null, parts: [{ entries: 2, about: null, text: null, photos: [photo(101), photo(102), photo(103)] }] }]);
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
    expect(page.days).toEqual([{ heading: null, parts: [{ entries: 1, about: "Lakeside Grill, Duluth", text: null, photos: [] }] }]);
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

describe("more photos of those days", () => {
  const loose = (n: number, date: string, time: string) => ({ id: uuid(n), date, at: `${date}T${time}:00.000Z` });
  /** Each day with what is on it, in order: an entry by its number, loose photos by theirs. */
  const order = (entries: ShareableEntry[], photos: ShareChoices["loose"], change: Partial<ShareChoices> = {}) =>
    pageWith(entries, { loose: photos, ...change }).days.map(({ heading, parts }) => [heading, ...parts.map((part) => (part.entries > 0 ? part.text : part.photos.map(({ id }) => Number(id.slice(-4)))))]);
  const said = (...all: ShareableEntry[]) => ({ entries: all.map(({ id, title }) => ({ id, text: title ?? "", photos: [] })) });

  it("are where they were taken, between the entries, and on days without any", () => {
    const day = [entry(1, { date: "2018-11-03", at: "2018-11-03T15:00:00.000Z" }), entry(2, { date: "2018-11-03", at: "2018-11-03T20:00:00.000Z" }), entry(3, { date: "2018-11-06", at: "2018-11-06T15:00:00.000Z" })];
    const photos = [loose(205, "2018-11-03", "22:00"), loose(202, "2018-11-03", "16:30"), loose(201, "2018-11-03", "09:00"), loose(203, "2018-11-03", "17:00"), loose(206, "2018-11-04", "12:00"), loose(207, "2018-11-08", "12:00")];
    expect(order(day, photos, said(...day))).toEqual([
      ["Saturday, November 3", [201], "Entry 1", [202, 203], "Entry 2", [205]],
      ["Sunday, November 4", [206]],
      ["Tuesday, November 6", "Entry 3"],
      ["Thursday, November 8", [207]],
    ]);
    expect(pageWith(day, { loose: photos }).when).toBe("November 3 to 8, 2018");
  });

  it("come last where nobody knows when an entry was, but before one that was later", () => {
    const [breakfast, sometime, night] = [entry(1, { date: "2018-11-03", at: "2018-11-03T09:00:00.000Z" }), entry(2, { date: "2018-11-03" }), entry(3, { date: "2018-11-03", at: "2018-11-03T23:00:00.000Z" })];
    const noon = [loose(201, "2018-11-03", "12:00")];
    expect(order([sometime], noon, said(sometime))).toEqual([[null, "Entry 2", [201]]]);
    expect(order([breakfast, sometime], noon, said(breakfast, sometime))).toEqual([[null, "Entry 1", "Entry 2", [201]]]);
    expect(order([breakfast, sometime, night], noon, said(breakfast, sometime, night))).toEqual([[null, "Entry 1", "Entry 2", [201], "Entry 3"]]);
  });

  it("are not parted by an entry that has nothing to say there", () => {
    const day = [entry(1, { date: "2018-11-03", at: "2018-11-03T15:00:00.000Z", whereUnnamed: "Duluth" }), entry(2, { date: "2018-11-03", at: "2018-11-03T18:00:00.000Z", whereUnnamed: "Duluth" })];
    const parts = pageWith(day, { loose: [loose(201, "2018-11-03", "16:00"), loose(202, "2018-11-03", "20:00")] }).days[0]?.parts;
    expect(parts?.map(({ about, photos }) => [about, photos.length])).toEqual([["Duluth", 0], [null, 2]]);
    // And they do not make a place news again.
    const [first, second] = day as [ShareableEntry, ShareableEntry];
    expect(pageWith(day, { loose: [loose(201, "2018-11-03", "16:00")], ...said(second) }).days[0]?.parts.map(({ about }) => about)).toEqual([null, "Duluth"]);
    expect(pageWith([first, { ...second, photos: [photo(103)] }], { loose: [loose(201, "2018-11-03", "16:00")] }).days[0]?.parts.map(({ about, photos }) => [about, photos.length])).toEqual([["Duluth", 0], [null, 2]]);
  });

  it("are one row with those of entries nothing is said about, and apart from what is", () => {
    const at = (n: number, time: string, photos: number[]) => entry(n, { date: "2018-11-03", at: `2018-11-03T${time}:00.000Z`, photos: photos.map(photo) });
    const day = [at(1, "10:00", [101, 102]), at(2, "12:00", [102, 103]), at(3, "15:00", [104]), at(4, "18:00", [105])];
    const photos = [loose(201, "2018-11-03", "11:00"), loose(202, "2018-11-03", "16:00"), loose(203, "2018-11-03", "20:00")];
    const text = (n: number, words: string) => ({ entries: day.map(({ id, photos: its }) => ({ id, text: id === uuid(n) ? words : "", photos: its.map((one) => one.id) })), loose: photos });
    const parts = pageWith(day, text(3, "Swam across")).days[0]?.parts;
    expect(parts?.map(({ entries, text: says, photos: its }) => [entries, says, its.map(({ id }) => Number(id.slice(-4)))])).toEqual([
      [2, null, [101, 102, 201, 103]],
      [1, "Swam across", [104]],
      [1, null, [202, 105, 203]],
    ]);
  });

  it("go under their day, after what is known only by its month", () => {
    const year = [entry(1, { date: "2018" }), entry(2, { date: "2018-11" }), entry(3, { date: "unknown" })];
    expect(order(year, [loose(201, "2018-11-01", "12:00"), loose(202, "2017-12-31", "12:00")], said(...year))).toEqual([
      ["Sunday, December 31, 2017", [202]],
      ["2018", "Entry 1"],
      ["November 2018", "Entry 2"],
      ["Thursday, November 1, 2018", [201]],
      ["No date", "Entry 3"],
    ]);
  });

  it("are not there twice when an entry has one by now", () => {
    const has = entry(1, { date: "2018-11-03", photos: [photo(101)] });
    const photos = [loose(101, "2018-11-03", "12:00"), loose(102, "2018-11-03", "13:00")];
    expect(pageWith([has], { loose: photos }).days[0]?.parts.map((part) => part.photos)).toEqual([[photo(101), photo(102)]]);
    expect(pageWith([has], { loose: photos, entries: [{ id: has.id, text: "Swam", photos: [uuid(101)] }] }).days[0]?.parts.map((part) => part.photos)).toEqual([[photo(101)], [photo(102)]]);
    // Left out there, it is still wanted here.
    expect(pageWith([has], { loose: photos, entries: [{ id: has.id, text: "", photos: [] }] }).days[0]?.parts.map((part) => part.photos)).toEqual([[photo(101), photo(102)]]);
  });

  it("count with the others, can be all there is, and need not be known to an app", () => {
    const choices = firstChoices(lookAt(TRIP));
    const many = (count: number) => Array.from({ length: count }, (_, at) => loose(1000 + at, "2018-11-04", "12:00"));
    const problem = (change: object) => shareChoices.safeParse({ ...choices, ...change }).error?.issues[0]?.message;
    expect(problem({ loose: many(MOST_SHARED_PHOTOS - 3) })).toBeUndefined();
    expect(problem({ loose: many(MOST_SHARED_PHOTOS - 2) })).toBe("That is too many photos for one page. 300 fit on it.");
    expect(problem({ loose: many(1), entries: [] })).toBeUndefined();
    const { loose: _, ...before } = choices;
    expect(shareChoices.parse(before)).toEqual(choices);
  });
});

describe("the days to look for more photos on", () => {
  const days = (of: ShareOf, ...dates: string[]) => daysAround({ of, entries: dates.map((date, at) => entry(at, { date })) });
  const TAG = { tag: "Lake trip" };

  it("are the ones in between too when it looks like a trip", () => {
    expect(days(TAG, "2018-11-05", "2018-11-03", "2018-11-03")).toEqual(["2018-11-03", "2018-11-04", "2018-11-05"]);
    expect(days(TAG, "2018-12-30", "2019-01-02")).toEqual(["2018-12-30", "2018-12-31", "2019-01-01", "2019-01-02"]);
    // Four quiet days, and five.
    expect(days(TAG, "2018-11-03", "2018-11-08")).toHaveLength(6);
    expect(days(TAG, "2018-11-03", "2018-11-09")).toEqual(["2018-11-03", "2018-11-09"]);
    // One that lies apart is enough to say that it is something else.
    expect(days({ entries: [uuid(1)] }, "2018-11-03", "2018-11-05", "2019-11-05")).toEqual(["2018-11-03", "2018-11-05", "2019-11-05"]);
  });

  it("are all of the days it is about, but not of a whole year", () => {
    expect(days({ from: "2018-11-01", to: "2018-11-04" }, "2018-11-03")).toEqual(["2018-11-01", "2018-11-02", "2018-11-03", "2018-11-04"]);
    // However far apart its entries are, and also where there are none.
    expect(days({ from: "2018-11-01", to: "2018-11-30" }, "2018-11-02", "2018-11-28")).toHaveLength(30);
    expect(days({ from: "2018-01-01", to: "2018-12-31" }, "2018-11-03", "2018-02-05")).toEqual(["2018-02-05", "2018-11-03"]);
    // Nor of something that happens every few days all year.
    expect(days(TAG, ...Array.from({ length: 30 }, (_, at) => new Date(Date.UTC(2018, 0, 1 + at * 3)).toISOString().slice(0, 10)))).toHaveLength(30);
  });

  it("are none where no day is known", () => {
    expect(days(TAG, "2018-11", "unknown", "2018")).toEqual([]);
    expect(days(TAG)).toEqual([]);
  });
});

describe("dates on a page", () => {
  it("names the year over a day only when there are several", () => {
    const headings = (...dates: string[]) => pageWith(dates.map((date, at) => entry(at, { date, where: `Place ${at}`, whereUnnamed: `Place ${at}` }))).days.map(({ heading }) => heading);
    expect(headings("2018-12-30", "2018-12-31")).toEqual(["Sunday, December 30", "Monday, December 31"]);
    expect(headings("2018-12-31", "2019-01-01")).toEqual(["Monday, December 31, 2018", "Tuesday, January 1, 2019"]);
    expect(headings("2018", "2018-06", "2018-06-02", "unknown")).toEqual(["2018", "June 2018", "Saturday, June 2", "No date"]);
    expect(headings("unknown")).toEqual([null]);
  });
});

describe("names on a page", () => {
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

  it("finds the ones that a place is called after", () => {
    const at = (n: number, where: string, whereUnnamed: string | null, who: string[] = []) => entry(n, { date: `2018-06-0${n}`, where, whereUnnamed, who });
    const look = { ...lookAt([at(1, "Nora's cabin, Moab", "Moab"), at(2, "Theo's Tacos, Moab", "Theo's Tacos, Moab"), at(3, "The Slickrock", "The Slickrock", ["Nora Bell"])]), names: ["June", "Nora", "Nora Bell", "Theo", "Rock"] };
    const choices = firstChoices(look);
    const on = (change: Partial<ShareChoices> = {}) => [JSON.stringify(pageOf({ ...choices, ...change }, look.entries)), namesOn({ ...choices, ...change }, look)] as const;
    // A cabin says only its town. A restaurant goes by its name, whoever is called that too.
    expect(on()[0]).not.toContain("Nora");
    expect(on()[1]).toEqual(["Theo"]);
    expect(on({ who: true })[0]).toContain("Nora's cabin, Moab");
    expect(on({ who: true })[1]).toEqual(["Nora Bell", "Theo"]);
    // Without her on the third day it is still her cabin.
    expect(on({ who: true, entries: choices.entries.slice(0, 1) })[1]).toEqual(["Nora"]);
    expect(on({ where: false })[1]).toEqual([]);
    // It was in June, and that is nobody.
    expect(on()[0]).toContain("June 1");
  });
});

describe("which page you saw", () => {
  const look = { ...lookAt(TRIP), names: ["Dana", "Omar"] };
  const choices = firstChoices(look);
  const now = (its: Partial<ShareLookDTO> = {}, change: Partial<ShareChoices> = {}) => versionOf({ ...choices, ...change }, { ...look, ...its });
  const withFirst = (its: Partial<ShareableEntry>) => ({ entries: [{ ...TRIP[0]!, ...its }, ...TRIP.slice(1)] });

  it("is the same for as long as nothing on it is another", () => {
    expect(now()).toMatch(/^[0-9a-f]{16}$/);
    expect(now()).toBe(now());
    // Nothing of that is on it.
    expect(now(withFirst({ title: "Another title", body: "More words", where: "Omar's cabin, Duluth", who: ["Sam"], at: "2018-11-03T12:00:00.000Z" }))).toBe(now());
    expect(now({ title: "Another tag", names: ["Dana", "Omar", "Sam"] })).toBe(now());
    // A phone and the server make the same of what was typed.
    expect(now({}, { title: " Lake trip " })).toBe(now());
  });

  it("is another one when anything on it is, or whom it names", () => {
    const others = [
      now(withFirst({ whereUnnamed: "Proctor" })),
      now(withFirst({ date: "2018-11-04" })),
      now(withFirst({ photos: [photo(101)] })),
      now(withFirst({ photos: [photo(102), photo(101)] })),
      now({ entries: TRIP.slice(1) }),
      now({}, { title: "Lake trips" }),
      now({}, { intro: "Hello" }),
      now({}, { who: true }),
      now({}, { entries: choices.entries.map((choice) => ({ ...choice, text: "Hello" })) }),
      now({ names: ["Lake"] }),
    ];
    expect(new Set([now(), ...others]).size).toBe(others.length + 1);
    // Said once you put names on it, that place is another one.
    expect(now(withFirst({ where: "Omar's cabin, Duluth" }), { who: true })).not.toBe(now({}, { who: true }));
  });
});

it("takes your words from the text, or from the title of a short note", () => {
  expect(TRIP.slice(1, 3).map(wordsOf)).toEqual(["Campfire", "Best walleye I ever had. Omar agreed."]);
  expect(wordsOf({ title: null, body: null })).toBe("");
});
