import { randomUUID } from "node:crypto";
import type { ListDTO, ListPageDTO, QuestionQueueDTO, ThingDTO } from "@forget-me-not/schema";
import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { READING_VERSION, readBetter } from "../src/assist/fill.ts";
import { daysToGoOver, goOver } from "../src/assist/night.ts";
import { AssistantProblem } from "../src/assist/provider.ts";
import { TRIAL_TOGETHER, UNSEEN_TOGETHER } from "../src/assist/togetherTrial.ts";
import { entries, notes } from "../src/db/schema.ts";
import { answer, asks, assistant, at, ctx, day, form, get, holdModel, known, labels, lined, names, other, ownerId, plain, read, said, send, sureOf, valueOf, work, write } from "./note-bench.ts";

/** Once a day is over, the assistant goes over it as a whole: what is about one thing becomes one entry, and the day settles who was meant. */

const night = (date: string) => goOver(ctx.db, assistant, ownerId, date);
const due = async (now?: Date) => (await daysToGoOver(ctx.db, { quietMs: 0, ...(now ? { now } : {}) })).filter((one) => one.ownerId === ownerId).map((one) => one.day);

// Who "Dana" is was asked and said long ago.
beforeAll(() => sureOf("Dana"));

/** Three notes about one dinner. */
async function dinner(date: string) {
  lined.notes.set("At Joe's with Dana", [form("", { people: ["Dana"], how: "in_person", place: at("Joe's") })]);
  lined.notes.set("short rib is unreal", [form("", { ate: plain("short rib") })]);
  lined.notes.set("Dinner was so good", [form("", { people: ["Dana"], how: "in_person" })]);
  lined.together.set("short rib", "At Joe's");
  lined.together.set("Dinner was", "At Joe's");
  return [await write(date, "At Joe's with Dana #fridays"), await write(date, "short rib is unreal"), await write(date, "Dinner was so good. Dana paid, I owe her one")];
}

