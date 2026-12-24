import { randomBytes, randomUUID } from "node:crypto";
import type { DayDTO, HeldUpDTO, ListPageDTO, NoteUploadResult, QuestionQueueDTO, ThingDTO } from "@forget-me-not/schema";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { heldUp, MOST_TRIES, readBetter, readNext, startNoteReader } from "../src/assist/fill.ts";
import { AssistantProblem, type Trouble } from "../src/assist/provider.ts";
import { asked as askedTable, days, entries, notes } from "../src/db/schema.ts";
import { placeTold } from "../src/notes.ts";
import { placeWaiting } from "../src/placing.ts";
import { transcribeNext } from "../src/transcribe.ts";
import { BASE_URL } from "./helpers.ts";
import { answer, assistant, at, cookie, ctx, day, elsewhen, form, get, holdModel, known, labels, lined, listsNow, names, other, ownerId, plain, read, said, send, shapes, valueOf, work, write } from "./note-bench.ts";

/** A note is an entry from the moment it arrives. The assistant fills in the rest, and asks about what it is not sure of. */

describe("a note", () => {
  it("is an entry in your words at once, and the assistant fills in who, where and what", async () => {
    const date = "2026-01-02";
    lined.notes.set("Dinner with Dana", [form("Dinner at Joe's with Dana", { people: ["Dana"], how: "in_person", place: at("Joe's"), ate: plain("short rib") })]);
    const open = holdModel();
    const { note } = await send<NoteUploadResult>("PUT", `/api/notes/${randomUUID()}`, { capturedAt: `${date}T18:00:00Z`, timezone: "America/Chicago", text: "Dinner with Dana at Joe's, short rib was amazing #family" }, 201);
    expect(note).toMatchObject({ status: "used", reading: "waiting" });
    const before = await day(date);
    expect(before.entries).toMatchObject([{ title: "Dinner with Dana at Joe's, short rib was amazing #family", body: null, links: [], filledIn: false }]);

    open();
    await ctx.settled();
    const after = await day(date);
    expect(after.entries).toHaveLength(1);
    const [entry] = after.entries;
    // Still your words, and still the same entry.
    expect(entry).toMatchObject({ id: before.entries[0]?.id, title: "Dinner with Dana at Joe's, short rib was amazing #family", body: null, tags: ["family"], filledIn: true });
    expect(said(entry)).toEqual(["with Dana Whitfield in_person", "at Joe's Diner", "ate Short rib loved"]);
    expect(after.notes).toMatchObject([{ reading: "done", usedIn: [{ id: entry?.id }] }]);
    // Of a first name it makes its best guess, and asks once whether that is right.
    expect(after.asked).toMatchObject([{ kind: "which", text: 'Is "Dana" Dana Whitfield?', entryId: entry?.id }]);
    await answer(after.asked[0], valueOf(after.asked[0], "Yes"));
    expect((await day(date)).asked).toEqual([]);
    // It counts like any other: search and "last time" go by it.
    expect((await get<{ last: { date: string } }>(`/api/things/${known["Dana Whitfield"]}`)).last.date).toBe(date);
  });

  it("gets a title when it is long, and keeps every word of it", async () => {
    const text = "Went to see Dana this afternoon.\nWe talked for hours about her new job, and whether the move is worth it. She thinks so.";
    lined.notes.set("Went to see Dana", [form("Afternoon with Dana", { people: ["Dana"], how: "in_person" })]);
    await write("2026-01-03", text);
    expect((await day("2026-01-03")).entries).toMatchObject([{ title: "Afternoon with Dana", body: text, filledIn: true }]);
  });

  it("is several entries when it tells of several things", async () => {
    const date = "2026-01-04";
    const text = "Coffee with Dana at Joe's.\nWatched Heat, loved it.";
    lined.notes.set("Coffee with Dana", [
      form("Coffee with Dana", { people: ["Dana"], how: "in_person", place: at("Joe's"), drank: plain("coffee") }),
      form("Watched Heat", { works: [work("Heat", "movie", { reaction: "loved" })] }),
    ]);
    const note = await write(date, text);
    const view = await day(date);
    expect(view.entries.map(({ title }) => title)).toEqual(["Coffee with Dana at Joe's", "Watched Heat, loved it"]);
    expect(view.entries.map(said)).toEqual([["with Dana Whitfield in_person", "at Joe's Diner", "drank Coffee"], ["watched Heat loved"]]);
    expect(view.entries.every(({ sources }) => sources.notes[0]?.id === note.id)).toBe(true);
    expect(view.notes[0]?.usedIn).toHaveLength(2);

    // Read again, it is the same two.
    await send("POST", `/api/notes/${note.id}/read`);
    await ctx.settled();
    expect((await day(date)).entries.map(({ id }) => id)).toEqual(view.entries.map(({ id }) => id));
  });

  it("is read again when you change its words, unless the entry is yours by now", async () => {
    const date = "2026-01-05";
    lined.notes.set("Lunch with Dana", [form("Lunch with Dana", { people: ["Dana"], how: "in_person", place: at("Blue Fern") })]);
    lined.notes.set("Lunch with Priya", [form("Lunch with Priya", { people: ["Priya"], how: "in_person", place: at("Blue Fern") })]);
    const note = await write(date, "Lunch with Priya at Blue Fern");
    expect(await names()).toEqual(expect.arrayContaining(["Priya", "Blue Fern"]));
    await send("PATCH", `/api/notes/${note.id}`, { text: "Lunch with Dana at Blue Fern" });
    await ctx.settled();
    const [entry] = (await day(date)).entries;
    expect(said(entry)).toEqual(["with Dana Whitfield in_person", "at Blue Fern"]);
    // Whom the assistant had made for the words before is not left behind.
    expect(await names()).not.toContain("Priya");

    await send("POST", `/api/entries/${entry?.id}/right`);
    expect((await day(date)).entries).toMatchObject([{ filledIn: false }]);
    await send("PATCH", `/api/notes/${note.id}`, { text: "Lunch with Priya at Blue Fern" });
    await ctx.settled();
    expect(said((await day(date)).entries[0])).toEqual(["with Dana Whitfield in_person", "at Blue Fern"]);
    expect(await send("POST", `/api/notes/${note.id}/read`, undefined, 409)).toMatchObject({ error: expect.stringContaining("yourself") });
    await send("POST", `/api/entries/${entry?.id}/right`, undefined, 404, other);
  });

  it("goes back to just your words, and stays that way until you ask", async () => {
    const date = "2026-01-06";
    lined.notes.set("Drinks", [form("Drinks", { people: ["Omar"], how: "in_person", place: at("The Violet Hour"), drank: plain("Negroni") }), form("Call", { people: ["Dana"], how: "call" })]);
    const note = await write(date, "Drinks with Omar at The Violet Hour, a Negroni.\nThen called Dana.");
    expect((await day(date)).entries).toHaveLength(2);
    expect(await names()).toEqual(expect.arrayContaining(["Omar", "The Violet Hour", "Negroni"]));

    await send("POST", `/api/notes/${note.id}/own-words`, undefined, 404, other);
    await send("POST", `/api/notes/${note.id}/own-words`);
    await ctx.settled();
    const view = await day(date);
    expect(view.entries).toMatchObject([{ title: null, body: "Drinks with Omar at The Violet Hour, a Negroni.\nThen called Dana.", links: [], filledIn: false }]);
    expect(view.notes).toMatchObject([{ reading: "off" }]);
    expect(view.asked).toEqual([]);
    const left = await names();
    for (const name of ["Omar", "The Violet Hour", "Negroni"]) expect(left).not.toContain(name);

    await send("POST", `/api/notes/${note.id}/read`);
    await ctx.settled();
    expect((await day(date)).entries).toHaveLength(2);
  });

  it("goes with its entry, and can be put back", async () => {
    const date = "2026-01-07";
    lined.notes.set("Saw Quentin", [form("Quentin", { people: ["Quentin"], how: "in_person" })]);
    const note = await write(date, "Saw Quentin at the gym");
    const [entry] = (await day(date)).entries;
    await send("DELETE", `/api/entries/${entry?.id}`);
    expect(await day(date)).toMatchObject({ entries: [], notes: [{ status: "dismissed" }] });
    expect(await names()).not.toContain("Quentin");
    await send("PATCH", `/api/notes/${note.id}`, { status: "inbox" });
    await ctx.settled();
    const back = await day(date);
    expect(back.notes).toMatchObject([{ status: "used", reading: "done" }]);
    expect(said(back.entries[0])).toEqual(["with Quentin in_person"]);

    // Taking the note out does the same as deleting its entry.
    await send("PATCH", `/api/notes/${note.id}`, { status: "dismissed" });
    expect(await day(date)).toMatchObject({ entries: [], notes: [{ status: "dismissed" }] });
  });

  it("can go into another entry by hand, and is not told twice then", async () => {
    const date = "2026-01-08";
    lined.notes.set("At the cinema", [form("Cinema", { people: ["Dana"], how: "in_person", works: [work("Ran", "movie", { reaction: "loved" })] })]);
    lined.notes.set("Popcorn", [form("Popcorn", { ate: plain("Popcorn") })]);
    const first = await write(date, "At the cinema with Dana, saw Ran. Loved it");
    const second = await write(date, "Popcorn was awful");
    const [cinema, popcorn] = (await day(date)).entries;
    expect(said(popcorn)).toEqual(["ate Popcorn disliked"]);
    const whole = { date, title: "Ran with Dana", links: cinema?.links.map(({ role, thing, detail }) => ({ role, detail, thingId: thing.id })) };
    await send("PUT", `/api/entries/${cinema?.id}`, { ...whole, noteIds: [first.id, second.id] });
    await ctx.settled();
    expect((await day(date)).entries).toMatchObject([{ id: cinema?.id, title: "Ran with Dana", filledIn: false, sources: { notes: [{ id: first.id }, { id: second.id }] } }]);
    expect(await names()).not.toContain("Popcorn");

    // Taken out again, it is an entry of its own, and read once more.
    await send("PUT", `/api/entries/${cinema?.id}`, { ...whole, noteIds: [first.id] });
    await ctx.settled();
    expect((await day(date)).entries.map(({ title }) => title)).toEqual(["Ran with Dana", "Popcorn was awful"]);
    expect(await names()).toContain("Popcorn");
  });

  it("has nothing to read when it is only a photo", async () => {
    const date = "2026-01-09";
    await write(date, null, { attachments: [{ clientId: randomUUID(), kind: "photo", mimeType: "image/jpeg", byteSize: 10 }] });
    expect(read).toEqual([]);
    expect(await day(date)).toMatchObject({ entries: [{ title: null, body: null, links: [], filledIn: false }], notes: [{ reading: "done" }] });
  });

  it("waits for the words of a recording, and reads those", async () => {
    const date = "2026-01-10";
    const clientId = randomUUID();
    const bytes = randomBytes(64);
    lined.notes.set("Lunch with Dana", [form("Lunch with Dana", { people: ["Dana"], how: "in_person" })]);
    await write(date, null, { attachments: [{ clientId, kind: "audio", mimeType: "audio/mp4", byteSize: bytes.length }] });
    expect(await day(date)).toMatchObject({ entries: [{ title: null }], notes: [{ reading: "waiting" }] });
    await ctx.app.request(`/api/media/${clientId}`, { method: "PUT", headers: { origin: BASE_URL, cookie }, body: bytes });
    await ctx.settled();
    expect(read).toEqual([]);
    expect(await transcribeNext(ctx.db, ctx.env.UPLOADS_DIR, { model: "test", transcribe: async () => "Lunch with Dana, just now" })).toBe("done");
    await ctx.settled();
    expect(read).toEqual(["Lunch with Dana, just now"]);
    const view = await day(date);
    expect(view.entries).toMatchObject([{ title: "Lunch with Dana, just now", filledIn: true }]);
    expect(said(view.entries[0])).toEqual(["with Dana Whitfield in_person"]);
  });
});

