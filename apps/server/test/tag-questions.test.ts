import { randomUUID } from "node:crypto";
import type { AnswerDTO, AskedReading, EntrySave, FromTag, NewThing, TagSave } from "@forget-me-not/schema";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { alike, checkAskedTag, saysAll, tagsAsked } from "../src/assist/askedTags.ts";
import { words } from "../src/assist/match.ts";
import { type Assistant, AssistantProblem } from "../src/assist/provider.ts";
import { tidyReading } from "../src/assist/question.ts";
import { TRIAL_TODAY } from "../src/assist/questionTrial.ts";
import { TAG_LOG, TAGS_ASKED, TRIAL_TAG_QUESTIONS, type TrialTagQuestion, UNSEEN_TAG_QUESTIONS, wrongInTagQuestion } from "../src/assist/tagQuestionTrial.ts";
import { TRIAL_LISTS } from "../src/assist/wishTrial.ts";
import { createUser } from "../src/users.ts";
import { createTestContext, type TestContext } from "./helpers.ts";

/** Questions about what a tag says more about: the rules over every made-up question, and the answers out of a log. */

const BLANK: AskedReading = { want: "list", show: "entries", did: "anything", names: [], workMedium: null, reaction: null, progress: null, from: null, to: null, words: [] };
type TagReply = { asks: string; about: number; known: { detail: string; said: string }[]; wanted: string | null };

/** What the reading of a question finds in it: the names of this log, and the time. */
function readingOf({ question, span }: TrialTagQuestion) {
  const said = words(question);
  const names = TAG_LOG.flatMap(({ kind, name, aliases }) => {
    const its = [name, ...aliases, ...(kind === "person" ? [name.split(" ")[0] ?? name] : [])].find((one) => words(one).every((word) => said.includes(word)));
    return its ? [{ kind, name: its }] : [];
  });
  // "Last Christmas" is one day to whoever reads the question. The weeks around it are for the rules.
  const [from, to] = /last christmas/i.test(question) ? ["2025-12-25", "2025-12-25"] : (span ?? [null, null]);
  return tidyReading({ ...BLANK, want: /^how (?:many|often)/i.test(question) ? "count" : "list", names, from, to }, { question, today: TRIAL_TODAY, log: TAG_LOG, lists: TRIAL_LISTS });
}

/** What a model says that gets all of it, or one that leaves out what small ones do. */
function reply(right: TrialTagQuestion, about: number, careless: boolean): TagReply {
  const known = Object.entries(right.known ?? {}).flatMap(([name, said]) => (name.startsWith("?") || (careless && ["me", "us"].includes(said)) ? [] : [{ detail: name, said }]));
  return { asks: "", about, known, wanted: right.wanted?.find((one) => one !== null) ?? null };
}