describe("notes about one thing", () => {
  it("become one entry with all their words, people, places and dishes", async () => {
    const date = "2026-03-01";
    const its = await dinner(date);
    const before = await day(date);
    expect(before.entries).toHaveLength(3);
    expect(await due()).toContain(date);

    expect(await night(date)).toEqual({ joined: 1, asked: 0, named: 0 });
    const { entries: after, asked, notes: behind } = await day(date);
    expect(after).toHaveLength(1);
    const [entry] = after;
    // The first keeps its place, its id and its title. The others say more.
    expect(entry).toMatchObject({ id: before.entries[0]?.id, title: "At Joe's with Dana #fridays", body: "short rib is unreal\n\nDinner was so good. Dana paid, I owe her one", tags: ["fridays"], filledIn: true });
    expect(said(entry)).toEqual(["with Dana Whitfield in_person", "at Joe's Diner", "ate Short rib loved"]);
    expect(entry?.sources.notes.map(({ id }) => id)).toEqual(its.map(({ id }) => id));
    expect(behind.every(({ status, usedIn }) => status === "used" && usedIn.length === 1)).toBe(true);
    expect(asked).toEqual([]);
    // The dish belongs to the place now, though its own note did not say where.
    const dish = (await get<ThingDTO[]>("/api/things?kind=dish")).find(({ name }) => name === "Short rib");
    expect(dish).toMatchObject({ place: { id: known["Joe's Diner"] } });

    // Nothing is left to do, and doing it again changes nothing.
    await ctx.db.update(notes).set({ updatedAt: sql`now() - interval '5 minutes'` }).where(eq(notes.day, date));
    expect(await due()).not.toContain(date);
    expect(await night(date)).toEqual({ joined: 0, asked: 0, named: 0 });
    expect((await day(date)).entries).toEqual(after);
  });

  it("take in one that comes later", async () => {
    const date = "2026-03-02";
    await dinner(date);
    await night(date);
    lined.notes.set("Still full", [form("", {})]);
    lined.together.set("Still full", "At Joe's");
    await write(date, "Still full");
    expect(await due()).toContain(date);
    expect(await night(date)).toMatchObject({ joined: 1 });
    // What was put together before is one note among the others.
    expect(asks.at(-1)).toHaveLength(2);
    const { entries: after } = await day(date);
    expect(after).toHaveLength(1);
    expect(after[0]?.body?.endsWith("I owe her one\n\nStill full")).toBe(true);
    expect(after[0]?.sources.notes).toHaveLength(4);
  });

  it("leave the rest of a longer note where it is", async () => {
    const date = "2026-03-03";
    lined.notes.set("At Joe's with Dana", [form("", { people: ["Dana"], how: "in_person", place: at("Joe's") })]);
    lined.notes.set("Good day", [form("Finished Babel", { works: [work("Babel", "book", { progress: "finished" })] }), form("Dinner with Dana", { people: ["Dana"], how: "in_person" })]);
    const [short, long] = [await write(date, "At Joe's with Dana"), await write(date, "Good day. Finished Babel on the train.\nThe dinner with Dana was lovely, we stayed until they closed.")];
    const before = (await day(date)).entries;
    expect(before).toHaveLength(3);
    lined.together.set(before[2]?.title ?? "", "At Joe's");
    expect(await night(date)).toMatchObject({ joined: 1 });
    const after = (await day(date)).entries;
    expect(after).toHaveLength(2);
    expect(after[0]?.sources.notes.map(({ id }) => id)).toEqual([short.id, long.id]);
    expect(said(after[1])).toEqual(["read Babel finished"]);
    expect(after.map(({ title, body }) => `${title} ${body}`).join(" ")).toContain("we stayed until they closed");

    // Taken apart, the longer one is read again as a whole.
    await send("POST", `/api/entries/${after[0]?.id}/apart`);
    await ctx.settled();
    expect((await day(date)).entries.map(({ title }) => title)).toEqual(before.map(({ title }) => title));
  });

  it("carry over what was ticked off", async () => {
    const date = "2026-03-04";
    lined.notes.set("Started Dune", [form("", { works: [work("Dune", "movie")] })]);
    lined.notes.set("What a film", [form("", { works: [work("Dune", "movie", { reaction: "loved" })] })]);
    lined.together.set("What a film", "Started Dune");
    await write(date, "Started Dune, popcorn ready");
    await write(date, "What a film, Dune is the best");
    const [, later] = (await day(date)).entries;
    const film = later?.links.find(({ role }) => role === "watched")?.thing.id ?? "";
    const listId = randomUUID();
    await send("PUT", `/api/lists/${listId}`, { name: "To watch, tested", ticksOff: true });
    const itemId = randomUUID();
    await send("PUT", `/api/lists/${listId}/items/${itemId}`, { thingId: film, done: { date, entryId: later?.id } });
    await night(date);
    const [entry] = (await day(date)).entries;
    expect(said(entry)).toEqual(["watched Dune started loved"]);
    expect(entry?.id).not.toBe(later?.id);
    expect((await get<ListPageDTO>(`/api/lists/${listId}`)).items).toMatchObject([{ id: itemId, done: { date, entryId: entry?.id } }]);
  });

  it("bring along a photo without words that was taken there", async () => {
    const date = "2026-03-05";
    const joes = { lat: 41.88, lng: -87.63, accuracyM: 10 };
    lined.notes.set("At Joe's with Dana", [form("", { people: ["Dana"], how: "in_person", place: at("Joe's") })]);
    const photo = () => ({ clientId: randomUUID(), kind: "photo", mimeType: "image/jpeg", byteSize: 4 });
    const at7 = (minutes: number) => new Date(Date.parse(`${date}T19:00:00-06:00`) + minutes * 60_000).toISOString();
    await write(date, "At Joe's with Dana", { capturedAt: at7(0), location: joes });
    const near = await write(date, null, { capturedAt: at7(70), location: joes, attachments: [photo()] });
    const far = await write(date, null, { capturedAt: at7(20), location: { ...joes, lat: 41.99 }, attachments: [photo()] });
    const soon = await write(date, null, { capturedAt: at7(15), attachments: [photo()] });
    const late = await write(date, null, { capturedAt: at7(200), attachments: [photo()] });
    await night(date);
    const { entries: after } = await day(date);
    const main = after.find(({ title }) => title === "At Joe's with Dana");
    expect(main?.sources.notes.map(({ id }) => id).sort()).toEqual([main?.sources.notes[0]?.id, near.id, soon.id, far.id].filter((id) => id !== far.id).sort());
    expect(after.filter(({ id }) => id !== main?.id).flatMap(({ sources }) => sources.notes.map(({ id }) => id)).sort()).toEqual([far.id, late.id].sort());
  });
});

