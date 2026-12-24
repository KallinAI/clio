import type { AskedDTO, BirthdayDTO, QuestionQueueDTO, ThingPageDTO } from "@forget-me-not/schema";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { readBetter } from "../src/assist/fill.ts";
import { asked, notes, things } from "../src/db/schema.ts";
import { abouts, answer, at, ctx, day, form, get, known, labels, lined, names, other, read, send, valueOf, write } from "./note-bench.ts";

/** What becomes of the birthdays that notes speak of. How they are read is in birthdays-said.test.ts. */

const birthdays = async () => Object.fromEntries((await get<BirthdayDTO[]>("/api/birthdays")).map(({ name, birthday }) => [name, birthday]));
/** What the notes of a day put on somebody's page: "Dana Whitfield 03-14". */
const putOn = async (date: string) => (await day(date)).notes.flatMap(({ birthdays }) => birthdays.map(({ person, birthday }) => `${person.name} ${birthday}`));
const takeOff = async (date: string) => {
  for (const { id } of (await day(date)).notes.flatMap((note) => note.birthdays)) await send("DELETE", `/api/birthdays/${id}`);
};
const askedOn = async (date: string): Promise<AskedDTO[]> => (await day(date)).asked.filter(({ kind }) => kind === "birthday");
const texts = (questions: AskedDTO[]) => questions.map(({ text }) => text);
const pageOf = async (id = "") => (await get<ThingPageDTO>(`/api/things/${id}`)).thing;
/** What is known about somebody, corrected by hand on their page. */
const correct = async (data: Record<string, unknown>, id = known["Dana Whitfield"]) => {
  const { name, aliases, tags } = await pageOf(id);
  await send("PUT", `/api/things/${id}`, { name, aliases, tags, data, allowSameName: true });
};

beforeEach(async () => {
  for (const { id } of await get<BirthdayDTO[]>("/api/birthdays")) await correct({}, id);
});