describe("when the model is not there or makes no sense", () => {
  const setBack = () => ctx.db.update(notes).set({ readNextAt: null });

  it("keeps the note in your words and reads it later", async () => {
    const date = "2026-02-01";
    lined.notes.set("Lunch", new AssistantProblem("Not now.", { away: true }));
    await write(date, "Lunch with Dana");
    expect(await day(date)).toMatchObject({ entries: [{ title: "Lunch with Dana", links: [] }], notes: [{ reading: "waiting" }] });
    lined.notes.set("Lunch", [form("Lunch", { people: ["Dana"], how: "in_person" })]);
    await setBack();
    await ctx.settled();
    expect(said((await day(date)).entries[0])).toEqual(["with Dana Whitfield in_person"]);
  });

  it("says once in the server's log why notes wait, and once that it goes on", async () => {
    lined.notes.set("Tea", new AssistantProblem("No credit left.", { away: true, detail: "402, and what else was said" }));
    await write("2026-02-04", "Tea with Dana");
    await write("2026-02-05", "Tea with Dana, the second time");
    const lines: string[] = [];
    await setBack();
    const reader = startNoteReader({ db: ctx.db, assistant, everyMs: 600_000, log: (line) => lines.push(line) });
    const again = async () => {
      await setBack();
      reader.nudge();
      await reader.idle();
    };
    await reader.idle();
    await again();
    expect(lines).toEqual(["The model cannot be asked, so notes wait until it can. No credit left."]);
    lined.notes.set("Tea", [form("Tea", { people: ["Dana"], how: "in_person" })]);
    await again();
    expect(lines.slice(1)).toEqual(["The model answers again."]);
    expect(said((await day("2026-02-04")).entries[0])).toEqual(["with Dana Whitfield in_person"]);
    await reader.stop();
  });

  it("says how many of your notes wait for it and what to do, until it goes on", async () => {
    const held = (as?: string) => send<HeldUpDTO>("GET", "/api/reading", undefined, 200, as);
    expect(await held()).toEqual({ waiting: 0, problem: null });
    for (const start of ["Soup", "Theirs"]) lined.notes.set(start, new AssistantProblem("Turned down.", { away: "key" }));
    await write("2026-02-20", "Soup with Dana");
    await write("2026-02-21", "Soup again");
    const gone = await write("2026-02-22", "Soup, to be deleted");
    await send("PATCH", `/api/notes/${gone.id}`, { status: "dismissed" });
    // This one waits for the words of its recording first, and not for the model.
    await write("2026-02-23", null, { attachments: [{ clientId: randomUUID(), kind: "audio", mimeType: "audio/mp4", byteSize: 5 }] });
    await send("PUT", `/api/notes/${randomUUID()}`, { capturedAt: "2026-02-20T18:00:00.000Z", timezone: "America/Chicago", text: "Theirs" }, 201, other);
    await ctx.settled();
    const problem = "The key for the model was turned down. Put one that works into the settings on the server.";
    expect(await held()).toEqual({ waiting: 2, problem });
    expect(await held(other)).toEqual({ waiting: 1, problem });
    expect((await day("2026-02-23")).notes).toMatchObject([{ reading: "waiting" }]);
    expect((await ctx.app.request("/api/reading")).status).toBe(401);

    // It says something else is wrong now, and then it answers.
    for (const start of ["Soup", "Theirs"]) lined.notes.set(start, new AssistantProblem("Nothing left.", { away: "credit" }));
    await setBack();
    await ctx.settled();
    expect((await held()).problem).toMatch(/^The account that pays for the model has no credit left/);
    lined.notes.delete("Soup");
    lined.notes.delete("Theirs");
    await setBack();
    await ctx.settled();
    expect(await held()).toEqual({ waiting: 0, problem: null });
    expect(await held(other)).toEqual({ waiting: 0, problem: null });
  });

  it("is said to be busy or not there only when that goes on for some time", async () => {
    const now = new Date("2026-02-24T18:00:00Z");
    const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000);
    const said = async (why: Trouble, minutes: number) => (await heldUp(ctx.db, ownerId, { why, since: minutesAgo(minutes) }, now)).problem;
    expect(await heldUp(ctx.db, ownerId, null, now)).toEqual({ waiting: 0, problem: null });
    expect([await said("busy", 4), await said("away", 4)]).toEqual([null, null]);
    expect([await said("busy", 6), await said("away", 6)]).toEqual(["The model is busy.", "The server cannot reach the model."]);
    for (const why of ["key", "credit", "model"] as const) expect(await said(why, 0)).toMatch(/ (?:Put|Add) /);
  });

  it("is not said to answer again when nobody asked it anything", async () => {
    lined.notes.set("Rice", new AssistantProblem("Turned down.", { away: "key" }));
    const lines: string[] = [];
    const reader = startNoteReader({ db: ctx.db, assistant, everyMs: 600_000, log: (line) => lines.push(line) });
    await write("2026-02-25", "Rice with Dana");
    await setBack();
    reader.nudge();
    await reader.idle();
    // A photo without a word has nothing to read.
    const photo = await write("2026-02-26", null, { attachments: [{ clientId: randomUUID(), kind: "photo", mimeType: "image/jpeg", byteSize: 5 }] });
    await ctx.db.update(notes).set({ readState: "waiting" }).where(eq(notes.id, photo.id));
    reader.nudge();
    await reader.idle();
    expect(lines).toEqual(["The model cannot be asked, so notes wait until it can. Turned down."]);
    const first = reader.trouble();
    expect(first).toMatchObject({ why: "key" });
    await setBack();
    await new Promise((done) => setTimeout(done, 5));
    reader.nudge();
    await reader.idle();
    expect(reader.trouble()).toEqual(first);
    // One it says no to is an answer as well.
    lined.notes.set("Rice", new AssistantProblem("I would rather not."));
    await setBack();
    reader.nudge();
    await reader.idle();
    expect(lines.slice(1)).toEqual(["The model answers again."]);
    expect(reader.trouble()).toBeNull();
    lined.notes.delete("Rice");
    await setBack();
    reader.nudge();
    await reader.idle();
    await reader.stop();
  });

  it("gives up on one it cannot make anything of, until you ask again", async () => {
    const date = "2026-02-02";
    lined.notes.set("Gibberish", new AssistantProblem("No.", { invalid: true, detail: "nonsense" }));
    const note = await write(date, "Gibberish with Dana");
    for (let tries = 1; tries < MOST_TRIES; tries += 1) {
      expect((await day(date)).notes).toMatchObject([{ reading: "waiting" }]);
      await setBack();
      expect(await readNext(ctx.db, assistant)).toBe("unusable");
    }
    expect((await day(date)).notes).toMatchObject([{ reading: "failed" }]);
    expect(await readNext(ctx.db, assistant)).toBe("nothing");
    // One that cannot be read does not hold up the next.
    lined.notes.set("Gibberish", [form("Dana", { people: ["Dana"], how: "in_person" })]);
    await send("POST", `/api/notes/${note.id}/read`);
    await ctx.settled();
    expect((await day(date)).notes).toMatchObject([{ reading: "done" }]);
  });

  it("does not write over what changed while it was reading", async () => {
    const date = "2026-02-03";
    lined.notes.set("Walk", [form("Walk", { people: ["Dana"], how: "in_person" })]);
    const open = holdModel();
    const { note } = await send<NoteUploadResult>("PUT", `/api/notes/${randomUUID()}`, { capturedAt: `${date}T18:00:00Z`, timezone: "UTC", text: "Walk with Dana" }, 201);
    const [entry] = (await day(date)).entries;
    // You were quicker.
    await send("PUT", `/api/entries/${entry?.id}`, { date, title: "A long walk", noteIds: [note.id] });
    open();
    await ctx.settled();
    expect((await day(date)).entries).toMatchObject([{ title: "A long walk", links: [], filledIn: false }]);
  });

  it("leaves nothing waiting when two look at the same time", async () => {
    const date = "2026-02-04";
    await Promise.all(Array.from({ length: 6 }, (_, at) => send("PUT", `/api/notes/${randomUUID()}`, { capturedAt: `${date}T18:00:0${at}Z`, timezone: "UTC", text: `Note ${at} with Dana` }, 201)));
    await Promise.all([ctx.settled(), readNext(ctx.db, assistant), readNext(ctx.db, assistant)]);
    await ctx.settled();
    expect(read.filter((text) => text.startsWith("Note ")).sort()).toEqual(Array.from({ length: 6 }, (_, at) => `Note ${at} with Dana`));
    expect((await day(date)).notes.every(({ reading }) => reading === "done")).toBe(true);
  });
});

