import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import type {
  DayDTO,
  DaySummaryDTO,
  EntryDTO,
  NoteUploadResult,
  SameNameProblem,
  ThingDTO,
  ThingPageDTO,
} from "@forget-me-not/schema";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { importText } from "../src/import/load.ts";
import { createUser } from "../src/users.ts";
import { BASE_URL, createTestContext, type TestContext } from "./helpers.ts";

const OWNER = "owner@example.com";
const OTHER = "other@example.com";
const SAMPLE = readFileSync(new URL("../../../fixtures/sample.jsonl", import.meta.url), "utf8");

let ctx: TestContext;
let cookie: string;
let otherCookie: string;
/** The sample's things, by name. */
let sample: Record<string, ThingDTO>;

beforeAll(async () => {
  ctx = await createTestContext();
  const owner = await createUser(ctx.db, { email: OWNER, name: "Owner" });
  await createUser(ctx.db, { email: OTHER, name: "Other" });
  const loaded = await importText(ctx.db, owner.id, SAMPLE);
  expect(loaded.ok).toBe(true);
  cookie = await ctx.login(OWNER);
  otherCookie = await ctx.login(OTHER);
  sample = Object.fromEntries((await things()).map((thing) => [thing.name, thing]));
});

afterAll(async () => {
  await ctx.cleanup();
});