describe("a birthday that a note says outright", () => {
  it("goes on that person's page at once, and can be taken off again for good", async () => {
    const note = await write("2026-12-01", "Dana's birthday is March 14");
    expect(await birthdays()).toEqual({ "Dana Whitfield": "03-14" });
    expect(await putOn("2026-12-01")).toEqual(["Dana Whitfield 03-14"]);
    expect(await askedOn("2026-12-01")).toEqual([]);

    // Read again, it says nothing new.
    await send("POST", `/api/notes/${note.id}/read`);
    await ctx.settled();
    expect(await putOn("2026-12-01")).toEqual(["Dana Whitfield 03-14"]);

    const [its] = (await day("2026-12-01")).notes.flatMap((one) => one.birthdays);
    await send("DELETE", `/api/birthdays/${its?.id}`, undefined, 404, other);
    await send("DELETE", `/api/birthdays/${its?.id}`);
    expect(await birthdays()).toEqual({});
    expect(await putOn("2026-12-01")).toEqual([]);
    await send("DELETE", `/api/birthdays/${its?.id}`, undefined, 404);
    await send("POST", `/api/notes/${note.id}/read`);
    await ctx.settled();
    expect(await birthdays()).toEqual({});
    expect(await askedOn("2026-12-01")).toEqual([]);
  });

  it("only adds the year to a day that is there, and taking it off leaves the day", async () => {
    await correct({ birthday: "12-02", relationship: "friend" });
    await write("2026-12-02", "Dana turned 40 today, we had cake");
    expect(await birthdays()).toEqual({ "Dana Whitfield": "1986-12-02" });
    await takeOff("2026-12-02");
    expect((await pageOf(known["Dana Whitfield"])).data).toEqual({ birthday: "12-02", relationship: "friend" });
  });

  it("changes nothing when the page says it already", async () => {
    await correct({ birthday: "1986-03-14" });
    await write("2026-12-03", "Dana's birthday is March 14, get the lemon cake");
    expect(await birthdays()).toEqual({ "Dana Whitfield": "1986-03-14" });
    expect(await putOn("2026-12-03")).toEqual([]);
    expect(await askedOn("2026-12-03")).toEqual([]);
  });

  it("is asked about when the page says something else", async () => {
    await correct({ birthday: "03-14" });
    await write("2026-12-04", "Dana's birthday is March 15");
    const [question] = await askedOn("2026-12-04");
    expect(question).toMatchObject({ text: "Dana Whitfield's birthday is March 14 in your log. Is it March 15?", typed: false });
    expect(labels(question)).toEqual(["Yes, March 15", "No, March 14"]);
    expect(await birthdays()).toEqual({ "Dana Whitfield": "03-14" });
    await answer(question, "no");
    expect(await birthdays()).toEqual({ "Dana Whitfield": "03-14" });
    // It is settled, whichever note says it next.
    await write("2026-12-04", "Dana's birthday is March 15, I'm sure of it");
    expect(await askedOn("2026-12-04")).toEqual([]);

    await write("2026-12-04", "Dana's birthday is March 16");
    await answer((await askedOn("2026-12-04"))[0], "yes");
    expect(await birthdays()).toEqual({ "Dana Whitfield": "03-16" });
    expect(await putOn("2026-12-04")).toEqual(["Dana Whitfield 03-16"]);
  });

  it("goes with the words of the note", async () => {
    const note = await write("2026-12-05", "Dana's birthday is March 14");
    await send("PATCH", `/api/notes/${note.id}`, { text: "Dana's birthday is April 14" });
    await ctx.settled();
    expect(await birthdays()).toEqual({ "Dana Whitfield": "04-14" });
    expect(await putOn("2026-12-05")).toEqual(["Dana Whitfield 04-14"]);
    await send("POST", `/api/notes/${note.id}/own-words`);
    await ctx.settled();
    expect(await birthdays()).toEqual({});
    expect(await putOn("2026-12-05")).toEqual([]);
  });

  it("leaves a page the way it was, so that somebody nothing speaks of any more is gone", async () => {
    lined.notes.set("Lunch with", [form("Lunch", { people: ["Ida"], how: "in_person" })]);
    const lunch = await write("2026-12-05", "Lunch with Ida");
    const note = await write("2026-12-05", "Ida's birthday is May 9");
    expect(await birthdays()).toEqual({ Ida: "05-09" });
    await send("POST", `/api/notes/${note.id}/own-words`);
    expect(await names()).toContain("Ida");
    await send("POST", `/api/notes/${lunch.id}/own-words`);
    expect(await names()).not.toContain("Ida");
  });

  it("leaves a page that you changed before counted as changed", async () => {
    const wasChanged = async () => (await ctx.db.select({ is: sql<boolean>`${things.updatedAt} <> ${things.createdAt}` }).from(things).where(eq(things.name, "Dana Whitfield")))[0]?.is;
    await correct({ relationship: "friend" });
    await write("2026-12-06", "Dana's birthday is May 9");
    await takeOff("2026-12-06");
    expect(await wasChanged()).toBe(true);
  });

  it("stays when its entry is deleted, and so does one that you corrected", async () => {
    const note = await write("2026-12-06", "Dana's birthday is March 14");
    const [entry] = (await day("2026-12-06")).entries;
    await send("DELETE", `/api/entries/${entry?.id}`);
    expect(await birthdays()).toEqual({ "Dana Whitfield": "03-14" });
    await correct({ birthday: "03-13" });
    // The page says something else by now, so the note has nothing on it.
    expect(await putOn("2026-12-06")).toEqual([]);
    await send("PATCH", `/api/notes/${note.id}`, { text: "Dana came by" });
    await ctx.settled();
    expect(await birthdays()).toEqual({ "Dana Whitfield": "03-13" });
  });

  it("is seen in a note that is about nothing but a list", async () => {
    lined.lists.set("lemon cake", [{ name: "lemon cake", list: "Groceries", kind: "words" as never }]);
    await write("2026-12-07", "Add lemon cake to my grocery list, Dana's birthday is March 14");
    expect(await birthdays()).toEqual({ "Dana Whitfield": "03-14" });
  });
});