describe("what you deleted", () => {
  const setBack = () => ctx.db.update(notes).set({ readNextAt: null });
  /** A note that cannot be read yet, since the model is not there. */
  async function waiting(date: string, text: string): Promise<string> {
    lined.notes.set(text.slice(0, 8), new AssistantProblem("Not now.", { away: true }));
    const { id } = await write(date, text);
    lined.notes.set(text.slice(0, 8), [form("With Dana", { people: ["Dana"], how: "in_person" })]);
    shapes.length = 0;
    return id;
  }

  it("does not go to the model any more when it was still to be read, and is read once you put it back", async () => {
    const ways: ((entryId: string, noteId: string) => Promise<unknown>)[] = [
      (entryId) => send("DELETE", `/api/entries/${entryId}`),
      (_, noteId) => send("PATCH", `/api/notes/${noteId}`, { status: "dismissed" }),
    ];
    for (const [at, deleteIt] of ways.entries()) {
      const date = `2026-02-1${at}`;
      const noteId = await waiting(date, `Swimming ${at} with Dana`);
      const [entry] = (await day(date)).entries;
      await deleteIt(entry?.id ?? "", noteId);
      await setBack();
      await ctx.settled();
      expect(await readNext(ctx.db, assistant)).toBe("nothing");
      expect(shapes).toEqual([]);
      expect(await day(date)).toMatchObject({ entries: [], notes: [{ status: "dismissed" }] });

      await send("PATCH", `/api/notes/${noteId}`, { status: "inbox" });
      await ctx.settled();
      expect(shapes).toContain("note");
      const back = await day(date);
      expect(back.notes).toMatchObject([{ status: "used", reading: "done" }]);
      expect(said(back.entries[0])).toEqual(["with Dana Whitfield in_person"]);
    }
  });

  it("goes no further when it was being read just then", async () => {
    const date = "2026-02-12";
    lined.notes.set("Rowing", [form("Rowing", { people: ["Dana"], how: "in_person" })]);
    const text = "Rowing with Dana, and Omar came along";
    const open = holdModel();
    const { note } = await send<NoteUploadResult>("PUT", `/api/notes/${randomUUID()}`, { capturedAt: `${date}T18:00:00Z`, timezone: "UTC", text }, 201);
    // The first thing it is asked about the note is on its way already.
    await expect.poll(() => shapes.length).toBe(1);
    await send("DELETE", `/api/entries/${(await day(date)).entries[0]?.id}`);
    open();
    await ctx.settled();
    expect(shapes).toHaveLength(1);
    expect(await day(date)).toMatchObject({ entries: [], notes: [{ status: "dismissed" }] });

    // Left alone, the same note is asked about more than once.
    await send("PATCH", `/api/notes/${note.id}`, { status: "inbox" });
    await ctx.settled();
    expect(shapes.length).toBeGreaterThan(2);
    expect((await day(date)).notes).toMatchObject([{ reading: "done" }]);
  });

  it("is not read when only a list is left of it", async () => {
    const date = "2026-02-13";
    lined.lists.set("Dune", [{ name: "Dune", list: "To read", workMedium: "book" }]);
    lined.notes.set("Coffee", [form("Coffee with Dana", { people: ["Dana"], how: "in_person" })]);
    const { id } = await write(date, "Coffee with Dana this morning. Add Dune to my reading list.");
    // As when notes are to be read better than before.
    await ctx.db.update(notes).set({ readState: "waiting", readVersion: 1 }).where(eq(notes.id, id));
    await send("DELETE", `/api/entries/${(await day(date)).entries[0]?.id}`);
    shapes.length = 0;
    await ctx.settled();
    expect(shapes).toEqual([]);
    const [note] = (await day(date)).notes;
    expect(note).toMatchObject({ status: "used", usedIn: [{ list: true, thing: { name: "Dune" } }] });
    expect((await day(date)).entries).toEqual([]);
    await send("DELETE", `/api/lists/${note?.usedIn[0]?.id}`);
    expect((await day(date)).notes).toMatchObject([{ status: "dismissed" }]);
  });

  it("does not come back when notes are read better than before", async () => {
    // Only notes of the last two weeks are.
    const date = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);
    lined.notes.set("Chess with Dana", [form("Chess", { people: ["Dana"], how: "in_person" }), form("Heat", { works: [work("Heat", "movie")] })]);
    const { id } = await write(date, "Chess with Dana.\nThen I watched Heat.");
    const readByBetter = async () => {
      shapes.length = 0;
      await readBetter(ctx.db);
      await ctx.settled();
      return shapes.length > 0;
    };
    const byOlder = () => ctx.db.update(notes).set({ readVersion: 1 }).where(eq(notes.id, id));
    await byOlder();
    expect(await readByBetter()).toBe(true);
    const [chess, heat] = (await day(date)).entries;

    await byOlder();
    await send("DELETE", `/api/entries/${chess?.id}`);
    expect(await readByBetter()).toBe(false);
    expect((await day(date)).entries.map((entry) => entry.id)).toEqual([heat?.id]);
    // Nor when it was waiting for that already.
    await ctx.db.update(notes).set({ readVersion: 1, readState: "waiting" }).where(eq(notes.id, id));
    await send("DELETE", `/api/entries/${heat?.id}`);
    expect(await readByBetter()).toBe(false);
    expect(await day(date)).toMatchObject({ entries: [], notes: [{ status: "dismissed" }] });
  });
});