it("loses no word of any note, whatever is put together, taken apart and put together by a yes", async () => {
  const days = [...TRIAL_TOGETHER, ...UNSEEN_TOGETHER].filter(({ together }, index) => together.length > 0 && index % 3 === 0);
  for (const [index, { notes: its, together }] of days.entries()) {
    const date = `2024-${String(1 + Math.floor(index / 28)).padStart(2, "0")}-${String(1 + (index % 28)).padStart(2, "0")}`;
    lined.together.clear();
    for (const group of together) for (const at of group.slice(1)) lined.together.set(its[at]?.[1].slice(0, 12) ?? "", its[group[0] ?? 0]?.[1].slice(0, 12) ?? "");
    for (const [, text] of its) await write(date, text);
    const complete = async (when: string) => {
      const { entries: now } = await day(date);
      // A title goes without the period at its end.
      const all = now.map(({ title, body }) => `${title ?? ""}\n${body ?? ""}\n`);
      for (const [, text] of its) expect(all.some((words) => words.includes(`${text}\n`) || words.includes(`${text.replace(/\.$/, "")}\n`)), `${when}: ${text}\n${all.join("\n---\n")}`).toBe(true);
      return now;
    };
    const before = (await complete("before")).length;
    if (index % 2 === 0) await send("POST", `/api/entries/${(await day(date)).entries[0]?.id}/right`);
    await night(date);
    await complete("after the night");
    for (const question of (await day(date)).asked.filter(({ kind }) => kind === "same")) await answer(question, "yes");
    const joined = (await complete("after a yes")).filter(({ sources, filledIn }) => sources.notes.length > 1 && filledIn);
    for (const { id } of joined) await send("POST", `/api/entries/${id}/apart`);
    await ctx.settled();
    expect((await complete("taken apart")).length).toBeLessThanOrEqual(before);
  }
}, 20_000);

describe("an entry that is yours", () => {
  it("is asked about instead of changed, and a yes makes it one", async () => {
    const date = "2026-03-10";
    await dinner(date);
    const [first] = (await day(date)).entries;
    await send("POST", `/api/entries/${first?.id}/right`);
    // The other two go together without it.
    lined.together.set("Dinner was", "short rib");
    expect(await night(date)).toMatchObject({ joined: 1, asked: 1 });
    const { entries: after, asked } = await day(date);
    expect(after).toHaveLength(2);
    expect(after[0]).toMatchObject({ id: first?.id, body: null });
    expect(asked).toMatchObject([{ kind: "same", text: `Is this about the same thing as "At Joe's with Dana #fridays"?`, entryId: after[1]?.id, typed: false }]);
    expect(labels(asked[0])).toEqual(["Yes, make it one", "No, two things"]);

    await answer(asked[0], "yes");
    const one = await day(date);
    expect(one.entries).toHaveLength(1);
    expect(one.entries[0]).toMatchObject({ id: first?.id, filledIn: false, title: first?.title, body: "short rib is unreal\n\nDinner was so good. Dana paid, I owe her one" });
    expect(said(one.entries[0])).toEqual(["with Dana Whitfield in_person", "at Joe's Diner", "ate Short rib loved"]);
    expect(one.asked).toEqual([]);
  });

  it("keeps the title you gave it, and any other that you wrote", async () => {
    const date = "2026-03-12";
    await dinner(date);
    const [, second] = (await day(date)).entries;
    await send("PUT", `/api/entries/${second?.id}`, { date, title: "The famous short rib", body: "short rib is unreal", links: [], noteIds: second?.sources.notes.map(({ id }) => id) });
    lined.together.set("The famous", "At Joe's");
    lined.together.set("Dinner was", "nothing like that");
    await night(date);
    await answer((await day(date)).asked[0], "yes");
    const { entries: one } = await day(date);
    expect(one).toHaveLength(2);
    expect(one[0]).toMatchObject({ id: second?.id, title: "The famous short rib", body: "At Joe's with Dana #fridays\n\nshort rib is unreal", filledIn: false });
    expect(said(one[0])).toEqual(["with Dana Whitfield in_person", "at Joe's Diner"]);
  });

  it("stays as it is after a no, and is not asked about again", async () => {
    const date = "2026-03-11";
    await dinner(date);
    const [first] = (await day(date)).entries;
    await send("POST", `/api/entries/${first?.id}/right`);
    await night(date);
    await answer((await day(date)).asked[0], "no");
    await write(date, "Bed at ten");
    expect(await night(date)).toMatchObject({ asked: 0 });
    const { entries: after, asked } = await day(date);
    expect(after).toHaveLength(3);
    expect(asked).toEqual([]);
  });
});