describe("the entry of such a note", () => {
  it("has nobody in it, since they were not there because of that, and is no party", async () => {
    // What a small model really makes of it, when it is asked.
    lined.notes.set("Dana's", [form("Dana's birthday", { people: ["Dana"], how: "in_person" })]);
    lined.tags.set("Dana's birthday", ["party", "gift"]);
    await write("2026-12-23", "Dana's birthday is March 14. Remember!");
    expect((await day("2026-12-23")).entries).toMatchObject([{ title: "Dana's birthday is March 14. Remember!", links: [], tags: [] }]);
    expect(read).toEqual([]);
  });

  it("is about the rest of what it says, in all of its words", async () => {
    lined.notes.set("Lunch at Joe's", [form("Lunch at Joe's", { place: at("Joe's") })]);
    lined.tags.set("Dana's birthday", ["party"]);
    await write("2026-12-24", "Lunch at Joe's. Dana's birthday is March 14, she wants a kite.");
    expect(read).toEqual(["Lunch at Joe's. she wants a kite."]);
    const [entry] = (await day("2026-12-24")).entries;
    expect(entry?.links.map(({ role, thing }) => `${role} ${thing.name}`)).toEqual(["at Joe's Diner"]);
    expect([entry?.title, entry?.tags]).toEqual(["Lunch at Joe's. Dana's birthday is March 14, she wants a kite", []]);
  });

  it("can have a tag of yours that is for just that", async () => {
    await send("PUT", "/api/tags/remember", { about: "when people have their birthday" });
    await ctx.settled();
    abouts.length = 0;
    lined.tags.set("Dana's birthday", ["remember", "party"]);
    await write("2026-12-25", "Dana's birthday is March 14");
    expect((await day("2026-12-25")).entries[0]?.tags).toEqual(["remember"]);
    expect(abouts.map(({ text }) => /<note>\n(.*)\n<\/note>/.exec(text)?.[1])).toEqual(["Dana's birthday is March 14"]);
    await send("DELETE", "/api/tags/remember");
  });
});

describe("somebody who is not in the log yet", () => {
  it("is added when you say so, and goes again with the birthday", async () => {
    lined.notes.set("Tess's", [form("Tess's birthday", { people: ["Tess"], how: "in_person" })]);
    await write("2026-12-08", "Tess's birthday is June 3");
    const [question] = await askedOn("2026-12-08");
    expect(question?.text).toBe("Tess is not in your log yet. Add Tess, with the birthday June 3?");
    expect(labels(question)).toEqual(["Add Tess", "No"]);
    expect(await names()).not.toContain("Tess");
    await answer(question, "new");
    expect(await birthdays()).toEqual({ Tess: "06-03" });
    expect(await putOn("2026-12-08")).toEqual(["Tess 06-03"]);
    await takeOff("2026-12-08");
    expect(await names()).not.toContain("Tess");
  });

  it("is not asked about twice after a no", async () => {
    await write("2026-12-09", "Einstein's birthday is March 14");
    await answer((await askedOn("2026-12-09"))[0], "no");
    await write("2026-12-09", "Einstein's birthday is March 14, they said on the radio");
    expect(await askedOn("2026-12-09")).toEqual([]);
    expect(await names()).not.toContain("Einstein");
  });

  it("who comes up in the note is there already, and goes with a slip that is put right", async () => {
    lined.notes.set("Lunch with", [form("Lunch", { people: ["Jess"], how: "in_person" })]);
    const note = await write("2026-12-10", "Lunch with Jess. Her birthday is June 3.");
    expect(await birthdays()).toEqual({ Jess: "06-03" });
    lined.notes.set("Lunch with", [form("Lunch", { people: ["Bess"], how: "in_person" })]);
    await send("PATCH", `/api/notes/${note.id}`, { text: "Lunch with Bess. Her birthday is June 3." });
    await ctx.settled();
    expect(await birthdays()).toEqual({ Bess: "06-03" });
    expect(await names()).not.toContain("Jess");
    // Somebody whose birthday is known stays, whatever becomes of the entry.
    const [entry] = (await day("2026-12-10")).entries;
    await send("DELETE", `/api/entries/${entry?.id}`);
    expect(await birthdays()).toEqual({ Bess: "06-03" });
  });
});