function send(method: string, path: string, body: unknown, as: string | null = cookie) {
  return ctx.app.request(path, {
    method,
    headers: { "content-type": "application/json", origin: BASE_URL, ...(as ? { cookie: as } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function read<T>(path: string, as = cookie): Promise<T> {
  const res = await ctx.get(path, { cookie: as });
  expect(res.status).toBe(200);
  return (await res.json()) as T;
}

const things = (as = cookie) => read<ThingDTO[]>("/api/things", as);
const day = (date: string, as = cookie) => read<DayDTO>(`/api/days/${date}`, as);
const page = (id: string, as = cookie) => read<ThingPageDTO>(`/api/things/${id}`, as);
const save = (id: string, body: unknown, as: string | null = cookie) => send("PUT", `/api/entries/${id}`, body, as);

/** Midday in Chicago on the given date, so the note lands on that date. */
const at = (date: string, time = "12:00:00") => ({ capturedAt: `${date}T${time}.000-06:00`, timezone: "America/Chicago" });

async function note(date: string, extra: Record<string, unknown> = {}, as = cookie) {
  const res = await send("PUT", `/api/notes/${randomUUID()}`, { ...at(date), ...extra }, as);
  expect(res.status).toBe(201);
  return ((await res.json()) as NoteUploadResult).note;
}

/** A note with one file that has not been uploaded yet. */
async function noteWithFile(date: string, kind: "photo" | "audio" = "photo", time = "12:00:00") {
  const bytes = randomBytes(1024);
  const clientId = randomUUID();
  const made = await note(date, {
    ...at(date, time),
    attachments: [{ clientId, kind, mimeType: kind === "photo" ? "image/jpeg" : "audio/mp4", byteSize: bytes.length }],
  });
  const upload = () =>
    ctx.app.request(`/api/media/${clientId}`, {
      method: "PUT",
      headers: { "content-type": "application/octet-stream", origin: BASE_URL, cookie },
      body: bytes,
    });
  return { note: made, upload };
}

async function mark(date: string, status: string, as = cookie): Promise<DayDTO> {
  const res = await send("PUT", `/api/days/${date}`, { status }, as);
  expect(res.status).toBe(200);
  return (await res.json()) as DayDTO;
}

describe("which day a note belongs to", () => {
  it("is the date it was where the note was captured", async () => {
    // 03:30 UTC on the 11th is still the evening of the 10th in Chicago.
    const evening = await note("2026-01-10", { capturedAt: "2026-01-11T03:30:00.000Z", text: "Late dinner" });
    expect(evening.day).toBe("2026-01-10");
    expect((await day("2026-01-10")).notes.map((n) => n.id)).toEqual([evening.id]);
    expect((await day("2026-01-11")).notes).toEqual([]);

    // 16:00 UTC on the 14th is already the 15th in Tokyo.
    const abroad = await note("2026-01-15", { capturedAt: "2026-01-14T16:00:00.000Z", timezone: "Asia/Tokyo", text: "Breakfast" });
    expect(abroad.day).toBe("2026-01-15");
  });

  it("keeps a note whose timezone nobody recognizes", async () => {
    const odd = await note("2026-01-20", { capturedAt: "2026-01-20T23:30:00.000Z", timezone: "Mars/Olympus", text: "Far away" });
    expect(odd.day).toBe("2026-01-20");
  });

  it("lists a day's notes in the order they were captured", async () => {
    const second = await note("2026-01-25", { ...at("2026-01-25", "19:00:00"), text: "second" });
    const first = await note("2026-01-25", { ...at("2026-01-25", "08:00:00"), text: "first" });
    expect((await day("2026-01-25")).notes.map((n) => n.id)).toEqual([first.id, second.id]);
  });
});

describe("a day written by hand", () => {
  const date = "2026-12-21";
  const entryId = randomUUID();
  let dinnerNote: string;

  it("has the note as an entry, in its own words", async () => {
    const jotted = await note(date, { text: "Dinner at Joe's with Grandma, had the short rib" });
    dinnerNote = jotted.id;
    const view = await day(date);
    expect(view.entries).toMatchObject([{ title: "Dinner at Joe's with Grandma, had the short rib", body: null, status: "confirmed", filledIn: false, links: [], sources: { notes: [{ id: dinnerNote }] } }]);
    expect(view.notes).toHaveLength(1);
    expect(view.notes[0]).toMatchObject({ id: dinnerNote, status: "used", usedIn: [{ id: view.entries[0]?.id }] });
  });

  it("takes an entry of yours for the note in place of that one", async () => {
    const res = await save(entryId, {
      date,
      title: "Dinner at Joe's",
      links: [
        { thingId: sample["Joe's Diner"]?.id, role: "at" },
        { thingId: sample["Grandma Jo"]?.id, role: "with", detail: { medium: "in_person" } },
        { thingId: sample["Short rib"]?.id, role: "ate", detail: { reaction: "loved" } },
      ],
      tags: ["family"],
      noteIds: [dinnerNote],
    });
    expect(res.status).toBe(201);
    const entry = (await res.json()) as EntryDTO;
    expect(entry).toMatchObject({ id: entryId, date, precision: "day", title: "Dinner at Joe's", status: "confirmed", tags: ["family"] });
    expect(entry.links.map((l) => `${l.role} ${l.thing.name}`)).toEqual(["at Joe's Diner", "with Grandma Jo", "ate Short rib"]);
    expect(entry.sources.notes.map((n) => n.id)).toEqual([dinnerNote]);

    const view = await day(date);
    expect(view.entries.map((e) => e.id)).toEqual([entryId]);
    expect(view.notes[0]).toMatchObject({ status: "used", usedIn: [{ id: entryId, title: "Dinner at Joe's", date }] });
  });

  it("is found under both the person and the place", async () => {
    const grandma = await page(sample["Grandma Jo"]?.id ?? "");
    expect(grandma.last).toMatchObject({ entryId, date });
    // The sample's 2019 dinner and this one. The sample's phone call does not count.
    expect(grandma.times).toBe(2);
    expect(grandma.entries[0]?.id).toBe(entryId);

    const joes = await page(sample["Joe's Diner"]?.id ?? "");
    expect(joes.last).toMatchObject({ entryId, date });
    expect(joes.dishes.map((d) => d.name)).toEqual(["Short rib"]);
    expect(joes.entries.map((e) => e.id)).toContain(entryId);
  });

  it("has a photo that arrives afterwards as an entry of its own, until you add it to one", async () => {
    const before = (await day(date)).entries;
    const late = await noteWithFile(date, "photo", "19:30:00");
    expect((await late.upload()).status).toBe(200);
    const view = await day(date);
    expect(view.entries).toMatchObject([before[0], { title: null, body: null, sources: { notes: [{ id: late.note.id, media: [{ stored: true }] }] } }]);

    const res = await save(entryId, {
      date,
      title: "Dinner at Joe's",
      links: before[0]?.links.map((l) => ({ thingId: l.thing.id, role: l.role, detail: l.detail })),
      tags: ["family"],
      noteIds: [dinnerNote, late.note.id],
    });
    expect(res.status).toBe(200);
    const done = await day(date);
    expect(done.entries.map((e) => e.id)).toEqual([entryId]);
    expect(done.entries[0]?.sources.notes.map((n) => n.id)).toEqual([dinnerNote, late.note.id]);
    expect(done.entries[0]?.sources.notes[1]?.media[0]?.stored).toBe(true);
  });
});

describe("the last time you saw someone", () => {
  const person = randomUUID();
  const withThem = (medium: string) => [{ thingId: person, role: "with", detail: { medium } }];
  const last = async () => (await page(person)).last?.date ?? null;

  it("counts only confirmed entries where you were with them in person", async () => {
    const first = await save(randomUUID(), {
      date: "2026-11-01",
      title: "Lunch",
      newThings: [{ id: person, kind: "person", name: "Priya Raman" }],
      links: withThem("in_person"),
    });
    expect(first.status).toBe(201);
    expect(await last()).toBe("2026-11-01");

    expect((await save(randomUUID(), { date: "2026-11-10", title: "Phone call", links: withThem("call") })).status).toBe(201);
    expect((await save(randomUUID(), { date: "2026-11-12", title: "Texted", links: withThem("message") })).status).toBe(201);
    expect((await save(randomUUID(), { date: "2026-11-14", title: "Not sure how", links: withThem("unknown") })).status).toBe(201);
    expect(
      (await save(randomUUID(), { date: "2026-11-16", title: "Talked about her", links: [{ thingId: person, role: "mentioned" }] })).status,
    ).toBe(201);
    expect(await last()).toBe("2026-11-01");

    // A suggestion that has not been accepted is not part of the log.
    const suggestion = randomUUID();
    const proposed = { date: "2026-11-20", title: "Coffee", links: withThem("in_person") };
    expect((await save(suggestion, { ...proposed, status: "proposed" })).status).toBe(201);
    expect(await last()).toBe("2026-11-01");
    expect((await page(person)).entries.map((e) => e.id)).not.toContain(suggestion);
    expect((await read<EntryDTO[]>("/api/entries")).map((e) => e.id)).not.toContain(suggestion);
    // It is still on its day, waiting to be accepted.
    expect((await day("2026-11-20")).entries.map((e) => [e.id, e.status])).toEqual([[suggestion, "proposed"]]);

    expect((await save(suggestion, proposed)).status).toBe(200);
    const after = await page(person);
    expect(after.last?.date).toBe("2026-11-20");
    expect(after.times).toBe(2);
    expect(after.entries).toHaveLength(6);
  });
});

describe("new things", () => {
  it("are made together with the entry, and only once", async () => {
    const entry = randomUUID();
    const place = randomUUID();
    const dish = randomUUID();
    const friend = randomUUID();
    const body = {
      date: "2026-09-03",
      title: "Dinner out",
      newThings: [
        { id: dish, kind: "dish", name: "Tiramisu", placeId: place },
        { id: place, kind: "place", name: "Luigi's", data: { category: "restaurant" } },
        { id: friend, kind: "person", name: "Sam Okafor" },
      ],
      links: [
        { thingId: place, role: "at" },
        { thingId: dish, role: "ate", detail: { reaction: "liked" } },
        { thingId: friend, role: "with", detail: { medium: "in_person" } },
      ],
    };
    const before = (await things()).length;
    expect((await save(entry, body)).status).toBe(201);
    const made = await things();
    expect(made).toHaveLength(before + 3);
    expect(made.find((t) => t.id === dish)).toMatchObject({ kind: "dish", name: "Tiramisu", place: { id: place, name: "Luigi's" } });
    expect(made.find((t) => t.id === place)?.data).toEqual({ category: "restaurant" });

    // The same save again, as after a dropped connection: nothing is made twice.
    expect((await save(entry, body)).status).toBe(200);
    expect(await things()).toHaveLength(before + 3);
    expect((await day("2026-09-03")).entries).toHaveLength(1);
  });

  it("are not made when the entry cannot be saved", async () => {
    const before = (await things()).length;
    const nobody = randomUUID();
    const res = await save(randomUUID(), {
      date: "2026-09-04",
      title: "Will not save",
      newThings: [{ id: nobody, kind: "person", name: "Nobody Yet" }],
      links: [
        { thingId: nobody, role: "with", detail: { medium: "in_person" } },
        { thingId: sample["Grandma Jo"]?.id, role: "at" },
      ],
    });
    expect(res.status).toBe(400);
    expect(await things()).toHaveLength(before);
    expect((await day("2026-09-04")).entries).toEqual([]);
  });

  it("must be used by the entry and fit their kind", async () => {
    const unused = await save(randomUUID(), {
      date: "2026-09-05",
      title: "Loose end",
      newThings: [{ id: randomUUID(), kind: "person", name: "Unused Person" }],
    });
    expect(unused.status).toBe(400);

    const film = randomUUID();
    const noMedium = await save(randomUUID(), {
      date: "2026-09-05",
      newThings: [{ id: film, kind: "work", name: "Some Film" }],
      links: [{ thingId: film, role: "watched" }],
    });
    expect(noMedium.status).toBe(400);

    const placedPerson = randomUUID();
    const personWithPlace = await save(randomUUID(), {
      date: "2026-09-05",
      newThings: [{ id: placedPerson, kind: "person", name: "Placed Person", placeId: sample["Joe's Diner"]?.id }],
      links: [{ thingId: placedPerson, role: "mentioned" }],
    });
    expect(personWithPlace.status).toBe(400);

    const dish = randomUUID();
    const dishAtPerson = await save(randomUUID(), {
      date: "2026-09-05",
      newThings: [{ id: dish, kind: "dish", name: "Odd Dish", placeId: sample["Grandma Jo"]?.id }],
      links: [{ thingId: dish, role: "ate" }],
    });
    expect(dishAtPerson.status).toBe(400);
    expect((await things()).map((t) => t.name)).not.toContain("Odd Dish");
  });
});

describe("a new name that is already in the log", () => {
  it("is held back with the matches, then made only when you say it is someone else", async () => {
    const entry = randomUUID();
    const other = randomUUID();
    const body = (allowSameName?: boolean) => ({
      date: "2026-08-02",
      title: "Met the other grandma",
      newThings: [{ id: other, kind: "person", name: "grandma", ...(allowSameName ? { allowSameName } : {}) }],
      links: [{ thingId: other, role: "with", detail: { medium: "in_person" } }],
    });

    const held = await save(entry, body());
    expect(held.status).toBe(409);
    const problem = (await held.json()) as SameNameProblem;
    expect(problem.sameName).toEqual([
      { id: other, kind: "person", name: "grandma", existing: [{ id: sample["Grandma Jo"]?.id, kind: "person", name: "Grandma Jo" }] },
    ]);
    expect(problem.error).toContain("Grandma Jo");
    // Nothing was written: no second grandma and no entry.
    expect((await things()).filter((t) => t.kind === "person" && /grandma/i.test(t.name))).toHaveLength(1);
    expect((await day("2026-08-02")).entries).toEqual([]);

    expect((await save(entry, body(true))).status).toBe(201);
    expect((await things()).filter((t) => t.kind === "person" && /grandma/i.test(t.name))).toHaveLength(2);

    // With two of them, a third one is asked about with both.
    const third = randomUUID();
    const again = await save(randomUUID(), {
      date: "2026-08-03",
      newThings: [{ id: third, kind: "person", name: "Grandma" }],
      links: [{ thingId: third, role: "mentioned" }],
    });
    expect(again.status).toBe(409);
    expect(((await again.json()) as SameNameProblem).sameName[0]?.existing).toHaveLength(2);
  });

  it("treats a dish as its name together with its place", async () => {
    const elsewhere = randomUUID();
    const theirRib = randomUUID();
    const res = await save(randomUUID(), {
      date: "2026-08-10",
      title: "Short rib somewhere else",
      newThings: [
        { id: elsewhere, kind: "place", name: "The Smokehouse" },
        { id: theirRib, kind: "dish", name: "Short rib", placeId: elsewhere },
      ],
      links: [
        { thingId: elsewhere, role: "at" },
        { thingId: theirRib, role: "ate" },
      ],
    });
    expect(res.status).toBe(201);

    const sameAgain = randomUUID();
    const atJoes = await save(randomUUID(), {
      date: "2026-08-11",
      newThings: [{ id: sameAgain, kind: "dish", name: "short rib", placeId: sample["Joe's Diner"]?.id }],
      links: [{ thingId: sameAgain, role: "ate" }],
    });
    expect(atJoes.status).toBe(409);
    expect(((await atJoes.json()) as SameNameProblem).sameName[0]?.existing).toEqual([
      { id: sample["Short rib"]?.id, kind: "dish", name: "Short rib" },
    ]);
  });
});

describe("a new place that is already in the log", () => {
  it("is asked about first, and the new dish served there waits with it", async () => {
    const entry = randomUUID();
    const place = randomUUID();
    const dish = randomUUID();
    const body = (allowSameName?: boolean) => ({
      date: "2026-08-12",
      title: "The other Joe's",
      newThings: [
        // The dish is listed first on purpose: the order sent must not matter.
        { id: dish, kind: "dish", name: "Pancakes", placeId: place },
        { id: place, kind: "place", name: "joe's diner", ...(allowSameName ? { allowSameName } : {}) },
      ],
      links: [
        { thingId: place, role: "at" },
        { thingId: dish, role: "ate" },
      ],
    });

    const held = await save(entry, body());
    expect(held.status).toBe(409);
    expect(((await held.json()) as SameNameProblem).sameName).toEqual([
      { id: place, kind: "place", name: "joe's diner", existing: [{ id: sample["Joe's Diner"]?.id, kind: "place", name: "Joe's Diner" }] },
    ]);
    // Nothing was written, the dish included.
    expect((await things()).filter((t) => t.name === "Pancakes" || t.id === place)).toEqual([]);
    expect((await day("2026-08-12")).entries).toEqual([]);

    expect((await save(entry, body(true))).status).toBe(201);
    const made = (await things()).find((t) => t.id === dish);
    expect(made).toMatchObject({ name: "Pancakes", place: { id: place, name: "joe's diner" } });
  });
});

describe("what an entry must look like", () => {
  const grandma = () => sample["Grandma Jo"]?.id;
  const joes = () => sample["Joe's Diner"]?.id;

  it("needs a login", async () => {
    expect((await save(randomUUID(), { date: "2026-06-01", title: "x" }, null)).status).toBe(401);
    expect((await ctx.get("/api/days/2026-06-01")).status).toBe(401);
    expect((await ctx.get("/api/days")).status).toBe(401);
    expect((await ctx.get(`/api/things/${grandma()}`)).status).toBe(401);
  });

  it("refuses links that do not make sense", async () => {
    const cases: Record<string, unknown> = {
      "with, without saying how": { date: "2026-06-01", links: [{ thingId: grandma(), role: "with" }] },
      "how, on a place": { date: "2026-06-01", links: [{ thingId: joes(), role: "at", detail: { medium: "in_person" } }] },
      "at a person": { date: "2026-06-01", links: [{ thingId: grandma(), role: "at" }] },
      "ate a place": { date: "2026-06-01", links: [{ thingId: joes(), role: "ate" }] },
      "the same link twice": {
        date: "2026-06-01",
        links: [
          { thingId: joes(), role: "at" },
          { thingId: joes(), role: "at" },
        ],
      },
      "a thing that does not exist": { date: "2026-06-01", links: [{ thingId: randomUUID(), role: "mentioned" }] },
      "nothing in it": { date: "2026-06-01", title: "  ", body: "" },
      "a date that is not one": { date: "2026-02-30", title: "x" },
      "a note that does not exist": { date: "2026-06-01", title: "x", noteIds: [randomUUID()] },
      "a file that does not exist": { date: "2026-06-01", title: "x", mediaIds: [randomUUID()] },
      "an unknown field": { date: "2026-06-01", title: "x", mood: "great" },
    };
    for (const [what, body] of Object.entries(cases)) {
      expect((await save(randomUUID(), body)).status, what).toBe(400);
    }
    expect((await save("not-an-id", { date: "2026-06-01", title: "x" })).status).toBe(400);
    expect((await day("2026-06-01")).entries).toEqual([]);
  });

  it("treats an id in capital letters as the same id", async () => {
    const date = "2026-09-05";
    const jotted = await note(date, { text: "Coffee with a new neighbor" });
    const entry = randomUUID();
    const neighbor = randomUUID();
    const body = {
      date,
      title: "Coffee",
      newThings: [{ id: neighbor.toUpperCase(), kind: "person", name: "Capital Letters Neighbor" }],
      links: [{ thingId: neighbor.toUpperCase(), role: "with", detail: { medium: "in_person" } }],
      noteIds: [jotted.id.toUpperCase()],
    };

    const first = await save(entry.toUpperCase(), body);
    expect(first.status).toBe(201);
    const saved = (await first.json()) as EntryDTO;
    expect(saved.id).toBe(entry);
    expect(saved.links.map((link) => link.thing.id)).toEqual([neighbor]);
    expect(saved.sources.notes.map((n) => n.id)).toEqual([jotted.id]);

    // The same save again, still in capitals, is the same entry and makes nothing twice.
    expect((await save(entry.toUpperCase(), body)).status).toBe(200);
    expect((await things()).filter((t) => t.name === "Capital Letters Neighbor")).toHaveLength(1);
    const view = await day(date);
    expect(view.entries.map((e) => e.id)).toEqual([entry]);
    expect(view.notes).toMatchObject([{ id: jotted.id, status: "used", usedIn: [{ id: entry }] }]);

    // And it can be deleted by the same spelling, and the note with it.
    expect((await send("DELETE", `/api/entries/${entry.toUpperCase()}`, undefined)).status).toBe(200);
    expect(await day(date)).toMatchObject({ entries: [], notes: [{ id: jotted.id, status: "dismissed", usedIn: [] }] });
  });

  it("says so when the words hold a character that cannot be saved", async () => {
    const date = "2026-09-06";
    for (const body of [
      { date, title: "Bad\u0000title" },
      { date, body: "Fine title, bad\u0000words", title: "Fine" },
      { date, title: "Fine", tags: ["bad\u0000tag"] },
      { date, title: "Fine", newThings: [{ id: randomUUID(), kind: "person", name: "Bad\u0000Name" }] },
    ]) {
      const res = await save(randomUUID(), body);
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: string }).error).toBe("That text has a character that cannot be saved.");
    }
    expect((await day(date)).entries).toEqual([]);
    // The same letters typed out as ordinary text are fine.
    expect((await save(randomUUID(), { date, title: "A backslash, then u0000: \\u0000" })).status).toBe(201);
  });

  it("accepts a month or a year as the date, and keeps such an entry out of the day view", async () => {
    const id = randomUUID();
    const res = await save(id, { date: "2014-06", title: "Moved house" });
    expect(res.status).toBe(201);
    expect((await res.json()) as EntryDTO).toMatchObject({ date: "2014-06", precision: "month" });
    expect((await day("2014-06-01")).entries).toEqual([]);
  });
});

describe("accounts are separate", () => {
  it("never shows or changes another account's days, entries, notes or things", async () => {
    const date = "2026-05-05";
    const mine = await note(date, { text: "Mine" });
    const entry = randomUUID();
    expect((await save(entry, { date, title: "Private", noteIds: [mine.id] })).status).toBe(201);
    await mark(date, "reviewed");

    const theirs = await day(date, otherCookie);
    expect(theirs).toMatchObject({ status: "open", notes: [], entries: [] });
    expect(await read<DaySummaryDTO[]>("/api/days", otherCookie)).toEqual([]);
    expect((await ctx.get(`/api/things/${sample["Grandma Jo"]?.id}`, { cookie: otherCookie })).status).toBe(404);

    // Cannot overwrite, delete, link to or build on anything of mine.
    expect((await save(entry, { date, title: "Taken over" }, otherCookie)).status).toBe(404);
    expect((await send("DELETE", `/api/entries/${entry}`, undefined, otherCookie)).status).toBe(404);
    expect(
      (await save(randomUUID(), { date, links: [{ thingId: sample["Grandma Jo"]?.id, role: "mentioned" }] }, otherCookie)).status,
    ).toBe(400);
    expect((await save(randomUUID(), { date, title: "x", noteIds: [mine.id] }, otherCookie)).status).toBe(400);
    const dish = randomUUID();
    expect(
      (
        await save(
          randomUUID(),
          { date, newThings: [{ id: dish, kind: "dish", name: "Pie", placeId: sample["Joe's Diner"]?.id }], links: [{ thingId: dish, role: "ate" }] },
          otherCookie,
        )
      ).status,
    ).toBe(400);

    // Their marking the same date does nothing to mine.
    await mark(date, "skipped", otherCookie);
    const still = await day(date);
    expect(still.status).toBe("reviewed");
    expect(still.entries.map((e) => [e.id, e.title])).toEqual([[entry, "Private"]]);

    // The other account's own same-named person is no match for mine, and mine is none for theirs.
    const theirGrandma = randomUUID();
    const res = await save(
      randomUUID(),
      { date, newThings: [{ id: theirGrandma, kind: "person", name: "Grandma" }], links: [{ thingId: theirGrandma, role: "mentioned" }] },
      otherCookie,
    );
    expect(res.status).toBe(201);
  });
});

describe("editing and removing an entry", () => {
  const date = "2026-10-05";

  it("replaces links, tags and sources, and a note you take out is an entry of its own again", async () => {
    const first = await note(date, { ...at(date, "09:00:00"), text: "one" });
    const second = await note(date, { ...at(date, "15:00:00"), text: "two" });
    const id = randomUUID();
    const created = await save(id, {
      date,
      title: "Birthday lunch",
      body: "Long table by the window.",
      tags: ["birthday", "family"],
      links: [
        { thingId: sample["Joe's Diner"]?.id, role: "at" },
        { thingId: sample["Sam Rivera"]?.id, role: "with", detail: { medium: "in_person" } },
      ],
      noteIds: [first.id, second.id],
    });
    expect(created.status).toBe(201);
    expect((await day(date)).notes.map((n) => n.status)).toEqual(["used", "used"]);

    const edited = await save(id, {
      date,
      title: "Birthday lunch at Joe's",
      tags: ["family"],
      links: [{ thingId: sample["Grandma Jo"]?.id, role: "with", detail: { medium: "video" } }],
      noteIds: [first.id],
    });
    expect(edited.status).toBe(200);
    const entry = (await edited.json()) as EntryDTO;
    expect(entry).toMatchObject({ title: "Birthday lunch at Joe's", body: null, tags: ["family"] });
    expect(entry.links.map((l) => `${l.role} ${l.thing.name} ${l.detail.medium}`)).toEqual(["with Grandma Jo video"]);
    expect(entry.sources.notes.map((n) => n.id)).toEqual([first.id]);

    const view = await day(date);
    expect(view.entries.map((e) => [e.id === id, e.sources.notes.map((n) => n.id)])).toEqual([
      [true, [first.id]],
      [false, [second.id]],
    ]);
    expect(view.notes.map((n) => [n.status, n.usedIn.length])).toEqual([
      ["used", 1],
      ["used", 1],
    ]);

    // Moving it to another day takes it off this one.
    expect((await save(id, { date: "2026-10-06", title: "Birthday lunch at Joe's", noteIds: [first.id] })).status).toBe(200);
    expect((await day(date)).entries.map((e) => e.sources.notes.map((n) => n.id))).toEqual([[second.id]]);
    expect((await day("2026-10-06")).entries.map((e) => e.id)).toEqual([id]);
    expect((await day(date)).notes[0]?.usedIn).toEqual([{ id, title: "Birthday lunch at Joe's", date: "2026-10-06" }]);

    const thingsBefore = (await things()).length;
    expect((await send("DELETE", `/api/entries/${id}`, undefined)).status).toBe(200);
    expect((await send("DELETE", `/api/entries/${id}`, undefined)).status).toBe(404);
    expect((await day("2026-10-06")).entries).toEqual([]);
    // The note it was built from is gone with it, and can be put back.
    expect((await day(date)).notes.map((n) => [n.status, n.usedIn.length])).toEqual([
      ["dismissed", 0],
      ["used", 1],
    ]);
    expect(await things()).toHaveLength(thingsBefore);
  });

  it("can be built from a single file as well as from a note", async () => {
    const withPhoto = await noteWithFile("2026-10-09");
    expect((await withPhoto.upload()).status).toBe(200);
    const file = (await day("2026-10-09")).notes[0]?.media[0];
    const res = await save(randomUUID(), { date: "2026-10-09", title: "Just the photo", mediaIds: [file?.id] });
    expect(res.status).toBe(201);
    const entry = (await res.json()) as EntryDTO;
    expect(entry.sources).toMatchObject({ notes: [], media: [{ id: file?.id, stored: true }] });
  });
});

describe("a note written later", () => {
  it("is about the day you write it for", async () => {
    const date = "2026-07-01";
    const written = await note("2026-07-04", { day: date, text: "Forgot about this" });
    expect(written).toMatchObject({ day: date, capturedAt: "2026-07-04T18:00:00.000Z" });
    expect((await day(date)).entries).toMatchObject([{ date, title: "Forgot about this" }]);
    expect((await day("2026-07-04")).entries).toEqual([]);
    expect((await send("PUT", `/api/notes/${randomUUID()}`, { ...at(date), day: "last week", text: "x" })).status).toBe(400);
  });

  it("goes after what was written before it, and an entry without a note where it was saved", async () => {
    const date = "2026-07-07";
    await note(date, { ...at(date, "21:00:00"), text: "Evening" });
    await note(date, { ...at(date, "08:00:00"), text: "Morning" });
    await note("2026-07-09", { day: date, text: "Two days later" });
    expect((await save(randomUUID(), { date, title: "By hand, just now" })).status).toBe(201);
    expect((await day(date)).entries.map((e) => e.title)).toEqual(["Morning", "Evening", "Two days later", "By hand, just now"]);
  });

  it("leaves every other entry exactly as it was", async () => {
    const date = "2026-07-06";
    const id = randomUUID();
    expect(
      (
        await save(id, {
          date,
          title: "Museum",
          body: "Stayed until closing.",
          tags: ["art"],
          links: [{ thingId: sample["Sam Rivera"]?.id, role: "with", detail: { medium: "in_person" } }],
        })
      ).status,
    ).toBe(201);
    const [before] = (await day(date)).entries;
    await note(date, { text: "Ticket stub" });
    await note(date, { text: "And the cafe after" });
    const after = await day(date);
    expect(after.entries).toHaveLength(3);
    expect(after.entries.find((entry) => entry.id === id)).toEqual(before);
  });
});

describe("where a day stands", () => {
  it("can still be marked by an app from before, and goes no further than that", async () => {
    const date = "2026-04-01";
    const reviewed = await mark(date, "reviewed");
    expect(reviewed.reviewedAt).not.toBeNull();
    await note(date, { text: "Something new" });
    expect((await day(date)).status).toBe("reviewed");
    expect(await mark(date, "open")).toMatchObject({ status: "open", reviewedAt: null });

    expect((await send("PUT", `/api/days/${date}`, { status: "reopened" })).status).toBe(400);
    expect((await send("PUT", "/api/days/2026-04-31", { status: "reviewed" })).status).toBe(400);
    expect((await send("PUT", "/api/days/2026-04", { status: "reviewed" })).status).toBe(400);
    expect((await ctx.get("/api/days/yesterday", { cookie })).status).toBe(400);
  });

  it("lists the days that have something, newest first", async () => {
    const date = "2026-03-10";
    const used = await note(date, { text: "Used" });
    await note(date, { text: "In its own words" });
    const dropped = await note(date, { text: "Dropped" });
    expect((await send("PATCH", `/api/notes/${dropped.id}`, { status: "dismissed" })).status).toBe(200);
    expect((await save(randomUUID(), { date, title: "Something", noteIds: [used.id] })).status).toBe(201);
    expect((await save(randomUUID(), { date, title: "A suggestion", status: "proposed" })).status).toBe(201);
    // A day with only a dismissed note has nothing to it.
    const onlyDropped = await note("2026-03-11", { text: "Never mind" });
    expect((await send("PATCH", `/api/notes/${onlyDropped.id}`, { status: "dismissed" })).status).toBe(200);

    const list = await read<DaySummaryDTO[]>("/api/days?limit=366");
    expect(list.map((d) => d.date)).toEqual([...list.map((d) => d.date)].sort().reverse());
    expect(list.find((d) => d.date === date)).toEqual({ date, status: "open", notes: 2, waiting: 0, entries: 2, told: false });
    expect(list.find((d) => d.date === "2026-03-11")).toBeUndefined();
    expect(list.find((d) => d.date === "2026-12-21")).toMatchObject({ notes: 2, waiting: 0, entries: 1 });
    expect(list.find((d) => d.date === "2026-07-01")).toMatchObject({ notes: 1, entries: 1 });
    // Entries dated only to a month never show up as a day.
    expect(list.find((d) => d.date === "2019-05-01")).toBeUndefined();

    expect(await read<DaySummaryDTO[]>("/api/days?limit=2")).toHaveLength(2);
  });
});
