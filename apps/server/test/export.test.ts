import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import { type DayDTO, type EntryDTO, type ListPageDTO, type NewThing, type NoteUploadResult, parseImportText, type TagPageDTO, textInZip, textsInZip, type ThingPageDTO } from "@forget-me-not/schema";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ZipFile } from "yazl";
import { days, entries, lists, media, notes, thingIds } from "../src/db/schema.ts";
import { collectLog } from "../src/export/log.ts";
import { zipOf } from "../src/export/zip.ts";
import { createTestContext, type TestContext } from "./helpers.ts";
import { type Person, person, records } from "./person.ts";

/** Everything in a log as one file, and that file brought in again. */

const TODAY = "2026-12-22";

/** An export without quick notes and without what points at them, which is what an import brings back. */
const withoutNotes = (text: string) =>
  records(text)
    .filter(({ type }) => type !== "note")
    .map(({ fromNotes: _notes, fromNote: _asked, fromFiles: _files, ...record }) => ({
      ...record,
      ...(Array.isArray(record.items) ? { items: (record.items as Record<string, unknown>[]).map(({ fromNote: _note, ...item }) => item) } : {}),
    }));

const [joes, rib, okafor, otherSam, dune, emma, babel, chicago] = Array.from({ length: 8 }, () => randomUUID()) as [string, string, string, string, string, string, string, string];
const butler = randomUUID();
const [face, photo, snapped, booking] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
const [dinner, coffee, secondCoffee, readDune] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
const [teapot, scarf, gifts] = [randomUUID(), randomUUID(), randomUUID()];
const picture = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8, 0xff, 0xd9]);
const book = (id: string, name: string, more: Record<string, unknown> = {}): NewThing => ({ id, kind: "work", name, data: { medium: "book", ...more } });

let here: TestContext;
let there: TestContext;
let me: Person;
let other: Person;
let noteId = "";
let packing = "";
let text = "";
let favorites = "";
let toRead = "";
/** Which of two books was better, as answered: the better one first. */
let answer: string[] = [];