describe("what a question about a tag is after", () => {
  const all = [...TRIAL_TAG_QUESTIONS, ...UNSEEN_TAG_QUESTIONS].map((right) => [right.question, right] as const);
  it.each(all)("%s", (question, right) => {
    const hinted = tagsAsked(question, TAGS_ASKED);
    const at = hinted.findIndex(({ name }) => name === right.tag);
    // "What did I lend Theo" does not say "lent", so it is asked of the whole log.
    if (at < 0) {
      expect([null, "lent"]).toContain(right.tag);
      return;
    }
    for (const careless of [false, true]) {
      const got = checkAskedTag(reply(right, at + 1, careless), question, hinted, readingOf(right));
      expect(wrongInTagQuestion(got, right, TRIAL_TODAY), careless ? "from a careless model" : "").toEqual([]);
    }
  });

  const check = (question: string, said: Partial<TagReply>, tag = "gift") => {
    const hinted = tagsAsked(question, TAGS_ASKED);
    return checkAskedTag({ asks: "", about: hinted.findIndex(({ name }) => name === tag) + 1, known: [], wanted: null, ...said }, question, hinted, readingOf({ question, tag }));
  };

  it("keeps apart who gave and who got, whatever the model says", () => {
    const swapped = check("What did Mom get for her birthday?", { known: [{ detail: "From", said: "Mom" }, { detail: "Occasion", said: "her birthday" }], wanted: "What it is" });
    expect(swapped?.known).toEqual([{ detail: "Occasion", words: "birthday" }, { detail: "To", words: "Mom" }]);
    expect(check("What did Mom get me?", { known: [{ detail: "To", said: "Mom" }], wanted: "What it is" })?.known).toEqual([{ detail: "From", words: "Mom" }, { detail: "To", words: "me" }]);
    expect(check("What did Theo get from me?", { known: [], wanted: "What it is" })?.known).toEqual([{ detail: "To", words: "Theo" }, { detail: "From", words: "me" }]);
    // A question for all of them has nobody at that end.
    expect(check("What did I give everybody last year?", { known: [{ detail: "To", said: "everybody" }], wanted: "What it is" })?.known).toEqual([{ detail: "From", words: "me" }]);
  });

  it("takes any name for what it is, whatever is in it", () => {
    for (const name of ["O'Brien", "Mary-Kate", "Dr. Chen"]) {
      const question = `What did ${name} give me?`;
      const hinted = tagsAsked(question, TAGS_ASKED);
      const reading = { ...readingOf({ question, tag: "gift" }), names: [{ kind: "person" as const, name: name.toLowerCase() }] };
      const got = checkAskedTag({ asks: "", about: hinted.findIndex((tag) => tag.name === "gift") + 1, known: [], wanted: "What it is" }, question, hinted, reading);
      expect(got?.known).toEqual([{ detail: "From", words: name }, { detail: "To", words: "me" }]);
    }
  });

  it("is not about a tag for sharing a word with it", () => {
    // Joe's is a place, and nobody gave anything there.
    expect(check("What did I get at Joe's last time?", { known: [{ detail: "From", said: "Joe" }], wanted: "What it is" })).toBeNull();
    expect(check("What did I buy for the kitchen?", { known: [{ detail: "To", said: "the kitchen" }], wanted: "What it is" })).toBeNull();
    expect(check("Which book was I reading?", { wanted: "Which book" }, "book club")).toBeNull();
    // Dana is asked about too, and what is said of the car knows nothing of her.
    expect(check("What did Dana tell me about the car?", {}, "car")).toBeNull();
    expect(check("Who went to the concert with me?", { wanted: "Who played" }, "concert")).toBeNull();
  });

  it("finds what entries say word for word, and leaves the rest to look for", () => {
    expect(check("When did I see Big Thief?", { about: 9 }, "concert")).toMatchObject({ tag: "concert", known: [{ detail: "Who played", words: "Big Thief" }], after: "when", words: [] });
    expect(check("What did we take Biscuit to the vet for?", { known: [{ detail: "What it is", said: "Biscuit" }], wanted: "What for" }, "vet")?.known).toEqual([{ detail: "Who", words: "Biscuit" }]);
    expect(check("Did I ever give Priya a green lamp?", { known: [{ detail: "To", said: "Priya" }] })).toMatchObject({ after: "whether", wanted: null, words: ["green", "lamp"] });
  });

  it("knows a word by more than one of its endings", () => {
    for (const [one, other] of [["hiking", "hike"], ["inspected", "inspection"], ["tires", "tire"], ["changed", "change"]] as const) expect([one, other, alike(one, other)]).toEqual([one, other, true]);
    for (const [one, other] of [["car", "card"], ["cat", "cats eye"], ["gift", "give"], ["band", "bank"]] as const) expect([one, other, alike(one, other)]).toEqual([one, other, false]);
    expect(saysAll("cookbook", "a book")).toBe(true);
    expect(saysAll("Section 112, row F", "row F")).toBe(true);
    expect(saysAll("Section 112, row G", "row F")).toBe(false);
    expect(saysAll("blue scarf", "red scarf")).toBe(false);
  });
});