describe("a question", () => {
  it("is asked about a name that fits two, and the answer goes on the entry", async () => {
    const date = "2026-03-01";
    const sam = (title: string) => [form(title, { people: ["Sam"], how: "in_person" })];
    lined.notes.set("Lunch with Sam", sam("Lunch with Sam"));
    lined.notes.set("Sam came along", sam("Sam"));
    await write(date, "Lunch with Sam");
    await write(date, "Sam came along to the park too");
    const { entries: its, asked } = await day(date);
    // The best guess is on both until you say who it was, and that is asked once.
    expect(its.map(said)).toEqual([["with Sam Okafor in_person"], ["with Sam Okafor in_person"]]);
    expect(asked).toMatchObject([{ kind: "which", text: 'Is "Sam" Sam Okafor?', typed: true, date, entryId: its[0]?.id, words: "Lunch with Sam" }]);
    expect(labels(asked[0])).toEqual(["Yes, Sam Okafor", "Sam Reyes", "Someone new", 'Leave out "Sam" from now on']);
    // It is in the queue, the newest day first, with the entry it is about.
    const queue = await get<QuestionQueueDTO>("/api/questions");
    expect(queue.questions[0]).toEqual(asked[0]);
    expect(queue.entries.map(({ id }) => id)).toContain(its[0]?.id);
    expect((await send<QuestionQueueDTO>("GET", "/api/questions", undefined, 200, other)).questions).toEqual([]);

    await send("POST", `/api/questions/${asked[0]?.id}`, { answer: known["Sam Okafor"] }, 404, other);
    await answer(asked[0], known["Sam Reyes"] ?? "");
    const after = await day(date);
    // The same name in another note of that day is the same Sam.
    expect(after.entries.map(said)).toEqual([["with Sam Reyes in_person"], ["with Sam Reyes in_person"]]);
    expect(after.asked).toEqual([]);
    // It is still the assistant's, so it can still be put right.
    expect(after.entries[0]?.filledIn).toBe(true);
    // Sent once more, because the answer to it got lost.
    await answer(asked[0], known["Sam Reyes"] ?? "");
    expect((await day(date)).entries.map(said)).toEqual([["with Sam Reyes in_person"], ["with Sam Reyes in_person"]]);

    // Later that day it is not asked again, and nor is it after two days with the same answer.
    await write(date, "Sam came along for dinner as well");
    expect((await day(date)).asked).toEqual([]);
    await write("2026-03-02", "Lunch with Sam");
    const [next] = (await day("2026-03-02")).asked;
    expect(next).toMatchObject({ text: expect.stringMatching(/^Is "Sam" Sam (Okafor|Reyes)\?$/) });
    await answer(next, known["Sam Reyes"] ?? "");
    await write("2026-03-02", "Lunch with Sam, again");
    await write("2026-02-28", "Lunch with Sam");
    expect([...(await day("2026-03-02")).asked, ...(await day("2026-02-28")).asked]).toEqual([]);
    expect(said((await day("2026-02-28")).entries[0])).toEqual(["with Sam Reyes in_person"]);
  });

  it("can be about somebody new of the same name, who is the one from then on that day", async () => {
    const date = "2026-03-03";
    const things = [{ id: randomUUID(), kind: "person", name: "Priya Nair" }, { id: randomUUID(), kind: "person", name: "Priya Shah" }];
    await send("PUT", `/api/entries/${randomUUID()}`, { date: "2020-01-01", title: "Two of them", newThings: things, links: things.map(({ id }) => ({ thingId: id, role: "mentioned" })) }, 201);
    lined.notes.set("Tea with Priya", [form("Tea with Priya", { people: ["Priya"], how: "in_person" })]);
    await write(date, "Tea with Priya");
    await answer((await day(date)).asked[0], "new");
    expect(said((await day(date)).entries[0])).toEqual(["with Priya in_person"]);
    await write(date, "Tea with Priya, again");
    const view = await day(date);
    expect(view.asked).toEqual([]);
    expect(view.entries.map((entry) => entry.links[0]?.thing.id)).toEqual([view.entries[0]?.links[0]?.thing.id, view.entries[0]?.links[0]?.thing.id]);
  });

  it("is asked about a name that is nearly one in the log, which is known from then on", async () => {
    const date = "2026-03-04";
    lined.notes.set("Lunch with Danna", [form("Lunch with Danna", { people: ["Danna"], how: "in_person" })]);
    await write(date, "Lunch with Danna");
    const [question] = (await day(date)).asked;
    expect(question).toMatchObject({ text: 'Is "Danna" Dana Whitfield?' });
    expect(labels(question)).toEqual(["Yes, Dana Whitfield", "Someone new", 'Leave out "Danna" from now on']);
    expect(await names()).not.toContain("Danna");
    await answer(question, known["Dana Whitfield"] ?? "");
    expect(said((await day(date)).entries[0])).toEqual(["with Dana Whitfield in_person"]);
    await write("2026-03-05", "Lunch with Danna");
    expect(await day("2026-03-05")).toMatchObject({ asked: [], entries: [{ links: [{ thing: { name: "Dana Whitfield" } }] }] });
  });

  it("is asked about how you were with someone, and may turn out to be talk", async () => {
    const date = "2026-03-06";
    lined.notes.set("An hour with Dana", [form("An hour with Dana", { people: ["Dana"] })]);
    await write(date, "An hour with Dana about the new job");
    const { entries: its, asked } = await day(date);
    expect(said(its[0])).toEqual(["with Dana Whitfield unknown"]);
    expect(asked).toMatchObject([{ kind: "medium", text: "How were you with Dana Whitfield?" }]);
    await answer(asked[0], "mentioned");
    expect(said((await day(date)).entries[0])).toEqual(["mentioned Dana Whitfield"]);
  });

  it("is asked about who was there when a meal only says we, and takes names you type", async () => {
    const date = "2026-03-07";
    lined.notes.set("We had dinner", [form("Dinner at Joe's", { place: at("Joe's") })]);
    await write(date, "We had dinner at Joe's");
    const [question] = (await day(date)).asked;
    expect(question).toMatchObject({ kind: "who", text: "Who were you with at Joe's Diner?", typed: true });
    expect(labels(question)?.at(-1)).toBe("Nobody to name");
    await answer(question, "Dana, Sam and Teodor");
    const after = await day(date);
    expect(said(after.entries[0])).toEqual(["at Joe's Diner", "with Dana Whitfield in_person", "with Teodor in_person"]);
    // One of them fits two again.
    expect(after.asked).toMatchObject([{ kind: "which", text: "Which Sam do you mean?" }]);
    await answer(after.asked[0], known["Sam Reyes"] ?? "");
    const { entries: [entry] } = await day(date);
    expect(said(entry)).toContain("with Sam Reyes in_person");
    // Read again, all of them are still there, whoever is new to the log as well.
    await ctx.db.update(notes).set({ readState: "waiting", readNextAt: null }).where(eq(notes.id, entry?.sources.notes[0]?.id ?? ""));
    await ctx.settled();
    const { entries: [same], asked: left } = await day(date);
    expect(said(same).sort()).toEqual(said(entry).sort());
    expect(same?.links.map(({ thing }) => thing.id).sort()).toEqual(entry?.links.map(({ thing }) => thing.id).sort());
    expect(left).toEqual([]);
  });

  it("takes no answer for a name that is none", async () => {
    const date = "2026-03-23";
    lined.notes.set("We had dinner", [form("Dinner at Joe's", { place: at("Joe's") })]);
    const ask = async (nth: number) => {
      await write(date, `We had dinner at Joe's, ${nth}`);
      return (await day(date)).asked[0];
    };
    const before = await names();
    // Not known, and people without a name: nobody to look up later, and nothing more to ask.
    for (const [nth, said] of ["no idea", "my brother", "Some friends from work", "family"].entries()) {
      const question = await ask(nth);
      expect(question).toMatchObject({ kind: "who", typed: true });
      await answer(question, said);
      expect((await day(date)).asked).toEqual([]);
    }
    expect(await names()).toEqual(before);
    const question = await ask(9);
    await send("POST", `/api/questions/${question?.id}`, { answer: "her" }, 400);
    await answer(question, "my cousin Ottavia and her friends");
    expect(said((await day(date)).entries.find(({ body, title }) => `${title} ${body}`.includes("9")))).toEqual(["at Joe's Diner", "with Ottavia in_person"]);
  });

  it("does not make somebody of a choice that is gone", async () => {
    const date = "2026-03-24";
    lined.notes.set("Walk with Ingmar", [form("Walk with Ingmar", { people: ["Ingmar"], how: "in_person" })]);
    await write(date, "Walk with Ingmar");
    lined.notes.set("We had dinner", [form("Dinner at Joe's", { place: at("Joe's") })]);
    await write(date, "We had dinner at Joe's");
    const { asked, entries: its } = await day(date);
    const question = asked.find(({ kind }) => kind === "who");
    const gone = its.flatMap(({ links }) => links).find(({ thing }) => thing.name === "Ingmar")?.thing.id ?? "";
    await ctx.db.update(askedTable).set({ choices: [{ value: gone, label: "Ingmar" }, { value: "nobody", label: "Nobody to name" }] }).where(eq(askedTable.id, question?.id ?? ""));
    // They came with that note, and go with its entry.
    await send("DELETE", `/api/entries/${its.find(({ links }) => links.some(({ thing }) => thing.id === gone))?.id}`);
    expect(labels((await day(date)).asked.find(({ kind }) => kind === "who"))).toEqual(["Nobody to name"]);
    await send("POST", `/api/questions/${question?.id}`, { answer: gone }, 409);
    expect(await names()).not.toContain(gone);
  });

  it("says of its note whether other entries came of that", async () => {
    const date = "2026-03-25";
    lined.notes.set("Two things", [form("Lunch at Joe's", { place: at("Joe's") }), form("Called Dana", { people: ["Dana"], how: "call" })]);
    await write(date, "Two things today. Lunch at Joe's. Then I called Dana.");
    const { entries: both } = await day(date);
    expect(both.map(({ sources }) => sources.notes[0]?.otherEntries)).toEqual([1, 1]);
    // One of them is yours by now, and what you ask for on the other cannot be done without it.
    await send("POST", `/api/entries/${both[1]?.id}/right`);
    expect(await send("POST", `/api/notes/${both[0]?.sources.notes[0]?.id}/read`, undefined, 409)).toEqual({ error: "You changed or confirmed another entry that came of this note, so the note is left alone." });
    await send("DELETE", `/api/entries/${both[1]?.id}`);
    expect((await day(date)).entries.map(({ sources }) => sources.notes[0]?.otherEntries)).toEqual([undefined]);
    expect(await send("POST", "/api/notes/00000000-0000-4000-8000-000000000000/read", undefined, 404)).toEqual({ error: "This note is not in your log any more." });
  });

  it("keeps whom you named in an answer as long as there is something to put them on", async () => {
    const date = "2026-03-21";
    lined.notes.set("We had", [form("We had dinner at Joe's", { place: at("Joe's") })]);
    const note = await write(date, "We had dinner at Joe's");
    const change = async (text: string) => {
      await send("PATCH", `/api/notes/${note.id}`, { text });
      await ctx.settled();
      return (await day(date)).entries.map(said);
    };
    await answer((await day(date)).asked[0], "Ottoline");
    // A few words put right, and she is still there.
    expect(await change("We had a late dinner at Joe's")).toEqual([["at Joe's Diner", "with Ottoline in_person"]]);
    // Something else altogether, and no entry at all. Nothing else in the log knows her.
    lined.lists.set("Add Emma", [{ name: "Emma", workMedium: "book" }]);
    expect(await change("Add Emma to my reading list")).toEqual([]);
    expect(await names()).not.toContain("Ottoline");
    await send("POST", `/api/notes/${note.id}/own-words`);
  });

  it("forgets somebody new whom an answer made, once the note does not name them any more", async () => {
    const date = "2026-03-22";
    lined.notes.set("Dinner with Priya", [form("Dinner with Priya", { people: ["Priya"], how: "in_person" })]);
    const note = await write(date, "Dinner with Priya");
    const count = async () => (await names()).filter((name) => name === "Priya").length;
    const before = await count();
    await answer((await day(date)).asked[0], "new");
    expect(await count()).toBe(before + 1);
    lined.notes.set("Dinner for one", [form("Dinner for one")]);
    await send("PATCH", `/api/notes/${note.id}`, { text: "Dinner for one" });
    await ctx.settled();
    expect((await day(date)).entries.map(said)).toEqual([[]]);
    expect(await count()).toBe(before);
  });

  it("offers whoever only came up from another day first, when it was we", async () => {
    elsewhen.add("Dana");
    const text = "We finally got into Joe's Diner. Dana had booked it back in October.";
    lined.notes.set("We finally got into Joe's Diner. Dana", [form("Dinner at Joe's Diner", { people: ["Dana"], how: "in_person", place: at("Joe's Diner") })]);
    await write("2026-10-09", text);
    const { entries: made, asked } = await day("2026-10-09");
    expect(made.map(said)).toEqual([["at Joe's Diner"]]);
    expect(asked).toMatchObject([{ kind: "who", text: "Who were you with at Joe's Diner?" }]);
    expect(labels(asked[0])?.[0]).toBe("Dana Whitfield");
  });

  it("is asked about where a meal was, and what was eaten there belongs to that place", async () => {
    const date = "2026-03-08";
    lined.notes.set("Went out", [form("Dinner with Dana", { people: ["Dana"], how: "in_person", ate: plain("Gnocchi") })]);
    // It may have been at home, so that is not asked.
    lined.notes.set("Dinner with Dana", [form("Dinner with Dana", { people: ["Dana"], how: "in_person" })]);
    await write(date, "Dinner with Dana");
    expect((await day(date)).asked).toEqual([]);
    await write(date, "Went out for dinner with Dana, gnocchi", { location: { lat: 41.8801, lng: -87.63 } });
    const [question] = (await day(date)).asked;
    expect(question).toMatchObject({ kind: "where", text: "Where was the dinner?", typed: true });
    // The one you know right there is offered.
    expect(labels(question)?.[0]).toContain("Joe's Diner");
    await answer(question, "at Osteria Lucia");
    expect(said((await day(date)).entries[1])).toEqual(["at Osteria Lucia", "with Dana Whitfield in_person", "ate Gnocchi"]);
    const gnocchi = (await get<ThingDTO[]>("/api/things?kind=dish")).filter(({ name }) => name === "Gnocchi");
    expect(gnocchi).toMatchObject([{ place: { name: "Osteria Lucia" } }]);
  });

  it("is asked about how something new was, and can be skipped for good", async () => {
    const date = "2026-03-09";
    lined.notes.set("Watched Severance", [form("Severance", { works: [work("Severance", "tv")] })]);
    lined.notes.set("Watched Andor", [form("Andor", { works: [work("Andor", "tv")] })]);
    const note = await write(date, "Watched Severance");
    const [question] = (await day(date)).asked;
    expect(question).toMatchObject({ kind: "reaction", text: "How was Severance?" });
    await answer(question, "loved");
    expect(said((await day(date)).entries[0])).toEqual(["watched Severance loved"]);
    // Read again, the answer still stands and is not asked for.
    await send("POST", `/api/notes/${note.id}/read`);
    await ctx.settled();
    expect(await day(date)).toMatchObject({ asked: [], entries: [{ links: [{ detail: { reaction: "loved" } }] }] });
    // Nor is it asked about something you know.
    await write("2026-03-10", "Watched Severance");
    expect((await day("2026-03-10")).asked).toEqual([]);

    const skipped = await write(date, "Watched Andor");
    await send("POST", `/api/questions/${(await day(date)).asked[0]?.id}`, { skip: true });
    expect((await day(date)).asked).toEqual([]);
    await send("POST", `/api/notes/${skipped.id}/read`);
    await ctx.settled();
    expect((await day(date)).asked).toEqual([]);
  });

  it("goes when its entry does", async () => {
    const date = "2026-03-11";
    lined.notes.set("Lunch", [form("Lunch", { people: ["Danah"], how: "in_person" })]);
    await write(date, "Lunch with Danah");
    const view = await day(date);
    expect(view.asked).toHaveLength(1);
    await send("DELETE", `/api/entries/${view.entries[0]?.id}`);
    expect((await day(date)).asked).toEqual([]);
    expect(await send("POST", `/api/questions/${view.asked[0]?.id}`, { answer: "new" }, 404)).toMatchObject({ error: expect.any(String) });
  });
});