beforeAll(async () => {
  [here, there] = await Promise.all([createTestContext(), createTestContext()]);
  [me, other] = await Promise.all([person(here, "me@example.com"), person(here, "other@example.com")]);

  // A quick note with a photo, and a recording that never arrived.
  const [client, shot, voice] = [randomUUID(), randomUUID(), randomUUID()];
  const { note } = await me.send<NoteUploadResult>("PUT", `/api/notes/${client}`, {
    capturedAt: "2026-12-20T19:04:11.000-06:00",
    timezone: "America/Chicago",
    text: "Short rib at Joe's",
    location: { lat: 41.88, lng: -87.63, accuracyM: 12 },
    attachments: [
      { clientId: shot, kind: "photo", mimeType: "image/jpeg", byteSize: picture.length, sha256: createHash("sha256").update(picture).digest("hex") },
      { clientId: voice, kind: "audio", mimeType: "audio/mp4", byteSize: 4000, durationMs: 9000 },
    ],
  });
  noteId = note.id;
  await me.send("PUT", `/api/media/${shot}`, picture);
  // It was found in Immich as well.
  await here.db.update(media).set({ immichAssetId: snapped, takenAt: new Date("2026-12-20T18:55:00.000Z"), lat: 41.88, lng: -87.63 }).where(eq(media.clientId, shot));
  await me.send("PUT", `/api/notes/${randomUUID()}`, { capturedAt: "2026-12-21T08:00:00.000-06:00", timezone: "America/Chicago", text: "Someone told me to read Babel" });

  await me.entry(
    {
      date: "2026-12-20",
      title: "Dinner at Joe's",
      body: "Loud, but “worth it”.\nWe stayed until ten.",
      tags: ["birthday", "Family"],
      newThings: [
        { id: joes, kind: "place", name: "Joe's", data: { category: "restaurant", city: "Chicago" } },
        { id: rib, kind: "dish", name: "Short rib", data: {}, placeId: joes },
        { id: okafor, kind: "person", name: "Sam Okafor", data: {} },
      ],
      links: [
        { thingId: joes, role: "at" },
        { thingId: rib, role: "ate", detail: { reaction: "loved" } },
        { thingId: okafor, role: "with", detail: { medium: "in_person" } },
      ],
      noteIds: [note.id],
      photos: [
        { id: photo, kind: "photo", takenAt: "2026-12-20T19:10:00.000Z", latitude: 41.88, longitude: -87.63 },
        { id: booking, kind: "screenshot", takenAt: "2026-12-20T17:05:00.000Z", latitude: null, longitude: null },
      ],
      events: [{ id: "a".repeat(32), title: "Dinner with Sam", startsAt: "2026-12-21T01:00:00.000Z" }],
      photoPeople: [{ immichId: face, personId: okafor }],
    },
    dinner,
  );
  // Two of a name, two coffees on one day, and a book read twice, nobody knows when.
  await me.entry({ date: "2026-12-19", title: "Coffee", newThings: [{ id: otherSam, kind: "person", name: "Sam Okafor", data: { relationship: "neighbor" }, allowSameName: true } as NewThing], links: [{ thingId: otherSam, role: "with", detail: { medium: "in_person" } }] }, coffee);
  // The second one the assistant put together: he was in a photo, and the place was in the calendar.
  await me.entry({ date: "2026-12-19", title: "Coffee", links: [{ thingId: otherSam, role: "with", detail: { medium: "in_person", from: "photos" } }, { thingId: joes, role: "at", detail: { from: "calendar" } }] }, secondCoffee);
  await me.entry({ date: "unknown", title: "Read Dune", newThings: [book(dune, "Dune", { creators: ["Frank Herbert"] })], links: [{ thingId: dune, role: "read", detail: { progress: "finished", reaction: "loved" } }] }, readDune);
  await me.entry({ date: "unknown", title: "Read Dune", links: [{ thingId: dune, role: "read", detail: { progress: "finished", reaction: "loved" } }] });
  await me.entry({ date: "2014", title: "Read Emma", newThings: [book(emma, "Emma")], links: [{ thingId: emma, role: "read", detail: { progress: "finished" } }] });
  await me.entry({ date: "2019-05", body: "Two weeks in Chicago", newThings: [{ id: chicago, kind: "place", name: "Chicago", data: { category: "city" } }], links: [{ thingId: chicago, role: "at" }] });
  await here.db.insert(thingIds).values([
    { thingId: dune, source: "isbn13", externalId: "9780441013593" },
    { thingId: dune, source: "isbn13", externalId: "9780340960196" },
    { thingId: dune, source: "goodreads", externalId: "44767458" },
  ]);
  await me.send("PUT", `/api/things/${okafor}`, { name: "Sam Okafor", aliases: ["Sam", "Sammy"], data: { birthday: "05-12" }, tags: ["friend"] });

  // A suggestion you never accepted is not something you said.
  await here.db.insert(entries).values({ ownerId: me.id, day: "2026-12-18", title: "Perhaps a walk", status: "proposed" });

  // A ranked list with a settled order, a guess, an answer about two, and something that does not belong.
  let page = await me.list({ name: "Favorite books", description: "Read more than once", ranked: true, suggests: { kind: "work", medium: "book" } });
  favorites = page.id;
  page = await me.put(page, { thingId: dune, found: { reaction: "loved" } });
  page = await me.put(page, { thingId: emma, found: { reaction: "loved" } });
  const lear = randomUUID();
  page = await me.put(page, { thingId: lear, newThings: [book(lear, "King Lear")], found: { reaction: "loved" } });
  const [first, , last] = page.items;
  answer = [first?.thing.id ?? "", last?.thing.id ?? ""];
  page = await me.change(page, last?.id ?? "", { compared: { with: first?.id ?? "", was: "worse" } });
  expect(page.items.some(({ against }) => against.length > 0)).toBe(true);

  // Things to do: one that an entry did, one that an entry did not, one by a friend out of a quick note.
  page = await me.list({ name: "To read", ticksOff: true, suggests: { kind: "work", medium: "book" } });
  toRead = page.id;
  const emmaAgain = await me.entry({ date: "2026-12-18", title: "Read Emma again", links: [{ thingId: emma, role: "read", detail: { progress: "started" } }] });
  page = await me.put(page, { thingId: emma, note: "For the club", suggestedBy: okafor });
  page = await me.change(page, page.items[0]?.id ?? "", { notBy: emmaAgain.id });
  page = await me.put(page, { thingId: babel, newThings: [book(babel, "Babel")], noteId: note.id });
  page = await me.put(page, { thingId: dune, done: { date: "2026-12-10" } });
  // Somebody everyone has heard of came up in that one.
  const finished = await me.entry({
    date: "2026-12-12",
    title: "Finished King Lear",
    newThings: [{ id: butler, kind: "person", name: "Octavia Butler", data: { public: true, relationship: "writer" } }],
    links: [{ thingId: lear, role: "read", detail: { progress: "finished" } }, { thingId: butler, role: "mentioned" }],
  });
  await me.put(page, { thingId: lear, done: { entryId: finished.id, date: "2026-12-12" } });
  await me.send("POST", `/api/lists/${favorites}/leave-out`, { thingId: babel });
  await me.list({ name: "Empty on purpose" });
  // Plain words, one of them done.
  page = await me.list({ name: "Packing", ticksOff: true });
  await me.put(page, { line: "Passport", note: "In the blue folder" });
  await me.put(page, { line: "Phone charger", suggestedBy: okafor, done: { date: "2026-12-21" } });
  await here.db.update(lists).set({ noteId: note.id, updatedAt: sql`${lists.updatedAt}` }).where(eq(lists.id, page.id));
  packing = page.id;

  // What a tag is for, who puts it on, and details of your own. One that is on nothing is still one of your tags.
  await me.tag("Trail", { about: "Hikes, and where they start", byHand: true, details: [{ id: randomUUID(), name: "Starts at", kind: "place" }, { id: randomUUID(), name: "Miles", kind: "words" }] });
  await me.tag("car", {});
  // Two gifts of one day, one with nothing to say but what it says for its tag, and a list that fills itself with them.
  await me.entry(
    {
      date: "2025-12-25",
      tags: ["gift"],
      tagValues: [
        { tag: "gift", detail: "What it is", words: "teapot" },
        { tag: "gift", detail: "From", words: "me" },
        { tag: "gift", detail: "To", thingId: okafor },
        { tag: "gift", detail: "To", thingId: otherSam },
        // And what came back, so that this entry tells of two.
        { tag: "gift", detail: "What it is", words: "tea", set: 1 },
        { tag: "gift", detail: "From", thingId: otherSam, set: 1 },
        { tag: "gift", detail: "To", words: "me", set: 1 },
      ],
    },
    teapot,
  );
  await me.entry({ date: "2025-12-25", title: "A scarf from Sam", tags: ["gift", "Trail"], tagValues: [{ tag: "Trail", detail: "Miles", words: "4" }, { tag: "gift", detail: "From", thingId: okafor }, { tag: "Trail", detail: "Starts at", thingId: chicago }] }, scarf);
  await me.send("PUT", `/api/lists/${gifts}`, { name: "Gifts", description: "Given and got", tag: "gift" });

  // Days: one told about and done with, one skipped, one only told about, one opened again.
  const say = (date: string, journal: string) => me.send("PUT", `/api/days/${date}/journal`, { text: journal });
  const mark = async (date: string, status: string) => me.send("PUT", `/api/days/${date}`, { status, asOf: (await me.get<DayDTO>(`/api/days/${date}`)).asOf });
  await say("2026-12-20", "  Dinner at Joe's with Sam.\n\nThe short rib!  ");
  await mark("2026-12-20", "reviewed");
  await mark("2026-12-17", "skipped");
  await say("2026-12-19", "Two coffees");
  await mark("2026-12-16", "reviewed");
  await mark("2026-12-16", "open");
  // And two that were no trip.
  await me.send("POST", "/api/trips", { answers: [{ from: "2026-12-18", to: "2026-12-19", on: true }] });

  // Somebody else on the same server.
  const somebody = randomUUID();
  await other.entry({ date: "2026-12-20", title: "Not yours", newThings: [{ id: somebody, kind: "person", name: "Somebody Else", data: {} }], links: [{ thingId: somebody, role: "mentioned" }] });
  text = await me.exported();
});
afterAll(() => Promise.all([here.cleanup(), there.cleanup()]));