describe("answering one", () => {
  let ctx: TestContext;
  let cookie: string;
  let asked: string[] = [];
  let reading: Partial<AskedReading> = {};
  let tagReply: Partial<TagReply> | AssistantProblem = {};
  const model: Assistant = {
    provider: "test",
    model: "stand-in",
    extract: async ({ shape }) => {
      asked.push(shape);
      if (shape === "question") return { value: { ...BLANK, ...reading }, model: null, usage: null };
      if (tagReply instanceof AssistantProblem) throw tagReply;
      return { value: { asks: "", about: 1, known: [], wanted: null, ...tagReply }, model: null, usage: null };
    },
  };
  const send = async (method: string, path: string, body: unknown, as = cookie) => {
    const res = await ctx.app.request(path, { method, headers: { "content-type": "application/json", cookie: as }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    return res.json();
  };
  const ids: Record<string, string> = {};
  const made = new Set<string>();
  /** Someone or something, made the first time it is used. */
  const thing = (kind: NewThing["kind"], name: string): NewThing[] => {
    ids[name] ??= randomUUID();
    if (made.has(name)) return [];
    made.add(name);
    return [{ id: ids[name], kind, name, data: {} }];
  };
  const people = new Set(["Mom", "Dana Whitfield", "Sam Okafor", "Theo Brandt"]);
  /** An entry with a tag and what it says for the details of it. */
  const tagged = (date: string, title: string, tag: string, said: Record<string, string>, more: { at?: string } = {}) => {
    const newThings = [...Object.values(said).flatMap((name) => (people.has(name) ? thing("person", name) : [])), ...(more.at ? thing("place", more.at) : [])];
    const entry: EntrySave = {
      date, title, tags: [tag], newThings,
      links: more.at ? [{ role: "at", thingId: ids[more.at] ?? "" }] : [],
      tagValues: Object.entries(said).map(([detail, name]) => ({ tag, detail, ...(people.has(name) ? { thingId: ids[name] } : { words: name }) })),
    };
    return send("PUT", `/api/entries/${randomUUID()}`, entry);
  };
  const ask = async (question: string, said: Partial<TagReply> | AssistantProblem = {}, some: Partial<AskedReading> = {}): Promise<AnswerDTO> => {
    [asked, reading, tagReply] = [[], some, said];
    return (await send("POST", "/api/log/ask", { question, today: "2026-12-22" })) as AnswerDTO;
  };
  const titles = (answer: AnswerDTO) => answer.fromTag?.found.map(({ title }) => title);
  /** What the entries that were found say for the detail that was asked for. */
  const says = ({ fromTag }: AnswerDTO) => fromTag?.found.map(({ values }) => values.filter(({ name }) => name === fromTag.wanted).map((value) => value.thing?.name ?? value.words).join(", "));
  const person = (name: string): AskedReading["names"][number] => ({ kind: "person", name });

  beforeAll(async () => {
    ctx = await createTestContext({}, { assistant: model });
    await createUser(ctx.db, { email: "me@example.com", name: "Me" });
    await createUser(ctx.db, { email: "stranger@example.com", name: "Stranger" });
    cookie = await ctx.login("me@example.com");
    await tagged("2025-12-14", "Got Mom a wool blanket", "gift", { "What it is": "wool blanket", From: "me", To: "Mom", Occasion: "Christmas" });
    await tagged("2025-05-10", "A tin of tea for Mom", "gift", { "What it is": "tin of tea", To: "Mom", Occasion: "Mother's Day" });
    await tagged("2024-12-25", "Slippers for Mom", "gift", { "What it is": "slippers", From: "me", To: "Mom", Occasion: "Christmas" });
    await tagged("2026-03-02", "Dana brought a teapot", "gift", { "What it is": "blue teapot", From: "Dana Whitfield", To: "me" });
    await tagged("2026-08-20", "A cookbook from Dana", "gift", { "What it is": "cookbook", From: "Dana Whitfield", To: "me", Occasion: "birthday" });
    await tagged("2026-08-21", "Theo got a kite from Dana", "gift", { "What it is": "kite", From: "Dana Whitfield", To: "Theo Brandt" });
    await tagged("2026-02-01", "Oil change", "car", { "What was done": "oil change", Cost: "$60" });
    await tagged("2026-10-08", "New brake pads and an oil change", "car", { "What was done": "brake pads", Cost: "$480" });
    await tagged("2026-11-12", "Oil change again", "car", { "What was done": "oil change", Cost: "$64" });
    await tagged("2025-06-01", "Big Thief, so loud", "concert", { "Who played": "Big Thief", Seats: "row F" }, { at: "Salt Shed" });
    await tagged("2026-06-05", "The National with everybody", "concert", { "Who played": "The National" }, { at: "Metro" });
    await send("PUT", `/api/entries/${randomUUID()}`, { date: "2026-12-01", title: "Dana gave a talk", links: [{ role: "with", thingId: ids["Dana Whitfield"], detail: { medium: "in_person" } }] });
  });
  afterAll(() => ctx.cleanup());

  it("says what somebody was given, and when nothing says from whom, that it may have been you", async () => {
    const answer = await ask("What did I give Mom?", { known: [{ detail: "To", said: "Mom" }], wanted: "What it is" }, { names: [person("Mom")] });
    expect(says(answer)).toEqual(["wool blanket", "tin of tea", "slippers"]);
    expect(answer.fromTag).toMatchObject({ tag: "gift", after: "what", wanted: "What it is", total: 3, unsaid: [] } satisfies Partial<FromTag>);
    expect(answer.fromTag?.known).toEqual([{ detail: "From", said: "me" }, { detail: "To", said: "Mom" }]);
    // An app from before shows the entries.
    expect(answer.inShort).toEqual({ type: "found" });
    expect(answer.entries.map(({ title }) => title)).toEqual(titles(answer));
    expect(answer.total).toBe(3);
  });

  it("goes by the year, and by the weeks around a holiday", async () => {
    const forMom = { known: [{ detail: "To", said: "Mom" }], wanted: "What it is" };
    const names = [person("Mom")];
    expect(says(await ask("What did I give Mom last year?", forMom, { names, from: "2025-01-01", to: "2025-12-31" }))).toEqual(["wool blanket", "tin of tea"]);
    const christmas = { ...forMom, known: [...forMom.known, { detail: "Occasion", said: "Christmas" }] };
    expect(says(await ask("What did I give Mom for Christmas?", christmas, { names, from: "2025-12-25", to: "2025-12-25" }))).toEqual(["wool blanket", "slippers"]);
    const last = await ask("What did I give Mom last Christmas?", { ...forMom, known: [...forMom.known, { detail: "Occasion", said: "last Christmas" }] }, { names, from: "2025-12-25", to: "2025-12-25" });
    expect(says(last)).toEqual(["wool blanket"]);
    expect(last.asked).toMatchObject({ from: "2025-09-26", to: "2026-01-24" });
  });

  it("says who, how much and where from, one entry or several", async () => {
    expect(says(await ask("Who gave me the teapot?", { known: [{ detail: "What it is", said: "the teapot" }, { detail: "To", said: "me" }], wanted: "From" }))).toEqual(["Dana Whitfield"]);
    expect(says(await ask("How much was the oil change?", { known: [{ detail: "What was done", said: "oil change" }], wanted: "Cost" }))).toEqual(["$64", "$60"]);
    const last = await ask("How much was the last oil change?", { known: [{ detail: "What was done", said: "oil change" }], wanted: "Cost" });
    expect([says(last), last.fromTag?.only]).toEqual([["$64"], "last"]);
    expect(says(await ask("Where did we sit at Big Thief?", { known: [{ detail: "Who played", said: "Big Thief" }], wanted: "Seats" }))).toEqual(["row F"]);
    // It is there, and does not say where they sat.
    expect(says(await ask("Where did we sit at The National?", { known: [{ detail: "Who played", said: "The National" }], wanted: "Seats" }))).toEqual([""]);
  });

  it("says when, whether and how often", async () => {
    const when = await ask("When did Dana give Theo the kite?", { known: [{ detail: "What it is", said: "kite" }] }, { names: [person("Dana"), person("Theo")] });
    expect(when.inShort).toEqual({ type: "when", date: "2026-08-21" });
    expect(when.fromTag).toMatchObject({ after: "when", known: [{ detail: "What it is", said: "kite" }, { detail: "From", said: "Dana Whitfield" }, { detail: "To", said: "Theo Brandt" }] });
    const count = await ask("How many presents did I get from Dana?", {}, { want: "count", names: [person("Dana")] });
    expect(count.inShort).toEqual({ type: "count", count: 2 });
    expect((await ask("Did Dana ever give me a book?", {}, { names: [person("Dana")] })).fromTag).toMatchObject({ after: "whether", unsaid: [], found: [{ title: "A cookbook from Dana" }] });
    const first = await ask("Who played at the first concert I went to?", { wanted: "Who played" });
    expect([says(first), first.fromTag?.only]).toEqual([["Big Thief"], "first"]);
  });

  it("says so when no entry has a word of the question", async () => {
    const lamp = await ask("Did I ever give Mom a green lamp?", {}, { names: [person("Mom")] });
    expect(lamp.fromTag).toMatchObject({ after: "whether", unsaid: ["green", "lamp"], total: 3 });
    // That is not an answer to when or how often then.
    expect(lamp.inShort).toEqual({ type: "found" });
    // The same when the model calls it by the detail it is for.
    expect((await ask("Did I ever give Mom a green lamp?", { known: [{ detail: "What it is", said: "green lamp" }] }, { names: [person("Mom")] })).fromTag).toMatchObject({ unsaid: ["green lamp"], total: 3 });
    const wedding = await ask("What did Dana give me for the wedding?", { known: [{ detail: "Occasion", said: "wedding" }], wanted: "What it is" }, { names: [person("Dana")] });
    expect([says(wedding), wedding.fromTag?.unsaid]).toEqual([["cookbook", "blue teapot"], ["wedding"]]);
    // With nobody named that would be all you ever gave.
    expect((await ask("Did I ever give anybody a green lamp?")).fromTag).toBeUndefined();
  });

  it("finds in the text what is not filled in", async () => {
    await tagged("2026-04-02", "Dana gave me socks for passing the exam", "gift", { "What it is": "socks", From: "Dana Whitfield", To: "me" });
    const exam = await ask("What did Dana give me for the exam?", { known: [{ detail: "Occasion", said: "the exam" }], wanted: "What it is" }, { names: [person("Dana")] });
    expect([says(exam), exam.fromTag?.unsaid]).toEqual([["socks"], []]);
  });

  it("looks in the rest of the log for what no entry with the tag says", async () => {
    const mirror = { known: [{ detail: "What it is", said: "mirror" }] };
    const about = { names: [person("Mom")], words: ["mirror"] };
    expect((await ask("Did I ever give Mom a mirror?", mirror, about)).fromTag?.unsaid).toEqual(["mirror"]);
    await send("PUT", `/api/entries/${randomUUID()}`, { date: "2026-07-07", title: "Mom and the old mirror from the attic", links: [{ role: "with", thingId: ids.Mom, detail: { medium: "in_person" } }] });
    const found = await ask("Did I ever give Mom a mirror?", mirror, about);
    expect([found.fromTag, found.entries.map(({ title }) => title)]).toEqual([undefined, ["Mom and the old mirror from the attic"]]);
    // What it was for is no way to know a present by. Her birthday party is not one.
    await send("PUT", `/api/entries/${randomUUID()}`, { date: "2026-07-08", title: "Mom's graduation party", links: [{ role: "with", thingId: ids.Mom, detail: { medium: "in_person" } }] });
    const party = await ask("What did I give Mom for her graduation?", { known: [{ detail: "Occasion", said: "graduation" }], wanted: "What it is" }, { names: [person("Mom")], words: ["graduation"] });
    expect(party.fromTag).toMatchObject({ unsaid: ["graduation"], total: 3 });
  });

  it("finds an entry by where it was, which no detail is for", async () => {
    expect(says(await ask("Who played at the Metro?", { wanted: "Who played" }, { names: [{ kind: "place", name: "Metro" }] }))).toEqual(["The National"]);
  });

  it("asks the whole log when nothing with the tag fits, or it is about something else", async () => {
    const nobody = await ask("What did Sam give me?", { known: [{ detail: "From", said: "Sam" }], wanted: "What it is" }, { names: [person("Sam")] });
    expect(nobody.fromTag).toBeUndefined();
    const talk = await ask("When did Dana give a talk?", { about: 4 }, { want: "last", names: [person("Dana")] });
    expect([talk.fromTag, talk.inShort]).toEqual([undefined, { type: "when", date: "2026-12-01" }]);
    // Nothing in this one has to do with a tag, so nobody is asked about it.
    await ask("What did I eat yesterday?");
    expect(asked).toEqual(["question"]);
    // An answer that makes no sense is as good as none.
    expect((await ask("Who gave me the teapot?", new AssistantProblem("Unreadable.", { invalid: true }))).fromTag).toBeUndefined();
  });

  it("leaves a question about a list to the list, and knows only your own tags", async () => {
    await send("PUT", `/api/lists/${randomUUID()}`, { name: "Gifts", tag: "gift" });
    const list = await ask("What's on my gifts list for Mom?", {}, { names: [person("Mom")] });
    expect([list.fromTag, list.fromLists?.found.length, asked]).toEqual([undefined, 3, ["question"]]);

    const stranger = await ctx.login("stranger@example.com");
    [asked, reading, tagReply] = [[], {}, { known: [{ detail: "What it is", said: "teapot" }], wanted: "From" }];
    const theirs = (await send("POST", "/api/log/ask", { question: "Who gave me the teapot?", today: "2026-12-22" }, stranger)) as AnswerDTO;
    expect([theirs.fromTag, theirs.entries, asked]).toEqual([undefined, [], ["question"]]);
  });

  it("works for a tag and details of your own", async () => {
    const details: TagSave["details"] = [{ id: randomUUID(), name: "Trail", kind: "words" }, { id: randomUUID(), name: "Miles", kind: "words" }, { id: randomUUID(), name: "With", kind: "person" }];
    await send("PUT", "/api/tags/hike", { details });
    await tagged("2026-05-02", "Up the bluff and back", "hike", { Trail: "West Bluff", Miles: "six", With: "Theo Brandt" });
    await tagged("2026-09-12", "Around the lake", "hike", { Trail: "Tumbled Rocks", Miles: "2" });
    expect(says(await ask("How many miles was West Bluff?", { known: [{ detail: "Trail", said: "West Bluff" }], wanted: "Miles" }))).toEqual(["six"]);
    expect(says(await ask("Where did I hike with Theo?", { known: [{ detail: "With", said: "Theo" }], wanted: "Trail" }, { names: [person("Theo")] }))).toEqual(["West Bluff"]);
    expect((await ask("When was my last hike?")).inShort).toEqual({ type: "when", date: "2026-09-12" });
  });

  it("looks at each of several presents by itself, or who gave the one would have given the others", async () => {
    const present = (set: number, said: Record<string, string>) => Object.entries(said).map(([detail, name]) => ({ tag: "gift", detail, set, ...(people.has(name) ? { thingId: ids[name] } : { words: name }) }));
    await send("PUT", `/api/entries/${randomUUID()}`, {
      date: "2026-12-10",
      title: "St. Nicholas came late",
      body: "I had a globe for Theo and he had a puzzle for me, and Sam gave us both a pie dish",
      tags: ["gift"],
      newThings: thing("person", "Sam Okafor"),
      tagValues: [...present(0, { "What it is": "globe", From: "me", To: "Theo Brandt" }), ...present(1, { "What it is": "puzzle", From: "Theo Brandt", To: "me" }), ...present(2, { "What it is": "pie dish", From: "Sam Okafor", To: "me" }), ...present(2, { To: "Theo Brandt" })],
    });
    const theo = { names: [person("Theo")] };
    const gave = await ask("What did I give Theo?", { known: [{ detail: "To", said: "Theo" }], wanted: "What it is" }, theo);
    expect(says(gave)).toEqual(["globe"]);
    // Only what the question is about comes along, and with it what goes with that.
    expect(gave.fromTag?.found[0]?.values.map(({ name, thing: its, words: own }) => `${name}: ${its?.name ?? own}`)).toEqual(["What it is: globe", "From: me", "To: Theo Brandt"]);
    expect(says(await ask("What did Theo give me?", { known: [{ detail: "From", said: "Theo" }], wanted: "What it is" }, theo))).toEqual(["puzzle"]);
    expect(says(await ask("Who gave me the puzzle?", { known: [{ detail: "What it is", said: "the puzzle" }], wanted: "From" }))).toEqual(["Theo Brandt"]);
    // The words of the entry have all three in them. What it calls one of them is about that one.
    const whatWas = ({ fromTag }: AnswerDTO) => fromTag?.found.map(({ values }) => values.filter(({ name }) => name === "What it is").map((value) => value.words).join(", "));
    const globe = await ask("Did Theo ever give me a globe?", {}, theo);
    expect([whatWas(globe), globe.fromTag?.unsaid]).toEqual([["puzzle"], ["globe"]]);
    // Half of what one is called is about that one as well.
    const dish = await ask("Did Theo ever give me a dish?", {}, theo);
    expect([whatWas(dish), dish.fromTag?.unsaid]).toEqual([["puzzle"], ["dish"]]);
    expect((await ask("Did Sam give us a pie dish?", {}, { names: [person("Sam")] })).fromTag).toMatchObject({ unsaid: [], total: 1, lines: 1 });
    // And what it says of none of them goes for each.
    const late = await ask("Did Theo give me a present that came late?", {}, theo);
    expect([whatWas(late), late.fromTag?.unsaid]).toEqual([["puzzle"], []]);
    // Three presents in one entry, two of them for you, and those are what is counted.
    const mine = await ask("How many presents did I get this month?", { known: [{ detail: "To", said: "me" }] }, { want: "count", from: "2026-12-01", to: "2026-12-31" });
    expect([mine.inShort, mine.fromTag?.total, mine.fromTag?.lines]).toEqual([{ type: "count", count: 2 }, 1, 2]);
  });
});