describe("a note that wants something on a list", () => {
  const dune = [{ name: "Dune", list: "To read", workMedium: "book" as const }];

  it("puts it there, and is no entry when it says nothing else", async () => {
    const date = "2026-04-01";
    lined.lists.set("Add Dune", [{ ...dune[0], suggestedBy: "Dana" }]);
    const note = await write(date, "Add Dune to my reading list, Dana says it's great");
    const view = await day(date);
    expect(view.entries).toEqual([]);
    expect(view.notes).toMatchObject([{ status: "used", reading: "done", usedIn: [{ title: "To read", list: true, thing: { name: "Dune" } }] }]);
    const list = (await listsNow()).find(({ name }) => name === "To read");
    expect((await get<ListPageDTO>(`/api/lists/${list?.id}`)).items).toMatchObject([{ thing: { name: "Dune" }, suggestedBy: { name: "Dana Whitfield" } }]);
    expect(read).toEqual([]);

    // Not what you meant: it is an entry in your words, and the list that was only made for it is gone.
    await send("POST", `/api/notes/${note.id}/own-words`);
    expect((await day(date)).entries).toMatchObject([{ body: null, title: "Add Dune to my reading list, Dana says it's great" }]);
    expect((await listsNow()).map(({ name }) => name)).not.toContain("To read");
    expect(await names()).not.toContain("Dune");
  });

  it("is an entry too when something happened", async () => {
    const date = "2026-04-02";
    lined.lists.set("Dune", dune);
    lined.notes.set("Coffee", [form("Coffee with Dana", { people: ["Dana"], how: "in_person", drank: plain("coffee") })]);
    await write(date, "Coffee with Dana this morning. Add Dune to my reading list.");
    const view = await day(date);
    // The model is not told about the list, and your words are all there.
    expect(read).toEqual(["Coffee with Dana this morning."]);
    expect(view.entries).toMatchObject([{ title: "Coffee with Dana this morning. Add Dune to my reading list" }]);
    expect(said(view.entries[0])).toEqual(["with Dana Whitfield in_person", "drank Coffee"]);
    expect(view.notes[0]?.usedIn).toMatchObject([{ id: view.entries[0]?.id }, { list: true, thing: { name: "Dune" } }]);
  });

  it("asks which list when there is none by that name", async () => {
    const date = "2026-04-03";
    lined.lists.set("Kasama", [{ name: "Kasama", list: "Date night", kind: "place" }]);
    await write(date, "Put Kasama on the date night list");
    const view = await day(date);
    expect(view.entries).toMatchObject([{ title: "Put Kasama on the date night list" }]);
    expect(view.asked).toMatchObject([{ kind: "list", text: 'Which list does "Kasama" go on?', entryId: view.entries[0]?.id }]);
    // Nobody reads a restaurant.
    expect(labels(view.asked[0])).toEqual(['A new one, "Date night"', "Not on a list"]);
    await answer(view.asked[0], "none");
    expect((await day(date)).entries).toHaveLength(1);

    await send<ListPageDTO>("PUT", `/api/lists/${randomUUID()}`, { name: "Dinner somewhere", ticksOff: true, suggests: { kind: "place" } });
    await write("2026-04-04", "Put Kasama on the date night list");
    const [again] = (await day("2026-04-04")).asked;
    expect(labels(again)).toEqual(["Dinner somewhere", 'A new one, "Date night"', "Not on a list"]);
    await answer(again, valueOf(again, "Dinner somewhere"));
    // It is on a list now and says nothing else, so it is no entry.
    expect(await day("2026-04-04")).toMatchObject({ entries: [], asked: [], notes: [{ status: "used", usedIn: [{ title: "Dinner somewhere" }] }] });
  });

  it("goes with what it asked for once that is off the list, and can be put back", async () => {
    const date = "2026-04-05";
    lined.lists.set("Piranesi", [{ name: "Piranesi", list: "To read", workMedium: "book" }]);
    lined.notes.set("Tea", [form("Tea with Dana", { people: ["Dana"], how: "in_person" })]);
    const only = await write(date, "Add Piranesi to my reading list");
    const [use] = (await day(date)).notes[0]?.usedIn ?? [];
    expect(use).toMatchObject({ list: true, item: expect.any(String) });
    await send("DELETE", `/api/lists/${use?.id}/items/${use?.item}`);
    expect((await day(date)).notes).toMatchObject([{ id: only.id, status: "dismissed", usedIn: [] }]);
    await send("PATCH", `/api/notes/${only.id}`, { status: "inbox" });
    await ctx.settled();
    expect((await day(date)).notes).toMatchObject([{ id: only.id, status: "used", usedIn: [{ list: true }] }]);

    // One that also says what happened keeps its entry.
    const both = await write(date, "Tea with Dana. Add Piranesi to my reading list.");
    const list = await send<ListPageDTO>("PUT", `/api/lists/${randomUUID()}`, { name: "Winter reading", description: null, ranked: false, ticksOff: true, suggests: null });
    lined.lists.set("Piranesi", [{ name: "Piranesi", list: "Winter reading", workMedium: "book" }]);
    await send("PATCH", `/api/notes/${both.id}`, { text: "Tea with Dana. Add Piranesi to my winter reading list." });
    await ctx.settled();
    expect((await get<ListPageDTO>(`/api/lists/${list.id}`)).items).toHaveLength(1);
    await send("DELETE", `/api/lists/${list.id}`);
    expect((await day(date)).notes.find(({ id }) => id === both.id)).toMatchObject({ status: "used", usedIn: [{ title: expect.stringContaining("Tea with Dana") }] });
  });
});