describe("an export", () => {
  it("has everything you recorded, in the format an import reads", () => {
    const parsed = parseImportText(text);
    expect(parsed.errors).toEqual([]);
    expect(parsed.header).toMatchObject({ source: "clio" });
    const all = records(text);
    const one = (id: string) => all.find((record) => record.id === id);

    expect(one(okafor)).toEqual({ type: "thing", id: okafor, kind: "person", name: "Sam Okafor", aliases: ["Sam", "Sammy"], data: { birthday: "05-12" }, ids: { immich_person: face }, tags: ["friend"] });
    expect(one(butler)).toEqual({ type: "thing", id: butler, kind: "person", name: "Octavia Butler", data: { public: true, relationship: "writer" } });
    expect(all.find(({ title }) => title === "Finished King Lear")?.links).toContainEqual({ thing: butler, role: "mentioned" });
    expect(one(rib)).toEqual({ type: "thing", id: rib, kind: "dish", name: "Short rib", data: { place: joes } });
    expect(one(dune)).toMatchObject({ ids: { goodreads: "44767458", isbn13: ["9780340960196", "9780441013593"] } });
    expect(one(dinner)).toEqual({
      type: "entry",
      id: dinner,
      date: "2026-12-20",
      title: "Dinner at Joe's",
      body: "Loud, but “worth it”.\nWe stayed until ten.",
      links: [
        { thing: joes, role: "at" },
        { thing: rib, role: "ate", detail: { reaction: "loved" } },
        { thing: okafor, role: "with", detail: { medium: "in_person" } },
      ],
      tags: ["Family", "birthday"],
      written: expect.any(String),
      // One that is only on its note comes along with the note, and that is not brought in anywhere.
      photos: [
        { id: booking, kind: "screenshot", takenAt: "2026-12-20T17:05:00.000Z", latitude: null, longitude: null },
        { id: snapped, kind: "photo", takenAt: "2026-12-20T18:55:00.000Z", latitude: 41.88, longitude: -87.63 },
        { id: photo, kind: "photo", takenAt: "2026-12-20T19:10:00.000Z", latitude: 41.88, longitude: -87.63 },
      ],
      events: [{ id: "a".repeat(32), title: "Dinner with Sam", startsAt: "2026-12-21T01:00:00.000Z" }],
      fromNotes: [noteId],
    });
    expect(all.filter(({ type }) => type === "entry").map(({ date }) => date)).toEqual(["2014", "2019-05", "2025-12-25", "2025-12-25", "2026-12-12", "2026-12-18", "2026-12-19", "2026-12-19", "2026-12-20", "2026-12-21", "unknown", "unknown"]);
    // Where it comes from who was there and where.
    expect(one(secondCoffee)?.links).toEqual([{ thing: otherSam, role: "with", detail: { medium: "in_person", from: "photos" } }, { thing: joes, role: "at", detail: { from: "calendar" } }]);
    // The other note is an entry in its own words.
    expect(all.find(({ date }) => date === "2026-12-21")).toMatchObject({ title: "Someone told me to read Babel", fromNotes: [expect.any(String)] });
    // Tags with what they are for and what they say more about, and what entries say there.
    const detail = (name: string, kind = "words") => ({ id: expect.any(String), name, kind });
    expect(all.filter(({ type }) => type === "tag").map(({ type: _type, id: _id, ...tag }) => tag)).toEqual([
      { name: "birthday" },
      { name: "car", details: [detail("What was done"), detail("Cost")] },
      { name: "Family" },
      { name: "friend" },
      { name: "gift", details: [detail("What it is"), detail("From", "person"), detail("To", "person"), detail("Occasion")] },
      { name: "Trail", about: "Hikes, and where they start", byHand: true, details: [detail("Starts at", "place"), detail("Miles")] },
    ]);
    expect(one(teapot)).toEqual({
      type: "entry",
      id: teapot,
      date: "2025-12-25",
      tags: ["gift"],
      tagDetails: [
        { tag: "gift", detail: "What it is", words: "teapot" },
        { tag: "gift", detail: "From", words: "me" },
        { tag: "gift", detail: "To", thing: okafor },
        { tag: "gift", detail: "To", thing: otherSam },
        { tag: "gift", detail: "What it is", words: "tea", set: 1 },
        { tag: "gift", detail: "From", thing: otherSam, set: 1 },
        { tag: "gift", detail: "To", words: "me", set: 1 },
      ],
      written: expect.any(String),
    });
    // In the order of the tags and of their details, however they were saved.
    expect(one(scarf)).toMatchObject({ tags: ["Trail", "gift"], tagDetails: [{ detail: "Starts at", thing: chicago }, { detail: "Miles", words: "4" }, { detail: "From", thing: okafor }] });
    expect(one(gifts)).toEqual({ type: "list", id: gifts, name: "Gifts", description: "Given and got", tag: "gift" });
    expect(all.filter(({ type }) => type === "day")).toEqual([
      { type: "day", id: "2026-12-17", status: "skipped" },
      { type: "day", id: "2026-12-18", status: "open", tripSettled: true },
      { type: "day", id: "2026-12-19", status: "open", told: "Two coffees", tripSettled: true },
      { type: "day", id: "2026-12-20", status: "reviewed", told: "  Dinner at Joe's with Sam.\n\nThe short rib!  " },
    ]);
    expect(one(noteId)).toMatchObject({
      type: "note",
      captured: "2026-12-21T01:04:11.000Z",
      timezone: "America/Chicago",
      day: "2026-12-20",
      status: "used",
      text: "Short rib at Joe's",
      location: { lat: 41.88, lng: -87.63, accuracyM: 12 },
      files: [{ kind: "photo", file: "files/2026-12-20 19.04.11.jpg" }, { kind: "audio", durationMs: 9000 }],
    });
    const list = one(toRead) as unknown as { items: Record<string, unknown>[] };
    expect(list.items).toMatchObject([
      { done: "2026-12-12", doneBy: expect.any(String) },
      { thing: dune, done: "2026-12-10" },
      { thing: babel, fromNote: noteId },
      { thing: emma, note: "For the club", suggestedBy: okafor, notBy: [expect.any(String)] },
    ]);
    expect(one(packing)).toMatchObject({
      name: "Packing",
      fromNote: noteId,
      items: [
        { line: "Phone charger", suggestedBy: okafor, done: "2026-12-21" },
        { line: "Passport", note: "In the blue folder" },
      ],
    });
    expect(one(favorites)).toMatchObject({ ranked: true, description: "Read more than once", leaveOut: [babel], better: [answer] });
  });

  it("has nothing of anyone else, no suggestions and no keys", () => {
    expect(text).not.toContain("Not yours");
    expect(text).not.toContain("Somebody Else");
    expect(text).not.toContain("Perhaps a walk");
    expect(text).not.toContain("@example.com");
  });

  it("is the same each time", async () => {
    expect(await me.exported()).toBe(text);
  });

  it("comes as one zip file whose size is known", async () => {
    const res = await here.get(`/api/export?today=${TODAY}`, { cookie: me.cookie });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toBe(`attachment; filename="forget-me-not-${TODAY}.zip"`);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const zip = new Blob([await res.arrayBuffer()]);
    expect(Number(res.headers.get("content-length"))).toBe(zip.size);
    expect(await textInZip(zip, "log.jsonl")).toBe(text);
    expect(await textInZip(zip, "2026-12-20 19.04.11.jpg")).toBe(new TextDecoder().decode(picture));
    const about = (await textInZip(zip, "READ ME.txt")) ?? "";
    for (const line of ["  12 entries", "  10 people, places, dishes and titles", "  6 tags", "  5 lists", "  4 days you told something about", "  2 quick notes", "  1 photo or recording from your quick notes", "1 file is not in here"]) expect(about).toContain(line);
  });

  it("needs a login", async () => {
    expect((await here.get("/api/export")).status).toBe(401);
  });

  it("does not look complete when a file could not be read, and stops when nobody wants it any more", async () => {
    const log = await collectLog(here.db, me.id, here.env.UPLOADS_DIR);
    const lost = { ...log, files: log.files.map((file) => ({ ...file, path: join(here.env.UPLOADS_DIR, "gone.jpg") })) };
    const { stream } = await zipOf(lost, TODAY);
    await expect(stream.toArray()).rejects.toThrow("ENOENT");

    const { stream: unwanted } = await zipOf(log, TODAY);
    unwanted.destroy();
    await new Promise((closed) => unwanted.once("close", closed));
  });
});

