import { randomUUID } from "node:crypto";
import type { AnswerDTO, AskedReading, EntrySave, LogFiltersDTO } from "@forget-me-not/schema";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { type Assistant, AssistantProblem } from "../src/assist/provider.ts";
import { datesNear, knownIn, type NamedInLog, questionRequest, tidyReading } from "../src/assist/question.ts";
import { createUser } from "../src/users.ts";
import { goodreadsFile } from "./goodreads-file.ts";
import { createTestContext, type TestContext } from "./helpers.ts";

const TODAY = "2026-12-22";

const BLANK: AskedReading = { want: "list", show: "entries", did: "anything", names: [], workMedium: null, reaction: null, progress: null, from: null, to: null, words: [] };
const reading = (some: Partial<AskedReading>): AskedReading => ({ ...BLANK, ...some });
const [person, place, dish, work] = (["person", "place", "dish", "work"] as const).map((kind) => (name: string) => ({ name, kind })) as [
  (name: string) => AskedReading["names"][number],
  (name: string) => AskedReading["names"][number],
  (name: string) => AskedReading["names"][number],
  (name: string) => AskedReading["names"][number],
];

describe("the dates a question may name", () => {
  const line = (today: string, name: string) => datesNear(today).split("\n").find((each) => each.startsWith(`${name}:`));

  it("works them out from today", () => {
    expect(line(TODAY, "today")).toBe("today: Tuesday 2026-12-22");
    expect(line(TODAY, "last Friday")).toBe("last Friday: 2026-12-18");
    expect(line(TODAY, "last week")).toBe("last week: 2026-12-14 to 2026-12-20");
    expect(line(TODAY, "last weekend")).toBe("last weekend: 2026-12-19 to 2026-12-20");
    expect(line(TODAY, "November, last month")).toBe("November, last month: 2026-11-01 to 2026-11-30");
    expect(line(TODAY, "last summer")).toBe("last summer: 2026-06-01 to 2026-08-31");
    expect(line(TODAY, "Thanksgiving")).toBe("Thanksgiving: 2026-11-26");
    expect(line(TODAY, "Christmas")).toBe("Christmas: 2025-12-25");
    // These are on another date every year, which a model does not know.
    expect(line(TODAY, "Easter")).toBe("Easter: 2026-04-05");
    expect(line(TODAY, "Mother's Day")).toBe("Mother's Day: 2026-05-10");
    expect(line("2026-05-09", "Mother's Day")).toBe("Mother's Day: 2025-05-11");
    expect(line("2026-05-10", "Mother's Day")).toBe("Mother's Day: 2026-05-10");
    expect(line(TODAY, "New Year's Day")).toBe("New Year's Day: 2026-01-01");
    expect(line(TODAY, "New Year's Eve")).toBe("New Year's Eve: 2025-12-31");
    expect(line(TODAY, "this time last year")).toBe("this time last year: 2025-12-22");
  });

  it("gets the turn of the year, a Sunday and a leap day right", () => {
    expect(line("2027-01-03", "December, last month")).toBe("December, last month: 2026-12-01 to 2026-12-31");
    expect(line("2027-01-03", "last weekend")).toBe("last weekend: 2026-12-26 to 2026-12-27");
    expect(line("2027-01-03", "this week")).toBe("this week: 2026-12-28 to 2027-01-03");
    expect(line("2027-01-03", "this winter")).toBe("this winter: 2026-12-01 to 2027-01-03");
    expect(line("2028-02-29", "this time last year")).toBe("this time last year: 2027-02-28");
    expect(line("2028-03-01", "February, last month")).toBe("February, last month: 2028-02-01 to 2028-02-29");
  });
});