describe("a birthday without a day", () => {
  const ASKED = "When is Dana Whitfield's birthday?";

  it("is asked about once, and a date can be typed", async () => {
    const note = await write("2026-12-11", "Dana's birthday dinner at Joe's");
    const [question] = await askedOn("2026-12-11");
    expect(question).toMatchObject({ text: ASKED, typed: true });
    expect(labels(question)).toEqual(["That day, December 11"]);
    // Another note about it asks nothing.
    await write("2026-12-11", "Got Dana a teapot for her birthday");
    expect(texts(await askedOn("2026-12-11"))).toEqual([ASKED]);

    const wrong = await send<{ error: string }>("POST", `/api/questions/${question?.id}`, { answer: "sometime in spring" }, 400);
    expect(wrong.error).toBe("Write the date like March 14, or March 14, 1990.");
    await answer(question, "the 9th of December, 1986");
    expect(await birthdays()).toEqual({ "Dana Whitfield": "1986-12-09" });
    expect(await putOn("2026-12-11")).toEqual(["Dana Whitfield 1986-12-09"]);
    // You said so yourself, so it stays when the note gets other words.
    await send("PATCH", `/api/notes/${note.id}`, { text: "Dana's birthday dinner at Joe's, too loud" });
    await ctx.settled();
    expect(await birthdays()).toEqual({ "Dana Whitfield": "1986-12-09" });
    expect(await askedOn("2026-12-11")).toEqual([]);
    await takeOff("2026-12-11");
    expect(await birthdays()).toEqual({});
  });

  it("is not asked about when it is known, or once somebody has another name", async () => {
    lined.notes.set("Mara", [form("Mara", { people: ["Mara"], how: "in_person" })]);
    await write("2026-12-26", "Mara came by. Mara's birthday is May 2.");
    await write("2026-12-26", "Bowling for Mara's birthday");
    expect(await askedOn("2026-12-26")).toEqual([]);

    lined.notes.set("Hugo", [form("Hugo", { people: ["Hugo"], how: "in_person" })]);
    await write("2026-12-27", "Hugo's birthday lunch");
    const [question] = await askedOn("2026-12-27");
    expect(question?.text).toBe("When is Hugo's birthday?");
    await send("POST", `/api/questions/${question?.id}`, { skip: true });
    const hugo = (await get<{ id: string; name: string }[]>("/api/things")).find(({ name }) => name === "Hugo")?.id;
    await send("PUT", `/api/things/${hugo}`, { name: "Hugo Boone", aliases: [], tags: [], data: {} });
    await write("2026-12-27", "Bowling for Hugo's birthday");
    expect(await askedOn("2026-12-27")).toEqual([]);
  });

  it("is not asked about again after you skipped it", async () => {
    // Asked in the test before, and answered. That was the one time.
    await write("2026-12-12", "Baked a cake for Dana's birthday");
    expect(await askedOn("2026-12-12")).toEqual([]);

    lined.notes.set("Omar", [form("Drinks", { people: ["Omar"], how: "in_person" })]);
    await write("2026-12-12", "Omar was there, drinks for Omar's birthday");
    const [question] = await askedOn("2026-12-12");
    expect(question?.text).toBe("When is Omar's birthday?");
    await send("POST", `/api/questions/${question?.id}`, { skip: true });
    await write("2026-12-12", "Omar's birthday party was wild");
    expect(await askedOn("2026-12-12")).toEqual([]);
  });

  it("gets its year from the age, whichever day it turns out to be", async () => {
    lined.notes.set("Priya", [form("Party", { people: ["Priya"], how: "in_person" })]);
    await write("2026-12-13", "Priya turned 40, what a party");
    const [question] = await askedOn("2026-12-13");
    expect(labels(question)).toEqual(["That day, December 13, 1986"]);
    await answer(question, "December 20");
    // The last one before the party was a year ago.
    expect(await birthdays()).toEqual({ Priya: "1985-12-20" });
    await takeOff("2026-12-13");
  });

  it("is settled by whatever says it later: another note, or you on the page", async () => {
    lined.notes.set("Theo", [form("Theo", { people: ["Theo"], how: "in_person" })]);
    await write("2026-12-14", "Theo's birthday lunch");
    expect(texts(await askedOn("2026-12-14"))).toEqual(["When is Theo's birthday?"]);
    await write("2026-12-14", "Theo's birthday is on December 16");
    expect(await askedOn("2026-12-14")).toEqual([]);
    expect(await birthdays()).toEqual({ Theo: "12-16" });

    lined.notes.set("Nora", [form("Nora", { people: ["Nora"], how: "in_person" })]);
    await write("2026-12-14", "Nora's birthday lunch");
    const nora = (await get<{ id: string; name: string }[]>("/api/things")).find(({ name }) => name === "Nora")?.id;
    expect(texts(await askedOn("2026-12-14"))).toEqual(["When is Nora's birthday?"]);
    await correct({ relationship: "sister" }, nora);
    expect(texts(await askedOn("2026-12-14"))).toEqual(["When is Nora's birthday?"]);
    await correct({ relationship: "sister", birthday: "05-09" }, nora);
    expect(await askedOn("2026-12-14")).toEqual([]);
  });

  it("waits on the page with all questions once the day is over", async () => {
    lined.notes.set("Ruth", [form("Ruth", { people: ["Ruth"], how: "in_person" })]);
    await write("2025-11-15", "Ruth's birthday lunch");
    const { questions, entries } = await get<QuestionQueueDTO>("/api/questions");
    const question = questions.find(({ kind }) => kind === "birthday");
    expect(question).toMatchObject({ text: "When is Ruth's birthday?", typed: true, words: "Ruth's birthday lunch" });
    expect(entries.map(({ id }) => id)).toContain(question?.entryId);
  });

  it("can be either day when the note is from after midnight", async () => {
    lined.notes.set("Lena", [form("Lena", { people: ["Lena"], how: "in_person" })]);
    await write("2026-12-15", "Lena came along, it's Lena's birthday today", { capturedAt: "2026-12-15T07:30:00Z" });
    expect(labels((await askedOn("2026-12-15"))[0])).toEqual(["December 14", "That day, December 15"]);
  });
});