describe("taking an entry apart", () => {
  it("gives every note its entry back, reads it again and leaves it at that", async () => {
    const date = "2026-03-15";
    await dinner(date);
    const before = (await day(date)).entries;
    await night(date);
    const [joined] = (await day(date)).entries;
    await send("POST", `/api/entries/${joined?.id}/apart`, undefined, 404, other);
    expect(await send("POST", `/api/entries/${joined?.id}/apart`)).toEqual({ ok: true });
    await ctx.settled();
    const after = (await day(date)).entries;
    expect(after.map(({ title, body, tags }) => ({ title, body, tags }))).toEqual(before.map(({ title, body, tags }) => ({ title, body, tags })));
    expect(after.map(said)).toEqual(before.map(said));

    expect(await night(date)).toEqual({ joined: 0, asked: 0, named: 0 });
    expect((await day(date)).entries).toHaveLength(3);
    // There is nothing to take apart any more, and what is yours is not for this.
    await send("POST", `/api/entries/${after[0]?.id}/apart`, undefined, 404);
  });

  it("keeps what you answered about its notes", async () => {
    const date = "2026-03-16";
    await dinner(date);
    lined.notes.set("At Joe's with Dana", [form("", { people: [], place: at("Joe's") })]);
    lined.notes.set("We had", [form("", { place: at("Joe's"), ate: plain("pie") })]);
    lined.together.set("We had", "At Joe's");
    await write(date, "We had pie at Joe's");
    const question = (await day(date)).asked.find(({ kind }) => kind === "who");
    await answer(question, "Priya");
    await night(date);
    const [joined] = (await day(date)).entries;
    expect(said(joined)).toContain("with Priya in_person");
    await send("POST", `/api/entries/${joined?.id}/apart`);
    await ctx.settled();
    const pie = (await day(date)).entries.find(({ title }) => title?.startsWith("We had"));
    expect(said(pie).sort()).toEqual(["at Joe's Diner", "ate Pie", "with Priya in_person"]);
  });

  it("happens by itself when the words of one of them change", async () => {
    const date = "2026-03-17";
    const [, second] = await dinner(date);
    await night(date);
    lined.notes.set("Bought new shoes", [form("", {})]);
    await send("PATCH", `/api/notes/${second?.id}`, { text: "Bought new shoes" });
    await ctx.settled();
    const { entries: after } = await day(date);
    expect(after.map(({ title }) => title)).toEqual(["At Joe's with Dana #fridays", "Bought new shoes", "Dinner was so good. Dana paid, I owe her one"]);
    expect(said(after[1])).toEqual([]);
    // The other two still go together the next time.
    await night(date);
    expect((await day(date)).entries.map(({ title }) => title)).toEqual(["At Joe's with Dana #fridays", "Bought new shoes"]);
  });

  it("is also what Just my words does, for good", async () => {
    const date = "2026-03-18";
    const [first] = await dinner(date);
    await night(date);
    await send("POST", `/api/notes/${first?.id}/own-words`);
    await ctx.settled();
    expect((await day(date)).entries.map((entry) => [entry.title, said(entry), entry.filledIn])).toEqual([
      ["At Joe's with Dana #fridays", [], false],
      ["short rib is unreal", [], false],
      ["Dinner was so good. Dana paid, I owe her one", [], false],
    ]);
    await night(date);
    expect((await day(date)).entries).toHaveLength(3);
  });
});