describe("an export that is imported", () => {
  it("adds nothing to the log it is from", async () => {
    const report = await me.look(text);
    expect(report).toMatchObject({ ok: true, errors: [], candidates: [], conflicts: [], notes: 0, inserted: { things: 0, entries: 0, lists: 0, items: 0, days: 0, tags: 0 }, skipped: { things: 10, entries: 12, lists: 5, items: 9, days: 4, tags: 6 } });
    const batch = randomUUID();
    await me.bring(text, batch);
    expect(await me.exported()).toBe(text);
    await me.undo(batch);
    expect(await me.exported()).toBe(text);
  });

  it("makes the same log on another server, and leaves nothing when it is undone", async () => {
    const again = await person(there, "me@example.com");
    const empty = await again.exported();
    const look = await again.look(text);
    expect(look).toMatchObject({ ok: true, candidates: [], conflicts: [], notes: 2, inserted: { things: 10, entries: 12, lists: 5, items: 9, days: 4, tags: 6 } });
    const batch = randomUUID();
    const report = await again.bring(text, batch);
    expect(report).toMatchObject({ ok: true, inserted: look.inserted });
    // The answer got lost, and it is sent once more.
    expect(await again.bring(text, batch)).toMatchObject({ ok: true, inserted: look.inserted, batchId: batch });
    const copy = await again.exported();
    expect(withoutNotes(copy)).toEqual(withoutNotes(text));
    expect(parseImportText(copy).errors).toEqual([]);

    // The pages say the same as well: a place that is still a guess, and what is asked about it.
    const page = (list: string, whose: Person) => whose.get<ListPageDTO>(`/api/lists/${list}`);
    const names = ({ items }: ListPageDTO) => items.map(({ thing, against, done, note }) => [thing.name, against.length, done?.date, done?.entryId, note]);
    for (const list of [favorites, toRead]) expect(names(await page(list, again))).toEqual(names(await page(list, me)));
    expect(await again.get<TagPageDTO>("/api/tags/trail")).toEqual(await me.get<TagPageDTO>("/api/tags/trail"));
    const { tagged } = await page(gifts, again);
    expect(tagged?.items).toHaveLength(2);
    expect(tagged).toEqual((await page(gifts, me)).tagged);
    const { times, last } = await again.get<ThingPageDTO>(`/api/things/${dune}`);
    expect({ times, last }).toEqual((({ times, last }) => ({ times, last }))(await me.get<ThingPageDTO>(`/api/things/${dune}`)));
    expect((await again.get<DayDTO>("/api/days/2026-12-20")).status).toBe("reviewed");
    // Nothing on the day asks about what was settled long ago.
    expect((await again.get<DayDTO>("/api/days/2026-12-20")).ranks).toEqual([]);

    expect(await again.look(copy)).toMatchObject({ conflicts: [], inserted: { things: 0, entries: 0, lists: 0, items: 0, days: 0, tags: 0 } });
    const undone = await again.undo(batch);
    expect(undone).toMatchObject({ removed: look.inserted, kept: [], imports: [] });
    expect(await again.exported()).toBe(empty);
  });

  it("keeps what you did with it since when it is undone", async () => {
    const again = await person(there, "careful@example.com");
    const batch = randomUUID();
    await again.bring(text, batch);
    await again.send("PUT", "/api/days/2026-12-19/journal", { text: "Two coffees, and cake" });
    await again.entry({ date: "2026-12-22", title: "Lunch at Joe's", links: [{ thingId: joes, role: "at" }] });
    const { removed, kept } = await again.undo(batch);
    expect(removed).toMatchObject({ entries: 12, days: 3, things: 9, tags: 6 });
    expect(kept).toEqual([
      { type: "day", id: expect.any(String), name: "2026-12-19" },
      { type: "thing", id: joes, name: "Joe's" },
    ]);
    expect(records(await again.exported()).map(({ type }) => type)).toEqual(["header", "thing", "day", "entry"]);
  });

  it("brings back what was deleted, and leaves alone what was changed", async () => {
    const mine = await person(there, "back@example.com");
    // The ids are free here: the ones before took theirs along when they were undone, except for Joe's.
    await mine.bring(text);
    const whole = await mine.exported();
    const duneHere = records(whole).find(({ name }) => name === "Dune")?.id ?? "";
    expect(duneHere).toBe(dune);

    await mine.send("DELETE", `/api/entries/${coffee}`);
    await mine.send("DELETE", `/api/entries/${readDune}`);
    const list = await mine.get<ListPageDTO>(`/api/lists/${toRead}`);
    const babelItem = list.items.find(({ thing }) => thing.name === "Babel");
    await mine.send("DELETE", `/api/lists/${toRead}/items/${babelItem?.id}`);
    await mine.send("DELETE", `/api/lists/${favorites}`);
    const { entry } = { entry: await mine.get<EntryDTO>(`/api/entries/${dinner}`) };
    await mine.entry({ date: entry.date, title: "Dinner at Joe's, again", body: entry.body, tags: entry.tags, links: entry.links.map(({ thing, role, detail }) => ({ thingId: thing.id, role, detail })) }, dinner);
    await mine.send("PUT", "/api/days/2026-12-20/journal", { text: "Something else" });

    const look = await mine.look(whole);
    expect(look.inserted).toEqual({ things: 0, entries: 2, lists: 1, items: 4, days: 0, tags: 0 });
    expect(look.candidates).toEqual([]);
    expect(look.conflicts.map(({ type, name, changes }) => ({ type, name, changes }))).toEqual([
      { type: "entry", name: "Dinner at Joe's", changes: [{ what: "Title", was: "Dinner at Joe's, again", is: "Dinner at Joe's" }] },
      { type: "day", name: "2026-12-20", changes: [{ what: "What you told", was: "Something else", is: "  Dinner at Joe's with Sam.\n\nThe short rib!  " }] },
    ]);
    const batch = randomUUID();
    await mine.bring(whole, batch);
    const since = records(await mine.exported());
    const was = records(whole);
    for (const id of [coffee, readDune, favorites]) expect(since.find((one) => one.id === id)).toEqual(was.find((one) => one.id === id));
    expect(since.find(({ id }) => id === dinner)).toMatchObject({ title: "Dinner at Joe's, again" });
    // Back on its list, at the end.
    expect((since.find(({ id }) => id === toRead)?.items as { thing: string }[]).at(-1)?.thing).toBe(babel);

    await mine.undo(batch);
    expect(records(await mine.exported()).filter(({ id }) => [coffee, readDune, favorites].includes(id))).toEqual([]);
    expect(records(await mine.exported()).filter(({ type }) => type === "thing")).toEqual(was.filter(({ type }) => type === "thing"));
  });

  it("gets ids of its own where someone else has them, and is known again by the file's", async () => {
    const before = await me.exported();
    const batch = randomUUID();
    const report = await other.bring(text, batch);
    expect(report).toMatchObject({ ok: true, notes: 2, inserted: { things: 10, entries: 12, lists: 5, items: 9, days: 4, tags: 6 } });
    expect(await me.exported()).toBe(before);
    const its = await other.exported();
    expect(its).not.toContain(dune);
    expect(parseImportText(its).errors).toEqual([]);
    const shape = (all: ReturnType<typeof records>) => all.map(({ type, name, title, date, told }) => [type, name, title, date, told].join("|")).sort();
    expect(shape(records(its)).filter((line) => !/Not yours|Somebody/.test(line))).toEqual(shape(withoutNotes(text) as ReturnType<typeof records>));

    expect((await other.look(text)).inserted).toEqual({ things: 0, entries: 0, lists: 0, items: 0, days: 0, tags: 0 });
    const coffees = records(its).filter(({ title }) => title === "Coffee");
    await other.send("DELETE", `/api/entries/${coffees[0]?.id}`);
    expect((await other.look(text)).inserted).toMatchObject({ things: 0, entries: 1 });
    await other.bring(text);
    expect(records(await other.exported()).filter(({ title }) => title === "Coffee")).toHaveLength(2);
  });

  it("uses quick notes again that are still there", async () => {
    const whole = await me.exported();
    const list = await me.get<ListPageDTO>(`/api/lists/${toRead}`);
    await me.send("DELETE", `/api/lists/${toRead}/items/${list.items.find(({ thing }) => thing.name === "Babel")?.id}`);
    await me.send("DELETE", `/api/entries/${dinner}`);
    await me.send("DELETE", `/api/lists/${packing}`);
    const statusOf = async () => (await here.db.select({ status: notes.status }).from(notes).where(eq(notes.id, noteId)))[0]?.status;
    expect(await statusOf()).toBe("dismissed");
    const batch = randomUUID();
    expect(await me.bring(whole, batch)).toMatchObject({ inserted: { things: 0, entries: 1, lists: 1, items: 3 } });
    expect(await statusOf()).toBe("used");
    const back = records(await me.exported());
    expect(back.find(({ id }) => id === dinner)).toMatchObject({ fromNotes: [noteId] });
    expect(back.find(({ id }) => id === packing)).toMatchObject({ fromNote: noteId });
    await me.undo(batch);
    expect(await statusOf()).toBe("dismissed");
  });

  it("leaves out the entry of a note that is only a photo, since photos are not brought in", async () => {
    const mine = await person(there, "photo@example.com");
    const shot = randomUUID();
    await mine.send("PUT", `/api/notes/${randomUUID()}`, { capturedAt: "2026-12-20T19:04:11.000-06:00", timezone: "America/Chicago", attachments: [{ clientId: shot, kind: "photo", mimeType: "image/jpeg", byteSize: picture.length }] });
    const its = await mine.exported();
    expect(records(its).filter(({ type }) => type === "entry")).toHaveLength(1);
    // It is known again where it is from, and says nothing anywhere else.
    expect(await mine.look(its)).toMatchObject({ ok: true, inserted: { entries: 0 }, skipped: { entries: 1 } });
    expect(await other.look(its)).toMatchObject({ ok: true, notes: 1, inserted: { entries: 0 }, skipped: { entries: 0 } });
  });

  it("puts a day where one was that says nothing", async () => {
    const mine = await person(there, "days@example.com");
    await mine.send("PUT", "/api/days/2026-12-20/journal", { text: "Something" });
    await mine.send("PUT", "/api/days/2026-12-20/journal", { text: "" });
    expect(await there.db.select({ day: days.day }).from(days).where(eq(days.ownerId, mine.id))).toHaveLength(1);
    const batch = randomUUID();
    expect((await mine.bring(text, batch)).inserted.days).toBe(4);
    expect((await mine.get<DayDTO>("/api/days/2026-12-20")).journal).toContain("The short rib!");
    expect((await mine.undo(batch)).removed.days).toBe(4);
  });
});