describe("a name that could be several people", () => {
  it("is settled first, and then it is clear whose birthday it is", async () => {
    lined.notes.set("Coffee", [form("Coffee", { people: ["Sam"], how: "in_person" })]);
    await write("2026-12-17", "Coffee with Sam. Sam's birthday is June 3");
    expect((await day("2026-12-17")).asked.map(({ text }) => text)).toEqual(['Is "Sam" Sam Okafor?']);
    // A guess is no reason to write anybody's birthday down.
    expect(await birthdays()).toEqual({});
    const [question] = (await day("2026-12-17")).asked;
    await answer(question, valueOf(question, "Sam Reyes"));
    expect(await birthdays()).toEqual({ "Sam Reyes": "06-03" });
    expect((await day("2026-12-17")).asked).toEqual([]);
  });

  it("moves along when the assistant had taken the name for somebody else's", async () => {
    lined.named.set("Reyes", { people: ["Reyes"] });
    await write("2026-12-20", "Reyes's birthday is May 2, must not forget");
    expect(await birthdays()).toEqual({ "Sam Reyes": "05-02" });
    const question = (await day("2026-12-20")).asked.find(({ kind }) => kind === "which");
    expect(question?.text).toBe('Is "Reyes" Sam Reyes?');
    await answer(question, valueOf(question, "Someone new"));
    expect(await birthdays()).toEqual({ Reyes: "05-02" });
  });

  it("is nobody's when the name is nobody's to keep", async () => {
    lined.named.set("Okafor", { people: ["Okafor"] });
    await write("2026-12-21", "Okafor's birthday is May 3");
    expect(await birthdays()).toEqual({ "Sam Okafor": "05-03" });
    const question = (await day("2026-12-21")).asked.find(({ kind }) => kind === "which");
    await answer(question, valueOf(question, "Leave them out"));
    expect(await birthdays()).toEqual({});
  });

  it("is asked about when nothing else in the note is about them", async () => {
    lined.notes.set("Sam's", [form("Sam's birthday")]);
    await write("2026-12-18", "Sam's birthday is June 4");
    const [question] = await askedOn("2026-12-18");
    expect(question?.text).toBe("Which Sam's birthday is June 4?");
    expect(labels(question)).toEqual(["Sam Okafor", "Sam Reyes", "Someone new"]);
    await answer(question, valueOf(question, "Sam Okafor"));
    expect(await birthdays()).toEqual({ "Sam Okafor": "06-04" });
    // Whoever has another birthday is not meant, and what is known already is not asked.
    await write("2026-12-18", "Sam's birthday is June 5");
    expect(labels((await askedOn("2026-12-18"))[0])).toEqual(["Sam Reyes", "Someone new"]);
    await write("2026-12-18", "Sam's birthday is June 4, he said");
    expect(texts(await askedOn("2026-12-18"))).toEqual(["Which Sam's birthday is June 5?"]);
  });

  it("asks which day is right when both have another one", async () => {
    await correct({ birthday: "06-04" }, known["Sam Okafor"]);
    await correct({ birthday: "1990-06-09" }, known["Sam Reyes"]);
    await write("2026-12-28", "Sam's birthday is June 10");
    const [which] = await askedOn("2026-12-28");
    expect(labels(which)).toEqual(["Sam Okafor", "Sam Reyes", "Someone new"]);
    await answer(which, valueOf(which, "Sam Reyes"));
    const [differs] = await askedOn("2026-12-28");
    expect(differs?.text).toBe("Sam Reyes's birthday is June 9, 1990 in your log. Is it June 10?");
    await answer(differs, "yes");
    expect(await birthdays()).toEqual({ "Sam Okafor": "06-04", "Sam Reyes": "06-10" });
  });

  it("is not taken from the rest of the day", async () => {
    lined.notes.set("Lunch with Sam Okafor", [form("Lunch", { people: ["Sam Okafor"], how: "in_person" })]);
    lined.notes.set("Sam called", [form("Call", { people: ["Sam"], how: "call" })]);
    await write("2026-12-19", "Lunch with Sam Okafor");
    await write("2026-12-19", "Sam called. Sam's birthday is June 6");
    // For the entry the rest of the day is good enough, for a page it is not.
    const asked = (await day("2026-12-19")).asked;
    expect(asked.map(({ text }) => text)).toEqual(["Which Sam's birthday is June 6?"]);
    expect(await birthdays()).toEqual({});
    await answer(asked[0], "new");
    expect(await birthdays()).toEqual({ Sam: "06-06" });
    await takeOff("2026-12-19");
    expect(await names()).not.toContain("Sam");
  });

  it("can be nearly right", async () => {
    lined.notes.set("Danna's", [form("A birthday")]);
    await write("2026-12-20", "Danna's birthday is June 7");
    const [question] = await askedOn("2026-12-20");
    expect(question?.text).toBe("Danna's birthday is June 7. Is that Dana Whitfield?");
    await answer(question, valueOf(question, "Yes"));
    expect(await birthdays()).toEqual({ "Dana Whitfield": "06-07" });
    expect((await pageOf(known["Dana Whitfield"])).aliases).toEqual(["Danna"]);
  });

  it("or a her who could be either", async () => {
    await write("2026-12-21", "Dana Whitfield came with Sam Okafor. His birthday is June 8.");
    const [question] = await askedOn("2026-12-21");
    expect(question?.text).toBe("Whose birthday is June 8?");
    expect(labels(question)).toEqual(["Dana Whitfield", "Sam Okafor", "Someone else"]);
    await answer(question, "nobody");
    expect(await birthdays()).toEqual({});
  });

  it("or somebody the note does not name", async () => {
    await write("2026-11-20", "Dana Whitfield brought her cousin. Her birthday is June 11.");
    const [question] = await askedOn("2026-11-20");
    expect(question?.text).toBe("Whose birthday is June 11?");
    expect(labels(question)).toEqual(["Dana Whitfield", "Someone else"]);
    await answer(question, valueOf(question, "Dana Whitfield"));
    expect(await birthdays()).toEqual({ "Dana Whitfield": "06-11" });
    // Hers is known now, so this one is somebody else's.
    await write("2026-11-20", "Dana Whitfield brought her neighbor. Her birthday is June 12.");
    expect(await askedOn("2026-11-20")).toEqual([]);
  });
});