describe("the rest of the day", () => {
  it("says which Sam was meant, for that day only", async () => {
    const date = "2026-03-20";
    lined.notes.set("Coffee with Sam", [form("", { people: ["Sam"], how: "in_person" })]);
    lined.notes.set("Lunch with Sam Okafor", [form("", { people: ["Sam Okafor"], how: "in_person" })]);
    // The model reads past this one, and the words say who it was.
    lined.notes.set("Lunch with Sam Reyes", [form("", {})]);
    await write("2026-03-19", "Lunch with Sam Reyes");
    const { entries: before, asked: none } = await day("2026-03-19");
    expect([before.map(said), none]).toEqual([[["with Sam Reyes in_person"]], []]);
    // Whom you saw last is the best guess there is, and the rest of the day knows better.
    await write(date, "Coffee with Sam");
    expect((await day(date)).asked).toMatchObject([{ kind: "which", text: 'Is "Sam" Sam Reyes?' }]);
    await write(date, "Lunch with Sam Okafor");
    // It does not have to wait for the night.
    const { entries: after, asked } = await day(date);
    expect(asked).toEqual([]);
    expect(after.map(said)).toEqual([["with Sam Okafor in_person"], ["with Sam Okafor in_person"]]);

    // Nor does it make him the Sam of every other day, however often it happens.
    for (const another of ["2026-03-21", "2026-03-22"]) {
      await write(another, "Lunch with Sam Okafor");
      await write(another, "Coffee with Sam");
      expect((await day(another)).asked).toEqual([]);
    }
    await write("2026-03-23", "Coffee with Sam");
    const [question] = (await day("2026-03-23")).asked;
    expect(labels(question)).toEqual(["Yes, Sam Okafor", "Sam Reyes", "Someone new", 'Leave out "Sam" from now on']);
    await send("POST", `/api/questions/${question?.id}`, { skip: true });
  });

  it("does not, when both of them were there", async () => {
    const date = "2026-03-24";
    lined.notes.set("Lunch with both Sams", [form("", { people: ["Sam Okafor", "Sam Reyes"], how: "in_person" })]);
    lined.notes.set("Coffee with Sam", [form("", { people: ["Sam"], how: "in_person" })]);
    await write(date, "Lunch with both Sams, Sam Okafor and Sam Reyes");
    await write(date, "Coffee with Sam");
    await night(date);
    const [question] = (await day(date)).asked;
    expect(question).toMatchObject({ text: 'Is "Sam" Sam Okafor?' });
    await answer(question, valueOf(question, "Sam Reyes"));
  });

  it("answers who was at a dinner when another note about it says so", async () => {
    const date = "2026-03-25";
    lined.notes.set("We had dinner", [form("", { place: at("Joe's") })]);
    lined.notes.set("Dana was in a great mood", [form("", { people: ["Dana"], how: "in_person" })]);
    lined.together.set("Dana was", "We had dinner");
    await write(date, "We had dinner at Joe's");
    expect((await day(date)).asked).toMatchObject([{ kind: "who" }]);
    await write(date, "Dana was in a great mood at dinner");
    await night(date);
    const { entries: after, asked } = await day(date);
    expect(after).toHaveLength(1);
    expect(said(after[0])).toEqual(["with Dana Whitfield in_person", "at Joe's Diner"]);
    expect(asked).toEqual([]);
  });

  it("gets to answer before anything is asked elsewhere than on the day", async () => {
    lined.notes.set("Coffee with Sam", [form("", { people: ["Sam"], how: "in_person" })]);
    const queue = async () => (await get<QuestionQueueDTO>("/api/questions")).questions.map(({ date }) => date);
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    const note = await write(today, "Coffee with Sam", { capturedAt: now.toISOString(), timezone: "UTC" });
    expect((await day(note.day)).asked).toHaveLength(1);
    expect(await queue()).not.toContain(note.day);
    await write("2026-03-26", "Coffee with Sam");
    expect(await queue()).toContain("2026-03-26");
  });
});