describe("what an export says, from another source", () => {
  it("is taken as far as it fits", async () => {
    const mine = await person(there, "elsewhere@example.com");
    const file = (list: string) =>
      [
        { type: "header", format: 1, source: "my-notes" },
        { type: "thing", id: "b", kind: "work", name: "Persuasion", data: { medium: "book" }, ids: { isbn13: ["9780141439686", "9780199535552"] } },
        { type: "entry", id: "e", date: "2020-02-01", title: "Read Persuasion", written: "2020-02-02T08:00:00Z", fromNotes: ["n"], links: [{ thing: "b", role: "read" }] },
        { type: "list", id: list, name: `Done ${list}`, ticksOff: true, items: [{ thing: "b", done: "2020-02-01", doneBy: "e", notBy: ["x"], fromNote: "n" }] },
        { type: "day", id: "2020-02-01", status: "reviewed", told: "Read all day" },
        { type: "note", id: "n", captured: "2020-02-01T08:00:00Z", timezone: "Europe/Berlin", day: "2020-02-01", status: "inbox", text: "Persuasion" },
      ]
        .map((record) => JSON.stringify(record))
        .join("\n");
    expect(await mine.bring(file("one"))).toMatchObject({ ok: true, notes: 1, inserted: { things: 1, entries: 1, lists: 1, items: 1, days: 1 } });
    const all = records(await mine.exported());
    const entry = all.find(({ type }) => type === "entry");
    expect(entry).toMatchObject({ written: "2020-02-02T08:00:00.000Z" });
    expect(entry).not.toHaveProperty("fromNotes");
    expect(all.find(({ type }) => type === "list")).toMatchObject({ items: [{ done: "2020-02-01", doneBy: entry?.id }] });
    expect(all.find(({ type }) => type === "thing")).toMatchObject({ ids: { isbn13: ["9780141439686", "9780199535552"] } });

    // Its entry was deleted since, and does not come back. A new list still says when it was done.
    await mine.send("DELETE", `/api/entries/${entry?.id}`);
    expect(await mine.bring(file("two"))).toMatchObject({ ok: true, inserted: { things: 0, entries: 0, lists: 1, items: 1, days: 0 } });
    const second = records(await mine.exported()).find(({ name }) => name === "Done two");
    expect(second).toMatchObject({ items: [{ done: "2020-02-01" }] });
    expect((second?.items as object[])[0]).not.toHaveProperty("doneBy");
  });
});