it("is not asked about besides three other questions", async () => {
  lined.notes.set("Dinner", [form("Dinner", { people: ["Sam", "Ann", "Bob", "Cat"], how: null })]);
  await write("2026-12-22", "Dinner with Sam, Ann, Bob and Cat. Ann's birthday party was fun, Bob's birthday party too, and Cat's birthday party even more.");
  const { asked } = await day("2026-12-22");
  expect(asked.map(({ text }) => text)).toEqual(['Is "Sam" Sam Okafor?', "Who is Ann?", "Who is Bob?", "Who is Cat?"]);
});

it("is looked for in notes from before", async () => {
  const today = new Date().toISOString().slice(0, 10);
  const note = await write(today, "Dana's b-day is March 14");
  // As it was before anybody read birthdays.
  await ctx.db.delete(asked).where(eq(asked.noteId, note.id));
  await correct({});
  expect(await readBetter(ctx.db)).toBe(0);
  await ctx.db.update(notes).set({ readVersion: 7, updatedAt: sql`${notes.updatedAt}` }).where(eq(notes.id, note.id));
  expect(await readBetter(ctx.db)).toBe(1);
  await ctx.settled();
  expect(await birthdays()).toEqual({ "Dana Whitfield": "03-14" });
  expect((await day(today)).notes.find(({ id }) => id === note.id)?.birthdays).toHaveLength(1);
});