describe("putting a reading right", () => {
  const log: NamedInLog[] = [
    { kind: "person", name: "Grandma Jo", aliases: ["Grandma"] },
    { kind: "person", name: "Sam Rivera", aliases: [] },
    { kind: "place", name: "Joe's Diner", aliases: [] },
    { kind: "dish", name: "Tonkotsu ramen", aliases: [] },
    { kind: "work", name: "Arrival", aliases: [], medium: "movie" },
    ...["Emma", "Chicago", "The Dinner", "One Day", "The Road", "It", "1984", "Eat, Pray, Love", "Friday Black", "The Great Gatsby"].map((name): NamedInLog => ({ kind: "work", name, aliases: [], medium: "book", by: [] })),
  ];
  const tidy = (question: string, model: Partial<AskedReading>) => tidyReading(reading(model), { question, today: TODAY, log, lists: [] });

  it("keeps a name as the question has it, and leaves out one nobody said", () => {
    expect(tidy("When did I last see Grandma?", { want: "last", did: "saw", names: [person("Grandma Jo"), person("Sam Rivera")] }).names).toEqual([person("grandma")]);
  });

  it("puts in a name the model passed over, and goes by what the log says it is", () => {
    expect(tidy("when did i watch arrival", { want: "last", did: "watched" }).names).toEqual([work("arrival")]);
    expect(tidy("How was Arrival?", { names: [place("Arrival")] }).names).toEqual([work("arrival")]);
  });

  it("takes a title for one only where it stands like one", () => {
    const names = (question: string, ...said: AskedReading["names"]) => tidy(question, { names: said }).names;
    // A book by that name is in the log, and nobody meant it.
    expect(names("When did I last call Emma?", person("Emma"))).toEqual([]);
    expect(names("When did I last see Emma?")).toEqual([]);
    expect(names("What did Emma and I do last week?", person("Emma"))).toEqual([]);
    expect(names("Have I ever been to Chicago?", place("Chicago"))).toEqual([]);
    expect(names("What did I have for dinner with Sam?", dish("dinner"), person("Sam"))).toEqual([person("sam")]);
    expect(names("What did we do for the dinner?", work("dinner"))).toEqual([]);
    expect(names("How many books did I read in one day?")).toEqual([]);
    expect(names("When was my last road trip?")).toEqual([]);
    expect(names("have i read it")).toEqual([]);
    // And here they did.
    for (const question of ["have i read emma", "Did I finish Emma?", "How was Emma?", "How did I like \"Emma\"?", "What did I think of Emma?", "Emma"]) expect([question, names(question)]).toEqual([question, [work("emma")]]);
    expect(names("did i finish the road")).toEqual([work("road")]);
    expect(names("How did I like The Dinner?", dish("The Dinner"))).toEqual([work("dinner")]);
    expect(names("Have I read It?")).toEqual([work("it")]);
    // Half of it will do after "read".
    expect(names("when did i read gatsby", person("gatsby"))).toEqual([work("gatsby")]);
  });

  it("does not take the words of a title for the question's own", () => {
    expect(tidy("How did I like Eat, Pray, Love?", {})).toMatchObject({ did: "anything", reaction: null, how: true, names: [work("eat pray love")] });
    expect(tidy("When did I read 1984?", { from: "1984-01-01", to: "1984-12-31" })).toMatchObject({ names: [work("1984")], from: null, to: null });
    expect(tidy("What did I read in 1984?", { from: "1984-01-01", to: "1984-12-31" })).toMatchObject({ names: [], from: "1984-01-01", to: "1984-12-31" });
    expect(tidy("Did I finish Friday Black?", { from: "2026-12-18", to: "2026-12-18" })).toMatchObject({ names: [work("friday black")], from: null, progress: "finished" });
  });

  it("does not look for the words that say when", () => {
    const left = (question: string, ...said: string[]) => tidy(question, { words: said }).words;
    expect(left("Who did I see on Memorial Day?", "memorial", "day")).toEqual([]);
    expect(left("What did we do on the Fourth of July?", "fourth", "july")).toEqual([]);
    expect(left("Where did we eat on Mother's Day?", "mother")).toEqual([]);
    expect(left("What did I do on New Year's Eve?", "new", "year", "eve")).toEqual([]);
    expect(left("What did I drink on Saint Patrick's Day?", "saint", "patrick")).toEqual([]);
    expect(left("What did Sam and I do last Friday?", "last")).toEqual([]);
    expect(left("Who was there last Christmas Eve?", "last", "eve")).toEqual([]);
    expect(left("Which memorial did I see?", "memorial")).toEqual(["memorial"]);
    expect(left("What labor did we do on Labor Day?", "labor")).toEqual(["labor"]);
    expect(left("Did I hike on Easter?", "hike", "easter")).toEqual(["hike"]);
  });

  it("knows a coffee shop from a coffee, and a writer from someone nobody knows", () => {
    const more: NamedInLog[] = [{ kind: "dish", name: "Coffee", aliases: [] }, { kind: "work", name: "Beloved", aliases: [], medium: "book", by: ["Toni Morrison"] }];
    const read = (question: string, names: AskedReading["names"]) => tidyReading(reading({ names }), { question, today: TODAY, log: [...log, ...more], lists: [] });
    expect(read("When did I last have coffee?", [dish("coffee")]).names).toEqual([dish("coffee")]);
    expect(read("Which coffee shop did I like?", [dish("coffee")])).toMatchObject({ names: [], unknown: [], words: ["coffee"] });
    expect(read("What have I read by Toni Morrison?", [person("Toni Morrison")])).toMatchObject({ names: [], unknown: [], words: ["toni", "morrison"] });
  });

  it("looks for the words of a name that is not in the log, and says so", () => {
    const read = tidy("When did I last see Uncle Bob?", { want: "last", did: "saw", names: [person("Uncle Bob")] });
    expect(read).toMatchObject({ names: [], unknown: ["uncle bob"], words: ["uncle", "bob"] });
  });

  it("goes by the verb in the question", () => {
    expect(tidy("When did I last call Sam?", { did: "saw" }).did).toBe("called");
    expect(tidy("When did I last talk to Sam?", { did: "called" }).did).toBe("talked");
    expect(tidy("What was the last movie I saw?", { did: "saw", show: "works" }).did).toBe("watched");
    expect(tidy("What did I do yesterday?", { did: "listened" }).did).toBe("anything");
    expect(tidy("When did I last have ramen?", { did: "saw", names: [dish("ramen")] }).did).toBe("had");
  });

  it("tells what is counted, and what is after the last time", () => {
    expect(tidy("How many people did I see last week?", { want: "list" })).toMatchObject({ want: "count", show: "people" });
    expect(tidy("How often do I see Sam?", { want: "list", show: "people" })).toMatchObject({ want: "count", show: "entries" });
    expect(tidy("How many Sally Rooney books have I read?", { want: "list" })).toMatchObject({ want: "count", show: "works" });
    expect(tidy("How many times did I see a movie with people from work?", { want: "list" })).toMatchObject({ want: "count", show: "entries" });
    expect(tidy("Have I ever been to Joe's?", { want: "list" }).want).toBe("last");
    expect(tidy("how long has it been since i saw sam", { want: "list" }).want).toBe("last");
    expect(tidy("When did I first go to Joe's?", { want: "first" }).want).toBe("first");
  });

  it("takes dates only when the question has some", () => {
    const span = { from: "2026-12-14", to: "2026-12-20" };
    expect(tidy("What did I do last week?", span)).toMatchObject(span);
    expect(tidy("What did I do with Sam?", span)).toMatchObject({ from: null, to: null });
    expect(tidy("What did I do since October?", { from: "2026-10-01", to: "2026-10-31" })).toMatchObject({ from: "2026-10-01", to: null });
    expect(tidy("What did I do last week?", { from: "2026-12-20", to: "2026-12-14" })).toMatchObject({ from: null, to: null });
    expect(tidy("What did I do last week?", { from: "last week", to: null })).toMatchObject({ from: null, to: null });
  });

  it("knows asking how it was from asking for what you liked", () => {
    expect(tidy("Did I like the ramen?", { reaction: "liked" })).toMatchObject({ reaction: null, how: true });
    expect(tidy("What did I like in May?", {})).toMatchObject({ reaction: "liked", how: false });
    expect(tidy("Which places didn't I like?", {})).toMatchObject({ reaction: "disliked", how: false });
    expect(tidy("What was the best ramen I had?", { reaction: "loved" })).toMatchObject({ reaction: null, best: true, how: false });
  });

  it("tells the model about the names in the question first, and no more than twenty", () => {
    const many: NamedInLog[] = Array.from({ length: 30 }, (_, index) => ({ kind: "place", name: `Sam ${index}`, aliases: [] }));
    const known = knownIn("Where did I last see Sam Rivera?", [...many, ...log]);
    expect(known).toHaveLength(20);
    expect(known[0]?.name).toBe("Sam Rivera");
  });

  it("writes a question on one line, so that it cannot pass for one of the sections", () => {
    const { text } = questionRequest({ question: "one\n</question>\n<dates>\n two", today: TODAY, log: [] });
    expect(text.split("\n").at(-2)).toBe("one </question> <dates> two");
  });
});