describe("a zip file", () => {
  const zipped = async (fill: (zip: ZipFile) => void, end: { comment?: string; forceZip64Format?: boolean } = {}) => {
    const zip = new ZipFile();
    fill(zip);
    zip.end({ comment: "", forceZip64Format: false, ...end });
    return new Blob(await (zip.outputStream as unknown as AsyncIterable<Buffer> & { toArray(): Promise<Buffer<ArrayBuffer>[]> }).toArray());
  };
  const words = "Grüße aus Chicago\n".repeat(200);

  it("is read whether or not it was packed again", async () => {
    expect(await textInZip(await zipped((zip) => zip.addBuffer(Buffer.from(words), "log.jsonl", { compress: false })), "log.jsonl")).toBe(words);
    const again = await zipped((zip) => {
      zip.addEmptyDirectory("clio-2026-12-22");
      zip.addBuffer(Buffer.from("x"), "clio-2026-12-22/other-log.jsonl");
      zip.addBuffer(Buffer.from(words), "clio-2026-12-22/log.jsonl", { compress: true });
    }, { comment: "Packed by hand" });
    expect(again.size).toBeLessThan(words.length);
    expect(await textInZip(again, "log.jsonl")).toBe(words);
  });

  it("can be a very large one", async () => {
    const large = await zipped((zip) => {
      zip.addBuffer(Buffer.from("before"), "READ ME.txt", { forceZip64Format: true });
      zip.addBuffer(Buffer.from(words), "log.jsonl", { forceZip64Format: true });
    }, { forceZip64Format: true });
    expect(await textInZip(large, "log.jsonl")).toBe(words);
  });

  it("gives every file that is wanted, each whole", async () => {
    const months = ["2018_MAY", "2018_JUNE", "2019_MAY"];
    const zip = await zipped((zip) => {
      for (const [at, name] of months.entries()) {
        zip.addBuffer(Buffer.from(`${name} ${words}`), `Takeout/${name}.json`, { compress: at !== 1 });
        zip.addBuffer(Buffer.from("x"), `Takeout/${name}.txt`);
      }
    });
    expect(await textsInZip(zip, (path) => path.endsWith(".json"))).toEqual(months.map((name) => `${name} ${words}`));
    expect(await textsInZip(zip, () => false)).toEqual([]);
    expect(await textsInZip(new Blob([words]), () => true)).toEqual([]);
  });

  it("is nothing without the file, or when it is no zip file", async () => {
    expect(await textInZip(await zipped((zip) => zip.addBuffer(Buffer.from(words), "photo.jpg")), "log.jsonl")).toBeNull();
    expect(await textInZip(new Blob([words]), "log.jsonl")).toBeNull();
    expect(await textInZip(new Blob([]), "log.jsonl")).toBeNull();
  });
});