describe("a day", () => {
  it("is over at four in the morning, where you are", async () => {
    const date = "2027-04-01";
    await write(date, "Up late", { timezone: "America/Chicago" });
    // Four in Chicago is nine in the morning by the server's clock.
    expect(await due(new Date("2027-04-02T08:59:00Z"))).not.toContain(date);
    expect(await due(new Date("2027-04-02T09:01:00Z"))).toContain(date);
  });

  it("is left in peace while someone may still be writing about it", async () => {
    const date = "2026-04-01";
    await write(date, "One thing about that day");
    const inMinutes = async (minutes: number) => (await daysToGoOver(ctx.db, { now: new Date(Date.now() + minutes * 60_000) })).map((one) => one.day);
    expect(await inMinutes(5)).not.toContain(date);
    expect(await inMinutes(11)).toContain(date);
  });

  it("waits until every note is read, and until the model is there", async () => {
    const date = "2026-04-02";
    await dinner(date);
    const open = holdModel();
    const { note } = await send<{ note: { id: string } }>("PUT", `/api/notes/${randomUUID()}`, { capturedAt: `${date}T20:00:00Z`, timezone: "UTC", text: "One more" }, 201);
    expect(await due()).not.toContain(date);
    open();
    await ctx.settled();
    expect(await due()).toContain(date);
    const away = { ...assistant, extract: () => Promise.reject(new AssistantProblem("Not now.", { away: true })) };
    await expect(goOver(ctx.db, away, ownerId, date)).rejects.toMatchObject({ away: true });
    expect(await due()).toContain(date);
    expect((await day(date)).entries).toHaveLength(4);
    expect(note.id).toBeTruthy();
  });

  it("is left alone when it changes while the assistant goes over it", async () => {
    const date = "2026-04-03";
    await dinner(date);
    const [first] = (await day(date)).entries;
    const open = holdModel();
    const running = night(date);
    await send("PUT", `/api/entries/${first?.id}`, { date, title: "My own words", noteIds: first?.sources.notes.map(({ id }) => id) });
    open();
    expect(await running).toBe("changed");
    expect((await day(date)).entries.map(({ title }) => title)).toContain("My own words");
    expect(await due()).toContain(date);
  });

  it("does not stand in the list of days just because the assistant looked at it", async () => {
    const date = "2026-04-04";
    const note = await write(date, "Nothing much");
    await night(date);
    await send("PATCH", `/api/notes/${note.id}`, { status: "dismissed" });
    expect((await get<{ date: string }[]>("/api/days?limit=366")).map((one) => one.date)).not.toContain(date);
  });
});

describe("a better reading", () => {
  const recent = () => new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10);
  const asOld = () => ctx.db.update(notes).set({ readVersion: 1 }).where(eq(notes.readState, "done"));
  const again = async () => {
    await readBetter(ctx.db);
    await ctx.settled();
  };

  it("goes over recent notes once more, but not over what you changed", async () => {
    const date = recent();
    lined.notes.set("Passed Ziggy's", [form("", { place: at("Ziggy's") })]);
    lined.notes.set("Walk with Dana", [form("", { people: ["Dana"], how: "in_person" })]);
    await write(date, "Passed Ziggy's on the way");
    await write(date, "Walk with Dana");
    const [first, second] = (await day(date)).entries;
    expect(said(first)).toEqual(["at Ziggy's"]);
    await send("POST", `/api/entries/${second?.id}/right`);
    await asOld();
    read.length = 0;
    lined.notes.set("Passed Ziggy's", [form("", {})]);
    await again();
    expect(read).toContain("Passed Ziggy's on the way");
    expect(read).not.toContain("Walk with Dana");
    const after = (await day(date)).entries;
    expect(after.map(({ id }) => id)).toEqual([first?.id, second?.id]);
    expect(said(after[0])).toEqual([]);
    // Nothing is left behind that was only there by mistake.
    expect(await names()).not.toContain("Ziggy's");
    const [row] = await ctx.db.select({ version: notes.readVersion }).from(notes).where(eq(notes.text, "Passed Ziggy's on the way"));
    expect(row?.version).toBe(READING_VERSION);
    // Once is enough.
    read.length = 0;
    await again();
    expect(read).toEqual([]);
  });

  it("does not put something back on a list that you took off", async () => {
    const date = recent();
    const text = "Lunch with Dana. Add Arrival to my watch list.";
    lined.notes.set("Lunch with Dana", [form("", { people: ["Dana"], how: "in_person" })]);
    lined.lists.set("Add Arrival", [{ name: "Arrival", list: "watch", kind: "work", workMedium: "movie" }]);
    await write(date, text);
    const list = (await get<ListDTO[]>("/api/lists")).find(({ name }) => name === "To watch");
    const items = async () => (await get<ListPageDTO>(`/api/lists/${list?.id}`)).items;
    const [item] = await items();
    expect(item?.thing.name).toBe("Arrival");
    await send("DELETE", `/api/lists/${list?.id}/items/${item?.id}`);
    await asOld();
    await again();
    expect(await items()).toEqual([]);
    expect((await day(date)).entries.some(({ title, body }) => `${title} ${body}`.includes("Lunch with Dana"))).toBe(true);
  });
});

it("keeps the time of an entry the assistant put together equal to when it was last changed", async () => {
  const rows = await ctx.db.select({ clio: entries.clioAt, same: sql<boolean>`${entries.clioAt} = ${entries.updatedAt}` }).from(entries);
  expect(rows.filter(({ clio }) => clio !== null).every(({ same }) => same)).toBe(true);
});