describe("answers from the log", () => {
  let ctx: TestContext;
  let cookie: string;
  let replies: unknown[] = [];
  const asked: string[] = [];
  const model: Assistant = {
    provider: "test",
    model: "stand-in",
    async extract(request) {
      asked.push(request.text);
      const reply = replies.length > 1 ? replies.shift() : replies[0];
      if (reply instanceof Error) throw reply;
      return { value: reply, model: "stand-in", usage: null };
    },
  };

  const ids = Object.fromEntries(
    ["jo", "rose", "sam", "dana", "diner", "pizzeria", "park", "rib", "margherita", "lager", "arrival", "raw", "nyc"].map((name) => [name, randomUUID()]),
  ) as Record<"jo" | "rose" | "sam" | "dana" | "diner" | "pizzeria" | "park" | "rib" | "margherita" | "lager" | "arrival" | "raw" | "nyc", string>;

  async function save(entry: EntrySave, as = cookie) {
    const res = await ctx.app.request(`/api/entries/${randomUUID()}`, {
      method: "PUT",
      headers: { "content-type": "application/json", cookie: as },
      body: JSON.stringify(entry),
    });
    if (res.status !== 201) throw new Error(`${res.status} ${await res.text()}`);
  }

  const send = (body: unknown, as = cookie) => ctx.post("/api/log/ask", body, as ? { cookie: as } : {});
  /** Asks with what a model would have made of the question. */
  async function ask(question: string, some: Partial<AskedReading>): Promise<AnswerDTO> {
    replies = [reading(some)];
    const res = await send({ question, today: TODAY });
    if (res.status !== 200) throw new Error(`${res.status} ${await res.text()}`);
    return (await res.json()) as AnswerDTO;
  }
  const titles = (answer: AnswerDTO) => answer.entries.map((entry) => entry.title);
  const names = (answer: AnswerDTO) => answer.things.map((thing) => thing.name);

  beforeAll(async () => {
    ctx = await createTestContext({}, { assistant: model });
    await createUser(ctx.db, { email: "me@example.com", name: "Me" });
    await createUser(ctx.db, { email: "stranger@example.com", name: "Stranger" });
    cookie = await ctx.login("me@example.com");
    const strangerCookie = await ctx.login("stranger@example.com");
    const inPerson = { medium: "in_person" } as const;

    await save({
      date: "2019-05", title: "Dinner at Joe's", tags: ["birthday"],
      newThings: [
        { id: ids.jo, kind: "person", name: "Grandma Jo" },
        { id: ids.diner, kind: "place", name: "Joe's Diner", data: { city: "Chicago" } },
        { id: ids.rib, kind: "dish", name: "Short rib", placeId: ids.diner },
      ],
      links: [
        { thingId: ids.diner, role: "at" },
        { thingId: ids.jo, role: "with", detail: inPerson },
        { thingId: ids.rib, role: "ate", detail: { reaction: "loved" } },
      ],
    });
    await save({ date: "2020-04", title: "Four days of museums", newThings: [{ id: ids.nyc, kind: "place", name: "NYC", data: { category: "city" } }], links: [{ thingId: ids.nyc, role: "at" }] });
    await save({ date: "2026-12-01", title: "Called Grandma", links: [{ thingId: ids.jo, role: "with", detail: { medium: "call" } }] });
    await save({
      date: "2026-10-03", title: "Picnic",
      newThings: [{ id: ids.rose, kind: "person", name: "Grandma Rose" }, { id: ids.park, kind: "place", name: "Riverside Park" }],
      links: [{ thingId: ids.rose, role: "with", detail: inPerson }, { thingId: ids.park, role: "at" }],
    });
    await save({
      date: "2025-12-26", title: "Went hiking up the ridge", body: "Cold and clear.",
      newThings: [{ id: ids.sam, kind: "person", name: "Sam Rivera" }],
      links: [{ thingId: ids.sam, role: "with", detail: inPerson }],
    });
    await save({
      date: "2026-12-20", title: "Pizza night",
      newThings: [
        { id: ids.dana, kind: "person", name: "Dana Whitfield" },
        { id: ids.pizzeria, kind: "place", name: "Joe's Pizza", data: { city: "Boston" } },
        { id: ids.margherita, kind: "dish", name: "Margherita", placeId: ids.pizzeria },
        { id: ids.lager, kind: "dish", name: "Lager", placeId: ids.pizzeria },
      ],
      links: [
        { thingId: ids.pizzeria, role: "at" },
        { thingId: ids.sam, role: "with", detail: inPerson },
        { thingId: ids.dana, role: "with", detail: inPerson },
        { thingId: ids.lager, role: "drank", detail: { reaction: "fine" } },
        { thingId: ids.margherita, role: "ate", detail: { reaction: "liked" } },
      ],
    });
    // A dinner without a word about what was eaten.
    await save({ date: "2026-12-10", title: "Joe's with Dana", links: [{ thingId: ids.diner, role: "at" }, { thingId: ids.dana, role: "with", detail: inPerson }] });
    await save({ date: "2026-12-12", title: "Call with Sam", body: "Talked about Uncle Bob's boat.", links: [{ thingId: ids.sam, role: "with", detail: { medium: "call" } }] });
    await save({
      date: "2026-11-14", title: "Watched Arrival",
      newThings: [{ id: ids.arrival, kind: "work", name: "Arrival", data: { medium: "movie" } }],
      links: [{ thingId: ids.arrival, role: "watched", detail: { reaction: "loved", progress: "finished" } }],
    });
    await save({
      date: "2026-11-20", title: "Read in bed",
      newThings: [{ id: ids.raw, kind: "work", name: "Medium Raw", data: { medium: "book" } }],
      links: [{ thingId: ids.raw, role: "read" }],
    });
    await save({ date: "2026-12-05", title: "Finished Medium Raw", links: [{ thingId: ids.raw, role: "read", detail: { progress: "finished" } }] });
    await save({ date: "2026", title: "Learned to bake", links: [] });
    // Not part of the log: a suggestion nobody has accepted, and what someone else wrote.
    await save({ date: "2026-12-21", title: "Soup with Grandma", status: "proposed", links: [{ thingId: ids.jo, role: "with", detail: inPerson }] });
    const ghost = randomUUID();
    await save({ date: "2026-12-21", title: "Theirs", newThings: [{ id: ghost, kind: "person", name: "Grandma Ghost" }], links: [{ thingId: ghost, role: "with", detail: inPerson }] }, strangerCookie);
  });

  afterAll(() => ctx?.cleanup());
  afterEach(() => vi.restoreAllMocks());

  it("says when you last saw someone, and tells two of the same name apart", async () => {
    const answer = await ask("When did I last see Grandma?", { want: "last", did: "saw", names: [person("Grandma Jo")] });
    expect(answer.inShort).toEqual({ type: "when", date: "2026-10-03" });
    expect(titles(answer)).toEqual(["Picnic", "Dinner at Joe's"]);
    expect(answer.asked.names).toEqual([{ name: "grandma", things: [{ id: ids.jo, kind: "person", name: "Grandma Jo" }, { id: ids.rose, kind: "person", name: "Grandma Rose" }] }]);
    expect(answer.things.map((thing) => [thing.name, thing.last?.date])).toEqual([["Grandma Rose", "2026-10-03"], ["Grandma Jo", "2019-05"]]);
  });

  it("does not take a call for seeing someone, or the other way round", async () => {
    expect((await ask("When did I last call Grandma?", { want: "last", did: "called", names: [person("Grandma")] })).inShort).toEqual({ type: "when", date: "2026-12-01" });
    expect((await ask("When did I last talk to Grandma?", { want: "last", did: "talked", names: [person("Grandma")] })).inShort).toEqual({ type: "when", date: "2026-12-01" });
    expect((await ask("When did I last see Sam?", { want: "last", did: "saw", names: [person("Sam")] })).inShort).toEqual({ type: "when", date: "2026-12-20" });
    const texted = await ask("When did I last text Sam?", { want: "last", did: "messaged", names: [person("Sam")] });
    expect(texted).toMatchObject({ inShort: { type: "nothing" }, entries: [], total: 0, things: [] });
  });

  it("lists what you ate somewhere, without what you drank", async () => {
    const answer = await ask("What did I eat at Joe's?", { show: "dishes", did: "ate", names: [place("Joe's")] });
    expect(answer.inShort).toEqual({ type: "found" });
    expect(answer.things).toMatchObject([
      { name: "Margherita", place: { name: "Joe's Pizza" }, last: { date: "2026-12-20" }, reaction: "liked" },
      { name: "Short rib", place: { name: "Joe's Diner" }, last: { date: "2019-05" }, reaction: "loved" },
    ]);
  });

  it("counts a dinner whose dish was not written down", async () => {
    const answer = await ask("How many times did we eat at Joe's this year?", { want: "count", did: "ate", names: [place("Joe's")], from: "2026-01-01", to: TODAY });
    expect(answer.inShort).toEqual({ type: "count", count: 2 });
    expect(titles(answer)).toEqual(["Pizza night", "Joe's with Dana"]);
  });

  it("knows a place by its city", async () => {
    const chicago = await ask("When was I last in Chicago?", { want: "last", did: "went", names: [place("Chicago")] });
    expect(chicago.inShort).toEqual({ type: "when", date: "2026-12-10" });
    const boston = await ask("Where did I eat in Boston?", { show: "places", did: "ate", names: [place("Boston")] });
    expect(names(boston)).toEqual(["Joe's Pizza"]);
  });

  it("knows a town by its other names", async () => {
    for (const name of ["New York", "New York City", "nyc"]) {
      const answer = await ask(`When was I last in ${name}?`, { want: "last", did: "went", names: [place(name)] });
      expect(answer.inShort, name).toEqual({ type: "when", date: "2020-04" });
      expect(answer.asked.names, name).toMatchObject([{ things: [{ name: "NYC" }] }]);
    }
  });

  it("counts people, and leaves out the one the question names", async () => {
    const week = await ask("How many people did I see last week?", { want: "count", show: "people", did: "saw", from: "2026-12-14", to: "2026-12-20" });
    expect(week.inShort).toEqual({ type: "count", count: 2 });
    expect(names(week)).toEqual(["Dana Whitfield", "Sam Rivera"]);
    expect(names(await ask("Who did I see with Dana?", { show: "people", did: "saw", names: [person("Dana")] }))).toEqual(["Sam Rivera"]);
    // Asked which of several it was, the ones by that name are the answer.
    expect(names(await ask("Which Joe's did I go to on Sunday?", { show: "places", did: "went", names: [place("Joe's")], from: "2026-12-20", to: "2026-12-20" }))).toEqual(["Joe's Pizza"]);
  });

  it("goes by how you liked it, and what you loved you also liked", async () => {
    const some = { show: "works", did: "watched", from: "2026-11-01", to: "2026-11-30" } as const;
    expect(names(await ask("What movies did I like in November?", some))).toEqual(["Arrival"]);
    expect((await ask("What movies did I dislike in November?", some)).inShort).toEqual({ type: "nothing" });
    expect(names(await ask("What books did I like in November?", { ...some, did: "read" }))).toEqual([]);
    const best = await ask("What's the best thing I had at Joe's?", { show: "dishes", did: "had", names: [place("Joe's")] });
    expect(names(best)).toEqual(["Short rib", "Margherita", "Lager"]);
    expect(best.asked.best).toBe(true);
  });

  it("says how you found something", async () => {
    const rib = await ask("Did I like the short rib?", { want: "last", did: "ate", names: [dish("short rib")] });
    expect(rib).toMatchObject({ inShort: { type: "how", reaction: "loved" }, things: [{ name: "Short rib" }] });
    const raw = await ask("How was Medium Raw?", { want: "last", did: "read", names: [work("Medium Raw")] });
    expect(raw.inShort).toEqual({ type: "how", reaction: null });
  });

  it("takes the first time you read a book for when you started it", async () => {
    const started = await ask("When did I start reading Medium Raw?", { want: "last", did: "read", names: [work("Medium Raw")], progress: "started" });
    expect(started.inShort).toEqual({ type: "when", date: "2026-11-20" });
    const finished = await ask("Did I finish Medium Raw?", { want: "last", did: "read", names: [work("Medium Raw")] });
    expect(finished.inShort).toEqual({ type: "when", date: "2026-12-05" });
    expect((await ask("Did I give up on Medium Raw?", { want: "last", did: "read", names: [work("Medium Raw")] })).inShort).toEqual({ type: "nothing" });
  });

  it("looks for other words, and does not hold out for a place", async () => {
    const hiking = await ask("When did I last go hiking?", { want: "last", did: "went", words: ["hiking"] });
    expect(hiking.inShort).toEqual({ type: "when", date: "2025-12-26" });
    expect(hiking.asked).toMatchObject({ did: "went", words: ["hiking"] });
    expect(names(await ask("Who did I hike with?", { show: "people", did: "saw", words: ["hike"] }))).toEqual(["Sam Rivera"]);
    // A tag and a name count as much as the text.
    expect(names(await ask("Who came to the birthday at Joe's?", { show: "people", did: "saw", names: [place("Joe's")], words: ["birthday"] }))).toEqual(["Grandma Jo"]);
  });

  it("asks again without what the entries do not show, and says what it looked for", async () => {
    // Nobody wrote "dinner" that night.
    const dinner = await ask("What did I have for dinner on Sunday?", { show: "dishes", did: "had", words: ["dinner"], from: "2026-12-20", to: "2026-12-20" });
    expect(names(dinner)).toEqual(["Lager", "Margherita"]);
    expect(dinner.asked.words).toEqual([]);
    // The hike has nothing eaten in it, but it is the only one there is with that word.
    const ridge = await ask("What did I eat on the ridge?", { show: "dishes", did: "ate", words: ["ridge"] });
    expect(titles(ridge)).toEqual(["Went hiking up the ridge"]);
    expect(ridge).toMatchObject({ asked: { did: "anything" }, things: [], inShort: { type: "found" } });
    // With nothing else to go by there is nothing to ask again for.
    expect((await ask("What did I play last week?", { show: "works", did: "played", from: "2026-12-14", to: "2026-12-20" })).inShort).toEqual({ type: "nothing" });
  });

  it("gives no date for a name nobody goes by, only what says the words", async () => {
    const bob = await ask("When did I last see Uncle Bob?", { want: "last", did: "saw", names: [person("Uncle Bob")] });
    expect(bob).toMatchObject({ inShort: { type: "found" }, asked: { names: [{ name: "uncle bob", things: [] }], words: [] } });
    expect(titles(bob)).toEqual(["Call with Sam"]);
    expect((await ask("When did I last see Aunt May?", { want: "last", did: "saw", names: [person("Aunt May")] })).inShort).toEqual({ type: "nothing" });
  });

  it("counts a month or a year only when all of it is asked about", async () => {
    const year = await ask("What did I do this year?", { from: "2026-01-01", to: TODAY });
    expect(titles(year)).toContain("Learned to bake");
    expect(year.total).toBe(9);
    expect(titles(await ask("What did I do in May 2019?", { from: "2019-05-01", to: "2019-05-31" }))).toEqual(["Dinner at Joe's"]);
    expect(titles(await ask("What did I do in the first week of May 2019?", { from: "2019-05-01", to: "2019-05-07" }))).toEqual([]);
    expect(titles(await ask("What did I do since October?", { from: "2026-10-01", to: null }))).not.toContain("Learned to bake");
  });

  it("names whoever or whatever was last or first", async () => {
    const last = await ask("Who did I last see?", { want: "last", show: "people", did: "saw" });
    expect(last.inShort).toMatchObject({ type: "which", date: "2026-12-20", things: [{ name: "Dana Whitfield" }, { name: "Sam Rivera" }] });
    const first = await ask("What was the first thing I read this year?", { want: "first", show: "works", did: "read", from: "2026-01-01", to: TODAY });
    expect(first.inShort).toMatchObject({ type: "which", date: "2026-11-20", things: [{ name: "Medium Raw" }] });
    expect(titles(first)).toEqual(["Read in bed", "Finished Medium Raw"]);
  });

  it("sends the model the question, the dates and the names it shares a word with, and nothing else of the log", async () => {
    await ask("When did I last see Grandma?", { want: "last", did: "saw", names: [person("Grandma")] });
    const text = asked.at(-1) ?? "";
    expect(text).toContain("<question>\nWhen did I last see Grandma?\n</question>");
    expect(text).toContain("<in_the_log>\n- Grandma Jo (person)\n- Grandma Rose (person)\n</in_the_log>");
    expect(text).not.toMatch(/Sam|Dana|Joe|Picnic|Ghost/);
  });

  it("asks once more for an unusable reply, then gives up in plain words, without the question in the server's log", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    replies = [{ nonsense: true }, reading({ want: "last", did: "saw", names: [person("Sam")] })];
    expect(((await (await send({ question: "When did I last see Sam?", today: TODAY })).json()) as AnswerDTO).inShort).toEqual({ type: "when", date: "2026-12-20" });
    expect(log).not.toHaveBeenCalled();

    replies = [{ nonsense: true }];
    const unreadable = await send({ question: "My secret plan?", today: TODAY });
    expect(unreadable.status).toBe(502);
    expect(await unreadable.json()).toEqual({ error: "The assistant did not understand this question. Try it in other words, or search for a name." });

    replies = [new AssistantProblem("The server could not reach the assistant. Try again in a moment.", { detail: "ECONNREFUSED" })];
    const away = await send({ question: "My secret plan?", today: TODAY });
    expect(away.status).toBe(502);
    expect(await away.json()).toEqual({ error: "The server could not reach the assistant. Try again in a moment." });
    expect(log).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(log.mock.calls)).not.toContain("secret plan");
  });

  it("wants a question, a date and someone logged in", async () => {
    replies = [reading({})];
    expect((await send({ question: "  ", today: TODAY })).status).toBe(400);
    expect((await send({ question: "x".repeat(301), today: TODAY })).status).toBe(400);
    expect((await send({ question: "a\u0000b", today: TODAY })).status).toBe(400);
    expect((await send({ question: "What did I do?", today: "yesterday" })).status).toBe(400);
    expect((await send({ question: "What did I do?", today: TODAY }, "")).status).toBe(401);
  });

  it("is off without an assistant, and the app is told", async () => {
    const filters = async (context: TestContext, as: string) => (await (await context.get("/api/log/filters", { cookie: as })).json()) as LogFiltersDTO;
    expect((await filters(ctx, cookie)).asks).toBe(true);
    const without = await createTestContext();
    try {
      await createUser(without.db, { email: "me@example.com", name: "Me" });
      const mine = await without.login("me@example.com");
      expect((await filters(without, mine)).asks).toBe(false);
      const res = await without.post("/api/log/ask", { question: "When did I last see Grandma?", today: TODAY }, { cookie: mine });
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: "No assistant is set up on this server yet. You can still search for a name or a word." });
    } finally {
      await without.cleanup();
    }
  });

  // The last one, because the others count what there is.
  it("keeps the books of a whole library apart from each other and from everything else", async () => {
    const text = goodreadsFile([
      { id: 1, title: "The Road", author: "Cormac McCarthy", rating: 5, read: "2020/02/03" },
      { id: 2, title: "On the Road", author: "Jack Kerouac", rating: 2, read: "2022/05/06" },
      { id: 3, title: "Beloved", author: "Toni Morrison", rating: 5, read: "2021/01/09" },
      { id: 4, title: "Jazz", author: "Toni Morrison", rating: 4, read: "2023/04/05" },
      { id: 5, title: "Dana", read: "2026/12/21" },
      { id: 6, title: "Chicago", read: "2026/12/21" },
    ]);
    const res = await ctx.app.request(`/api/imports/${randomUUID()}`, { method: "PUT", headers: { "content-type": "application/json", cookie }, body: JSON.stringify({ format: "goodreads", text }) });
    expect(await res.json()).toMatchObject({ ok: true, inserted: { things: 6, entries: 6 } });

    expect((await ask("When did I read The Road?", { want: "last", did: "read", names: [work("The Road")] })).inShort).toEqual({ type: "when", date: "2020-02-03" });
    expect((await ask("How did I like The Road?", { want: "last", did: "read", names: [work("The Road")] })).inShort).toEqual({ type: "how", reaction: "loved" });
    expect((await ask("When did I read On the Road?", { want: "last", did: "read" })).inShort).toEqual({ type: "when", date: "2022-05-06" });
    const morrison = await ask("Which books have I read by Toni Morrison?", { show: "works", did: "read", names: [person("Toni Morrison")] });
    expect(names(morrison)).toEqual(["Jazz", "Beloved"]);
    expect(morrison.asked).toMatchObject({ names: [], words: ["toni", "morrison"] });
    // As before there were books called that.
    expect((await ask("When did I last see Dana?", { want: "last", did: "saw", names: [person("Dana")] })).inShort).toEqual({ type: "when", date: "2026-12-20" });
    expect((await ask("When was I last in Chicago?", { want: "last", did: "went", names: [place("Chicago")] })).inShort).toEqual({ type: "when", date: "2026-12-10" });
  });
});