describe("from before notes were entries", () => {
  it("every note that was waiting is one now", async () => {
    const date = "2026-05-01";
    const [old] = await ctx.db.insert(notes).values({ ownerId, clientId: randomUUID(), capturedAt: new Date(`${date}T18:00:00Z`), timezone: "UTC", day: date, text: "An old note" }).returning({ id: notes.id });
    expect((await day(date)).entries).toEqual([]);
    expect(await ctx.db.transaction(placeWaiting)).toBe(1);
    expect(await ctx.db.transaction(placeWaiting)).toBe(0);
    expect(await day(date)).toMatchObject({ entries: [{ title: "An old note" }], notes: [{ id: old?.id, status: "used" }] });
  });

  it("a day that was told in one go is a note, unless entries were made of it already", async () => {
    await ctx.db.insert(days).values([{ ownerId, day: "2026-05-02", journal: "Dinner with Dana.\nLate night." }, { ownerId, day: "2026-05-03", journal: "A day with an entry" }]);
    await send("PUT", `/api/entries/${randomUUID()}`, { date: "2026-05-03", title: "By hand" }, 201);
    await placeTold(ctx.db);
    await placeTold(ctx.db);
    await ctx.settled();
    expect(await day("2026-05-02")).toMatchObject({ journal: null, entries: [{ body: "Dinner with Dana.\nLate night." }], notes: [{ day: "2026-05-02" }] });
    expect(await day("2026-05-03")).toMatchObject({ journal: "A day with an entry", entries: [{ title: "By hand" }], notes: [] });
  });

  it("an app that asks for suggestions gets the day as entries, once", async () => {
    const date = "2026-05-04";
    lined.notes.set("Lunch with Dana", [form("Lunch with Dana", { people: ["Dana"], how: "in_person" })]);
    await send("PUT", `/api/days/${date}/journal`, { text: "Lunch with Dana" });
    const first = await send<DayDTO>("POST", `/api/days/${date}/suggest`, { journal: "Lunch with Dana" }, 202);
    expect(first).toMatchObject({ session: null, journal: null, entries: [{ title: "Lunch with Dana" }] });
    await send("POST", `/api/days/${date}/suggest`, { journal: "Lunch with Dana", compact: true }, 202);
    await ctx.settled();
    expect((await day(date)).entries.map(said)).toEqual([["with Dana Whitfield in_person"]]);
    expect(await get("/api/days/open?today=2026-05-04")).toEqual({ since: null, days: [], count: 0 });
    expect(await send("PUT", `/api/proposals/${randomUUID()}`, { status: "rejected" }, 409)).toMatchObject({ error: expect.stringContaining("Update the app") });
    expect(await send("POST", `/api/sessions/${randomUUID()}/answers`, { enough: true }, 409)).toMatchObject({ error: expect.stringContaining("Update the app") });
  });
});

it("keeps the time of an entry the assistant wrote equal to when it was last changed, and only then", async () => {
  const rows = await ctx.db.select({ clio: entries.clioAt, same: sql<boolean>`${entries.clioAt} = ${entries.updatedAt}` }).from(entries).where(eq(entries.ownerId, ownerId));
  expect(rows.filter(({ clio }) => clio !== null).every(({ same }) => same)).toBe(true);
  expect(rows.some(({ clio }) => clio === null)).toBe(true);
});
