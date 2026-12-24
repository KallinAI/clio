import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  addDays,
  type EntryDTO,
  type EntrySave,
  firstChoices,
  type LoosePhoto,
  type MorePhotosDTO,
  namesOn,
  type NoteDTO,
  type NoteUploadResult,
  type ShareChoices,
  type ShareDTO,
  type ShareLookDTO,
  type ShareOf,
  type SharePageDTO,
  type ShareSave,
  type SharesDTO,
  versionOf,
} from "@forget-me-not/schema";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { lookAround } from "../src/assist/around.ts";
import { whereOf } from "../src/share/entries.ts";
import { rowsOf } from "../src/share/page.ts";
import { createShares } from "../src/share/shares.ts";
import { type FakePhoto, startFakeImmich } from "./fake-immich.ts";
import { createTestContext, type TestContext } from "./helpers.ts";
import { type Person, person } from "./person.ts";

/** Pages for people without a login: what is on them, and that they are gone for good once they are taken down. */

const immich = await startFakeImmich();
let ctx: TestContext;
let me: Person;
let other: Person;

const [dana, omar, cabin, grill, home] = [randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID()];
const lake = immich.add("2018-11-03T18:00:00", { spot: [46.7867, -92.1005] });
const clip = immich.add("2018-11-03T18:05:00", { type: "VIDEO" });
const gone = immich.add("2018-11-05T12:00:00");
/** What was on the phone that morning, hours before they left. */
const chat = immich.add("2018-11-03T09:00:00", { name: "Screenshot_20181103_090000_Messages.jpg", camera: null });
let snapshot: string;
let drive: EntryDTO;
let fry: EntryDTO;

/** A phone's own photo, with everything in it that phones write there. */
async function fromPhone(): Promise<Buffer> {
  const picture = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: "#336699" } })
    .withExif({ IFD0: { Make: "Google", Model: "Pixel 9", Software: "Secret phone" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "46/1 47/1 1212/100", GPSLongitudeRef: "W", GPSLongitude: "92/1 6/1 180/100" } })
    .withMetadata({ orientation: 6 })
    .withXmp('<x:xmpmeta xmlns:x="adobe:ns:meta/"><note>secret place</note></x:xmpmeta>')
    .jpeg()
    .toBuffer();
  // The clip some phones hide behind a photo.
  return Buffer.concat([picture, Buffer.from("ftypmp42 secret clip")]);
}

beforeAll(async () => {
  ctx = await createTestContext({ IMMICH_URL: immich.url, SHARE_URL: "https://share.log.test" });
  me = await person(ctx, "me@example.test");
  other = await person(ctx, "other@example.test");
  await me.send("PUT", "/api/connections/immich", { key: "stand-in-key" });

  // Said by phone on the evening of the first day, with a photo.
  const noteId = randomUUID();
  const photo = randomUUID();
  const bytes = await fromPhone();
  const { note } = await me.send<NoteUploadResult>("PUT", `/api/notes/${noteId}`, {
    capturedAt: "2018-11-03T20:00:00.000-06:00",
    timezone: "America/Chicago",
    text: "Campfire. Omar burned the marshmallows again",
    attachments: [{ clientId: photo, kind: "photo", mimeType: "image/jpeg", byteSize: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") }],
  });
  await me.send("PUT", `/api/media/${photo}`, bytes);
  snapshot = note.media[0]?.id ?? "";

  const save = (its: Partial<EntrySave>): EntrySave => ({ date: "2018-11-03", title: null, body: null, newThings: [], links: [], tags: ["lake trip"], noteIds: [], mediaIds: [], ...its }) as EntrySave;
  fry = await me.entry(
    save({
      date: "2018-11-05",
      title: "Fish fry",
      body: "Best walleye <b>ever</b>.\nDana & I split it",
      newThings: [{ id: grill, kind: "place", name: "Lakeside Grill", data: { category: "restaurant", city: "Duluth" } }],
      links: [{ thingId: grill, role: "at" }],
      photos: [{ id: gone.id, kind: "photo", takenAt: "2018-11-05T18:00:00.000Z", latitude: null, longitude: null }],
    }),
  );
  drive = await me.entry(
    save({
      title: "Drove up with Dana",
      newThings: [
        { id: dana, kind: "person", name: "Dana Lee", data: {} },
        { id: omar, kind: "person", name: "Omar", data: {} },
        { id: cabin, kind: "place", name: "Dana's cabin", data: { city: "Duluth" } },
      ],
      links: [
        { thingId: cabin, role: "at" },
        { thingId: dana, role: "with", detail: { medium: "in_person" } },
        { thingId: omar, role: "with", detail: { medium: "call" } },
      ],
      photos: [
        { id: lake.id, kind: "photo", takenAt: "2018-11-04T00:00:00.000Z", latitude: 46.7867, longitude: -92.1005 },
        { id: clip.id, kind: "video", takenAt: "2018-11-04T00:05:00.000Z", latitude: null, longitude: null },
        { id: chat.id, kind: "screenshot", takenAt: "2018-11-03T15:00:00.000Z", latitude: null, longitude: null },
      ],
    }),
  );
  const { entries } = await me.get<{ entries: EntryDTO[] }>("/api/days/2018-11-03");
  const campfire = entries.find(({ sources }) => sources.notes.some(({ id }) => id === note.id));
  await me.entry(save({ title: "Campfire. Omar burned the marshmallows again", noteIds: [note.id] }), campfire?.id);
  await me.entry(save({ date: "2018-11-09", title: "Laundry", tags: [], newThings: [{ id: home, kind: "place", name: "Home", data: { category: "home", routine: true, city: "Austin" } }], links: [{ thingId: home, role: "at" }] }));
  await other.entry(save({ title: "Somebody else at a lake" }));
});
afterAll(async () => {
  await ctx.cleanup();
  await immich.close();
});
beforeEach(() => {
  immich.state.down = false;
});

const TRIP: ShareOf = { tag: "Lake Trip" };
const look = (of: ShareOf = TRIP, who = me) => who.send<ShareLookDTO>("POST", "/api/shares/look", of);
const list = async (who = me) => (await who.get<SharesDTO>("/api/shares")).shares;
const pages = () => join(ctx.env.SHARES_DIR, "pages");
const up = async () => (existsSync(pages()) ? (await readdir(pages())).sort() : []);
const tokenOf = ({ url }: ShareDTO) => /^https:\/\/share\.log\.test\/([a-z2-9]{26})\/$/.exec(url ?? "")?.[1] ?? "";
const file = (share: ShareDTO, name: string) => readFile(join(pages(), tokenOf(share), name));
const page = async (share: ShareDTO) => (await file(share, "index.html")).toString("utf8");
/** Only what somebody reads there. */
const words = (html: string) => html.slice(html.indexOf("<main>"), html.indexOf("</main>")).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

/** What the app sends when you share: what you chose, and which page that was on the screen. */
const asSeen = (of: ShareOf, choices: ShareChoices, its: ShareLookDTO): ShareSave => ({ of, choices, seen: versionOf(choices, its) });

async function publish(change: Partial<ShareChoices> = {}, { id = randomUUID(), of = TRIP }: { id?: string; of?: ShareOf } = {}): Promise<ShareDTO> {
  const its = await look(of);
  await me.send<ShareDTO>("PUT", `/api/shares/${id}`, asSeen(of, { ...firstChoices(its), ...change }, its));
  await ctx.shares.idle();
  const share = (await list()).find((one) => one.id === id);
  if (!share) throw new Error("it is not in the list");
  return share;
}

describe("what there is to put on a page", () => {
  it("is everything with the tag, the first day first, with photos but without clips", async () => {
    const found = await look();
    expect(found.title).toBe("Lake trip");
    expect(found.more).toBe(false);
    expect(found.entries.map(({ date, title, where, whereUnnamed, who, photos }) => ({ date, title, where, whereUnnamed, who, photos }))).toEqual([
      { date: "2018-11-03", title: "Drove up with Dana", where: "Dana's cabin, Duluth", whereUnnamed: "Duluth", who: ["Dana Lee"], photos: [{ id: lake.id, from: "immich" }] },
      { date: "2018-11-03", title: "Campfire. Omar burned the marshmallows again", where: null, whereUnnamed: null, who: [], photos: [{ id: snapshot, from: "note" }] },
      { date: "2018-11-05", title: "Fish fry", where: "Lakeside Grill, Duluth", whereUnnamed: "Lakeside Grill, Duluth", who: [], photos: [{ id: gone.id, from: "immich" }] },
    ]);
    expect(found.names).toEqual(["Dana", "Dana Lee", "Omar"]);
  });

  it("is never a screenshot, not even when it is asked for", async () => {
    // The entry has it, and nothing about it is offered: neither the picture nor when it was taken.
    expect((await me.get<{ entries: EntryDTO[] }>("/api/days/2018-11-03")).entries.find(({ id }) => id === drive.id)?.sources.photos.map(({ id }) => id)).toEqual([chat.id, lake.id, clip.id]);
    const its = await look();
    expect(JSON.stringify(its)).not.toMatch(new RegExp(`${chat.id}|2018-11-03T15`));
    const { entries } = firstChoices(its);
    const share = await publish({ entries: entries.map((entry) => (entry.id === drive.id ? { ...entry, photos: [chat.id, lake.id] } : entry)) });
    expect(share).toMatchObject({ entries: 3, photos: 3, leftOut: 0, problem: null });
    expect((await readdir(join(pages(), tokenOf(share)))).filter((name) => /^\d+\.jpg$/.test(name))).toHaveLength(3);
    expect(immich.seen.some(({ path }) => path.includes(chat.id))).toBe(false);
  });

  it("is never one on a note either, whether the phone said so or Immich, nor is it from when that was", async () => {
    const bytes = await sharp({ create: { width: 540, height: 1200, channels: 3, background: "#884422" } }).jpeg().toBuffer();
    const write = async (date: string, time: string, text: string, files: { screenshot?: boolean }[]) => {
      const attachments = files.map((file) => ({ clientId: randomUUID(), kind: "photo", mimeType: "image/jpeg", byteSize: bytes.length, ...file }));
      const { note } = await me.send<NoteUploadResult>("PUT", `/api/notes/${randomUUID()}`, { capturedAt: `${date}T${time}:00.000-05:00`, timezone: "America/Chicago", text, attachments });
      for (const { clientId } of attachments) await me.send("PUT", `/api/media/${clientId}`, bytes);
      return note;
    };
    await write("2017-08-05", "09:30", "Pancakes", []);
    const { media } = await write("2017-08-05", "21:00", "Flew the kite until dark", [{ screenshot: true }, {}]);
    const titles = async () => (await look({ from: "2017-08-05", to: "2017-08-05" })).entries.map(({ title, at, photos }) => [title, at, photos.map(({ id }) => id)]);
    expect(await titles()).toEqual([["Pancakes", "2017-08-05T14:30:00.000Z", []], ["Flew the kite until dark", "2017-08-06T02:00:00.000Z", [media[1]?.id]]]);

    // The other one is a chat from that morning too, as Immich knows.
    immich.add("2017-08-05T07:10:00", { name: "Screenshot_20170805_071000_Messages.jpg", camera: null, offset: -5, size: bytes.length, text: ["Theo", "The kite is ready"] });
    await lookAround(ctx.db, ctx.connect, me.id, "2017-08-05");
    expect(await titles()).toEqual([["Pancakes", "2017-08-05T14:30:00.000Z", []], ["Flew the kite until dark", "2017-08-06T02:00:00.000Z", []]]);
  });

  it("can be some days, or entries you picked", async () => {
    const days = await look({ from: "2018-11-05", to: "2018-11-09" });
    expect([days.title, days.entries.map(({ title }) => title)]).toEqual(["November 5 to 9, 2018", ["Fish fry", "Laundry"]]);
    // Being at home is nobody's business.
    expect(days.entries[1]?.where).toBeNull();
    const picked = await look({ entries: [fry.id, drive.id, randomUUID()] });
    expect([picked.title, picked.entries.map(({ title }) => title)]).toEqual(["November 3 to 5, 2018", ["Drove up with Dana", "Fish fry"]]);
  });

  it("of a whole month has what is known only by its month too", async () => {
    const at = { body: null, newThings: [], links: [], tags: [], noteIds: [], mediaIds: [] };
    for (const [date, title] of [["2016-02", "Learned to skate"], ["2016-02-20", "Fell through the ice"], ["2016", "Moved twice"]] as const) await me.entry({ ...at, date, title });
    const titles = async (from: string, to: string) => (await look({ from, to })).entries.map(({ title }) => title);
    expect(await titles("2016-02-01", "2016-02-29")).toEqual(["Learned to skate", "Fell through the ice"]);
    // It may have been on the one day that is missing here.
    expect(await titles("2016-02-01", "2016-02-28")).toEqual(["Fell through the ice"]);
    expect((await look({ from: "2016-01-01", to: "2016-12-31" })).title).toBe("2016");
    expect(await titles("2016-01-01", "2016-12-31")).toContain("Moved twice");
  });

  it("says when each was as far as anything tells, to put other photos between them", async () => {
    // Its first photo, the note from that evening, and nothing for one that was written by hand.
    expect((await look()).entries.map(({ at }) => at)).toEqual(["2018-11-04T00:00:00.000Z", "2018-11-04T02:00:00.000Z", "2018-11-05T18:00:00.000Z"]);
    expect((await look({ from: "2018-11-09", to: "2018-11-09" })).entries.map(({ at }) => at)).toEqual([null]);
    // It was written two days later, which says nothing about when that day.
    await me.send("PUT", `/api/notes/${randomUUID()}`, { capturedAt: "2017-06-05T09:00:00.000-05:00", timezone: "America/Chicago", text: "Swam across the bay", day: "2017-06-03" });
    // It was past midnight in London by then.
    await me.send("PUT", `/api/notes/${randomUUID()}`, { capturedAt: "2017-06-04T23:30:00.000-05:00", timezone: "America/Chicago", text: "Saw a heron" });
    const days = (await look({ from: "2017-06-03", to: "2017-06-04" })).entries;
    expect(days.map(({ date, at }) => [date, at])).toEqual([["2017-06-03", null], ["2017-06-04", "2017-06-05T04:30:00.000Z"]]);
    // Said at noon what the evening was going to be.
    const { note } = await me.send<NoteUploadResult>("PUT", `/api/notes/${randomUUID()}`, { capturedAt: "2017-06-10T12:00:00.000-05:00", timezone: "America/Chicago", text: "Boat tonight" });
    const [said] = (await look({ from: "2017-06-10", to: "2017-06-10" })).entries;
    const boat = { date: "2017-06-10", title: "Boat tonight", body: null, newThings: [], links: [], tags: [], noteIds: [note.id], mediaIds: [] };
    await me.entry({ ...boat, photos: [{ id: randomUUID(), kind: "photo", takenAt: "2017-06-11T01:00:00.000Z", latitude: null, longitude: null }] }, said?.id);
    expect((await look({ from: "2017-06-10", to: "2017-06-10" })).entries.map(({ at }) => at)).toEqual(["2017-06-11T01:00:00.000Z"]);
  });

  it("leaves out a suggestion from before, and a photo that has not arrived", async () => {
    const at = { body: null, newThings: [], links: [], tags: [], noteIds: [], mediaIds: [], date: "2017-07-07" };
    const kept = await me.entry({ ...at, title: "Swam" });
    const suggested = await me.entry({ ...at, title: "Maybe swam" });
    await ctx.pool.query("update entries set status = 'proposed' where id = $1", [suggested.id]);
    const { note } = await me.send<NoteUploadResult>("PUT", `/api/notes/${randomUUID()}`, {
      capturedAt: "2017-07-07T20:00:00.000-05:00",
      timezone: "America/Chicago",
      text: "Swam",
      attachments: [{ clientId: randomUUID(), kind: "photo", mimeType: "image/jpeg", byteSize: 400 }],
    });
    await me.entry({ ...at, title: "Swam", noteIds: [note.id] }, kept.id);
    const its = (await look({ from: "2017-07-07", to: "2017-07-07" })).entries;
    expect(its.map(({ title }) => title)).not.toContain("Maybe swam");
    expect(its.flatMap(({ photos }) => photos)).toEqual([]);
  });

  it("is only ever yours", async () => {
    expect((await look(TRIP, other)).entries.map(({ title }) => title)).toEqual(["Somebody else at a lake"]);
    expect((await look({ entries: [fry.id] }, other)).entries).toEqual([]);
    expect((await look({ tag: "nothing has this" })).entries).toEqual([]);
  });

  it("says where without saying whose place it is", () => {
    const at = (name: string, data: object = {}) => ({ name, data });
    const said = (...places: { name: string; data: object }[]) => [true, false].map((named) => whereOf(places, ["Dana", "Joe"], named));
    expect(said(at("Joe's Diner", { category: "restaurant", city: "Springfield" }))).toEqual(["Joe's Diner, Springfield", "Joe's Diner, Springfield"]);
    expect(said(at("Dana's cabin", { city: "Duluth" }))).toEqual(["Dana's cabin, Duluth", "Duluth"]);
    expect(said(at("Mom's house", { category: "home", city: "Naperville" }))).toEqual(["Mom's house, Naperville", "Naperville"]);
    expect(said(at("Dana's cabin"))).toEqual(["Dana's cabin", null]);
    expect(said(at("Home", { category: "home", routine: true, city: "Austin" }))).toEqual([null, null]);
    expect(said(at("Palmer House"), at("Chicago", { category: "city" }))).toEqual(["Palmer House, Chicago", "Palmer House, Chicago"]);
    expect(said(at("Hotel Duluth", { city: "Duluth" }))).toEqual(["Hotel Duluth", "Hotel Duluth"]);
    expect(said()).toEqual([null, null]);
  });
});

describe("a page", () => {
  it("has dates, towns and photos, and nothing you did not say goes on it", async () => {
    const share = await publish();
    expect(share).toMatchObject({ title: "Lake trip", of: TRIP, making: null, problem: null, ended: null, endsAt: null, entries: 3, photos: 3, leftOut: 0 });
    const html = await page(share);
    expect(words(html)).toBe("Lake trip November 3 to 5, 2018 Saturday, November 3 Duluth Monday, November 5 Lakeside Grill, Duluth");
    // Nobody is named anywhere in the file, and nothing you wrote is in it.
    expect(html).not.toMatch(/Dana|Omar|cabin|Campfire|marshmallow|walleye|Fish fry|example\.test/);
    expect(html).not.toMatch(/<script|javascript:|https?:\/\/(?!share\.log\.test\/)/);
    expect((await readdir(join(pages(), tokenOf(share)))).sort()).toEqual(["1-large.jpg", "1.jpg", "2-large.jpg", "2.jpg", "3-large.jpg", "3.jpg", "index.html"]);
  });

  it("has photos that say nothing but what is to be seen", async () => {
    const share = await publish();
    for (const name of ["2.jpg", "2-large.jpg"]) {
      const bytes = await file(share, name);
      const { format, width, height, exif, xmp, iptc, icc, orientation } = await sharp(bytes).metadata();
      // The phone was held upright, so the picture is higher than it is wide.
      expect([format, width, height]).toEqual(name === "2.jpg" ? ["jpeg", 933, 1400] : ["jpeg", 1365, 2048]);
      expect([exif, xmp, iptc, icc, orientation]).toEqual([undefined, undefined, undefined, undefined, undefined]);
      expect(bytes.toString("latin1")).not.toMatch(/secret|Pixel|Google|Exif|GPS/i);
    }
  });

  it("has your words and names once you put them there, and no more than text", async () => {
    const { entries } = firstChoices(await look());
    const share = await publish({
      title: "Lake <i>trip</i>",
      intro: "Five days & \"no\" phones",
      who: true,
      entries: entries.map((choice, at) => (at === 2 ? { ...choice, text: "Best walleye <b>ever</b>.\nDana & I split it<script>alert(1)</script>" } : choice)),
    });
    const html = await page(share);
    expect(words(html)).toBe(
      "Lake &lt;i&gt;trip&lt;/i&gt; November 3 to 5, 2018 Five days &amp; &quot;no&quot; phones Saturday, November 3 Dana&#39;s cabin, Duluth · With Dana Lee Monday, November 5 Lakeside Grill, Duluth Best walleye &lt;b&gt;ever&lt;/b&gt;. Dana &amp; I split it&lt;script&gt;alert(1)&lt;/script&gt;",
    );
    expect(html).not.toMatch(/<script|<b>|<i>/);
  });

  it("does not say in a link what is behind it, unless you want that", async () => {
    const quiet = await page(await publish());
    expect(quiet).toContain("<title>Something was shared with you</title>");
    expect(quiet.slice(0, quiet.indexOf("<style>"))).not.toMatch(/Lake|2018|og:image|og:description/);
    const told = await publish({ inLink: true });
    const head = (await page(told)).split("<style>")[0];
    expect(head).toContain("<title>Lake trip</title>");
    expect(head).toContain('<meta property="og:title" content="Lake trip">');
    expect(head).toContain('<meta property="og:description" content="November 3 to 5, 2018">');
    expect(head).toContain(`<meta property="og:image" content="${told.url}link.jpg">`);
    expect(await sharp(await file(told, "link.jpg")).metadata()).toMatchObject({ format: "jpeg", width: 1200, height: 630 });
  });

  it("stays the way it is, whatever becomes of your log", async () => {
    const [first] = (await look({ from: "2018-11-09", to: "2018-11-09" })).entries;
    const save = { date: "2018-11-09", title: "Laundry", body: null, newThings: [], links: [{ thingId: grill, role: "at" }], tags: [], noteIds: [], mediaIds: [] };
    await me.entry(save as unknown as EntrySave, first?.id);
    const share = await publish({}, { of: { from: "2018-11-09", to: "2018-11-09" } });
    const before = await page(share);
    await me.entry({ ...save, links: [] } as unknown as EntrySave, first?.id);
    await ctx.shares.sweep();
    expect(await page(share)).toBe(before);
  });
});

describe("more photos of those days", () => {
  const more = (days: string[], who = me) => who.send<MorePhotosDTO>("POST", "/api/shares/photos", { days });
  const loose = ({ id, local, offset }: FakePhoto): LoosePhoto => ({ id, date: local.slice(0, 10), at: new Date(Date.parse(`${local}Z`) - offset * 3_600_000).toISOString() });
  let [pines, pier, stars]: FakePhoto[] = [];

  beforeAll(() => {
    // The day ends last on the other side of the earth.
    [pines, pier, stars] = [immich.add("2018-11-03T00:00:00", { offset: 14 }), immich.add("2018-11-04T09:30:00", { people: [{ id: randomUUID(), name: "Omar" }], town: ["Duluth", "Minnesota"] }), immich.add("2018-11-05T23:59:59", { offset: -12 })];
    immich.add("2018-11-02T23:59:00");
    immich.add("2018-11-06T00:01:00");
    immich.add("2018-11-04T10:00:00", { ownerId: randomUUID(), name: "a-partners.jpg" });
    immich.add("2018-11-04T10:01:00", { isTrashed: true });
    immich.add("2018-11-04T10:02:00", { visibility: "archive" });
    immich.add("2018-11-04T10:03:00", { visibility: "locked" });
    immich.add("2018-11-04T10:04:00", { name: "Screenshot_20181104.jpg" });
    immich.add("2018-11-04T10:05:00", { type: "VIDEO" });
  });

  it("are all you took then, whether an entry has them or not, by the date where that was", async () => {
    const before = immich.seen.length;
    expect(await more(["2018-11-05", "2018-11-03", "2018-11-04", "2018-11-04"])).toEqual({ state: "ready", problem: null, photos: [pines!, lake, pier!, gone, stars!].map(loose), onNotes: [] });
    // Days in a row are one question.
    expect(immich.seen.slice(before).map(({ path }) => path)).toEqual(["/api/search/metadata"]);
  });

  it("are found on many days apart from each other, and on days with a great many", async () => {
    const days = Array.from({ length: 11 }, (_, at) => addDays("2015-01-01", at * 3));
    const on = days.map((day) => immich.add(`${day}T12:00:00`));
    immich.add("2015-01-02T12:00:00");
    expect((await more(days)).photos).toEqual(on.map(loose));
    // These take many more questions, so they are the last to arrive.
    for (let i = 0; i < 4100; i++) immich.add(`${i % 2 ? "2014-05-06" : "2014-05-07"}T12:00:00`);
    const all = (await more([...days, "2014-05-06", "2014-05-07"])).photos;
    expect(all).toHaveLength(4111);
    expect(all.slice(4100)).toEqual(on.map(loose));
  });

  it("are yours alone, and missed when Immich does not answer", async () => {
    expect(await more(["2018-11-04"], other)).toEqual({ state: "off", problem: null, photos: [], onNotes: [] });
    immich.state.down = true;
    expect(await more(["2018-11-04"])).toEqual({ state: "problem", problem: expect.stringMatching(/did not answer/), photos: [], onNotes: [] });
    immich.state.down = false;
    expect((await ctx.app.request("/api/shares/photos", { method: "POST", body: "{}" })).status).toBe(401);
  });

  it("are asked for by the day", async () => {
    for (const days of [[], ["2018-11"], ["yesterday"], Array.from({ length: 201 }, (_, at) => addDays("2018-01-01", at))]) await me.send("POST", "/api/shares/photos", { days }, 400);
  });

  it("go between the entries, where they were taken, and say nothing about it", async () => {
    const share = await publish({ loose: [stars!, pier!, pines!].map(loose) });
    expect(share).toMatchObject({ entries: 3, photos: 6, leftOut: 0, problem: null });
    const html = await page(share);
    expect(words(html)).toBe("Lake trip November 3 to 5, 2018 Saturday, November 3 Duluth Sunday, November 4 Monday, November 5 Lakeside Grill, Duluth");
    expect(html).not.toMatch(/Omar|Minnesota|09:30|T0|Z"/);
    // The stand-in draws each photo in one colour of its own.
    const colour = async (picture: Buffer) => (await sharp(picture).stats()).channels.map(({ mean }) => Math.round(mean));
    const drawn = async (name: string) => colour(await file(share, name));
    const taken = async ({ id }: FakePhoto) => colour(Buffer.from(await (await fetch(`${immich.url}/api/assets/${id}/thumbnail?size=preview`, { headers: { "x-api-key": "stand-in-key" } })).arrayBuffer()));
    const isNear = (one: number[], two: number[]) => one.every((value, at) => Math.abs(value - (two[at] ?? 999)) <= 4);
    for (const [name, photo] of [["1.jpg", pines!], ["2.jpg", lake], ["4.jpg", pier!], ["5.jpg", gone], ["6.jpg", stars!]] as const) expect(isNear(await drawn(name), await taken(photo)), name).toBe(true);
    const opened = await me.get<SharePageDTO>(`/api/shares/${share.id}`);
    expect(opened.choices.loose).toEqual([stars!, pier!, pines!].map(loose));
  });

  it("can be all there is on a page", async () => {
    const share = await publish({ entries: [], loose: [loose(pier!)] });
    expect(share).toMatchObject({ entries: 0, photos: 1, problem: null });
    expect(words(await page(share))).toBe("Lake trip Sunday, November 4, 2018");
  });

  it("are left out when they are gone, with the day that has nothing else", async () => {
    const real = globalThis.fetch;
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => (String(input).includes(pier!.id) ? Promise.resolve(new Response("{}", { status: 400 })) : real(input, init)));
    const share = await publish({ loose: [loose(pier!), loose(stars!)] });
    spy.mockRestore();
    expect(share).toMatchObject({ entries: 3, photos: 4, leftOut: 1, problem: null });
    expect(words(await page(share))).not.toContain("November 4");
  });

  it("count towards what fits, and need not be there", async () => {
    const its = await look();
    const { loose: none, ...choices } = firstChoices(its);
    expect(none).toEqual([]);
    const many = Array.from({ length: 298 }, () => ({ ...loose(pier!), id: randomUUID() }));
    const { error } = await me.send<{ error: string }>("PUT", `/api/shares/${randomUUID()}`, { of: TRIP, choices: { ...choices, loose: many } }, 400);
    expect(error).toBe("That is too many photos for one page. 300 fit on it.");
    const id = randomUUID();
    await me.send("PUT", `/api/shares/${id}`, { of: TRIP, choices, seen: versionOf(firstChoices(its), its) });
    await ctx.shares.idle();
    expect((await list()).find((share) => share.id === id)).toMatchObject({ entries: 3, photos: 3, problem: null });
  });
});

describe("rows of photos", () => {
  const rows = (shapes: number[], best: number) => {
    const starts = rowsOf(shapes, best);
    return starts.map((from, at) => shapes.slice(from, starts[at + 1]));
  };
  const [upright, across, panorama] = [0.75, 1.5, 3];

  it("are about as high as each other, with everything in them once and in order", () => {
    expect(rows([across, across, across, across], 3.2)).toEqual([[across, across], [across, across]]);
    expect(rows([across, across], 1.5)).toEqual([[across], [across]]);
    expect(rows([upright, upright, upright, upright, across], 1.5)).toEqual([[upright, upright], [upright, upright], [across]]);
    expect(rows([upright, panorama, across, across], 3.2)).toEqual([[upright, panorama], [across, across]]);
    const many = Array.from({ length: 300 }, (_, at) => [upright, across, panorama, 1][(at * 7) % 4] ?? 1);
    for (const best of [1.5, 3.2]) {
      expect(rows(many, best).flat()).toEqual(many);
      expect(Math.max(...rows(many, best).map((row) => row.reduce((sum, shape) => sum + shape, 0)))).toBeLessThan(best * 2.6);
    }
  });

  it("do not leave one alone that would fill the whole screen", () => {
    expect(rows([across, upright], 1.5)).toEqual([[across, upright]]);
    expect(rows([upright], 1.5)).toEqual([[upright]]);
    expect(rowsOf([], 1.5)).toEqual([]);
  });
});

describe("sharing it", () => {
  it("again puts the new one in the place of the old one", async () => {
    const id = randomUUID();
    const first = await publish({}, { id });
    const { entries } = firstChoices(await look());
    const second = await publish({ title: "Only the lake", entries: [{ ...entries[0]!, text: "Look at that" }] }, { id });
    expect(second.url).toBe(first.url);
    expect(second).toMatchObject({ title: "Only the lake", entries: 1, photos: 1 });
    expect((await readdir(join(pages(), tokenOf(second)))).sort()).toEqual(["1-large.jpg", "1.jpg", "index.html"]);
    expect((await list()).filter((share) => share.id === id)).toHaveLength(1);
    const opened = await me.get<SharePageDTO>(`/api/shares/${id}`);
    expect(opened.share).toEqual(second);
    expect(opened.choices.entries).toEqual([{ id: drive.id, text: "Look at that", photos: [lake.id] }]);
    expect(opened.look.entries).toHaveLength(3);
  });

  it("finds its entries again when the tag gets another name, or when one of them loses it", async () => {
    const at = { date: "2019-02-02", body: null, newThings: [], links: [{ thingId: grill, role: "at" as const }], noteIds: [], mediaIds: [] };
    const saved = await me.entry({ ...at, title: "Ice fishing", tags: ["ice"] });
    await me.entry({ ...at, title: "More of it", tags: ["ice"], date: "2019-02-03" });
    const id = randomUUID();
    const before = await publish({}, { id, of: { tag: "Ice" } });
    await me.tag("ice", { name: "winter" });
    await me.entry({ ...at, title: "Ice fishing", tags: [] }, saved.id);
    const { share, look: its } = await me.get<SharePageDTO>(`/api/shares/${id}`);
    expect(share).toEqual({ ...before, of: { tag: "winter" } });
    expect([its.title, its.entries.map(({ title }) => title)]).toEqual(["Winter", ["Ice fishing", "More of it"]]);
    expect(await publish({ title: "Winter" }, { id, of: { tag: "winter" } })).toMatchObject({ problem: null, entries: 1 });
  });

  it("asks for something to put on it", async () => {
    const choices = firstChoices(await look());
    const refusal = async (change: Partial<ShareChoices>, of: ShareOf = TRIP) => (await me.send<{ error: string }>("PUT", `/api/shares/${randomUUID()}`, { of, choices: { ...choices, ...change } }, 400)).error;
    expect(await refusal({ title: " " })).toBe("Give the page a title.");
    expect(await refusal({ entries: [] })).toBe("Leave at least one entry in.");
    expect(await refusal({ entries: [{ id: randomUUID(), text: "", photos: [] }] })).toMatch(/^There is nothing on this page yet/);
    expect(await refusal({ where: false, entries: choices.entries.map(({ id }) => ({ id, text: "", photos: [] })) })).toMatch(/^There is nothing on this page yet/);
    // A photo that is not on that entry is nobody's to share.
    expect(await refusal({ where: false, entries: [{ id: drive.id, text: "", photos: [snapshot, clip.id] }] })).toMatch(/^There is nothing on this page yet/);
  });

  it("leaves out a photo that is not there any more, and says so", async () => {
    const real = globalThis.fetch;
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => (String(input).includes(gone.id) ? Promise.resolve(new Response("{}", { status: 400 })) : real(input, init)));
    const share = await publish();
    spy.mockRestore();
    expect(share).toMatchObject({ photos: 2, leftOut: 1, problem: null });
    expect(await page(share)).not.toContain("3.jpg");
  });

  it("does not go up without its photos, and leaves what was up before", async () => {
    const id = randomUUID();
    const first = await publish({}, { id });
    const before = await page(first);
    immich.state.down = true;
    const failed = await publish({ title: "Not this one" }, { id });
    expect(failed).toMatchObject({ url: first.url, making: null, problem: "Immich did not answer, so the photos could not be fetched. Try again in a moment." });
    expect(await page(first)).toBe(before);
    const never = await publish();
    expect(never).toMatchObject({ url: null, publishedAt: null, ended: null });
    immich.state.down = false;
    expect(await publish({ title: "Now it works" }, { id })).toMatchObject({ url: first.url, problem: null, title: "Now it works" });
    expect(await readdir(join(ctx.env.SHARES_DIR, "work"))).toEqual([]);
  });

  it("is not made at all when none of its photos can be read", async () => {
    const real = globalThis.fetch;
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => (String(input).includes("/assets/") ? Promise.resolve(new Response("{}", { status: 400 })) : real(input, init)));
    const share = await publish({}, { of: { entries: [fry.id] } });
    spy.mockRestore();
    expect(share).toMatchObject({ url: null, making: null, problem: "None of the photos could be read, so the page was not made." });
  });

  it("does it once when the same press arrives twice, and goes by the last one when they differ", async () => {
    const id = randomUUID();
    const its = await look();
    const press = (title: string) => me.send<ShareDTO>("PUT", `/api/shares/${id}`, asSeen(TRIP, { ...firstChoices(its), title }, its));
    const count = (await up()).length;
    const [one, two] = [await press("One"), await press("One")];
    expect(one.making).not.toBeNull();
    expect(two.id).toBe(one.id);
    await press("Two");
    await ctx.shares.idle();
    expect(await up()).toHaveLength(count + 1);
    const share = (await list()).find((it) => it.id === id);
    expect(share).toMatchObject({ title: "Two", making: null, problem: null });
    expect(words(await page(share!))).toMatch(/^Two /);
  });

  it("puts up only the page you saw, whatever changed in your log since", async () => {
    const [dock, quinn, june] = [randomUUID(), randomUUID(), randomUUID()];
    const of: ShareOf = { from: "2020-06-06", to: "2020-06-08" };
    const save = { date: "2020-06-06", body: null, newThings: [], tags: [], noteIds: [], mediaIds: [], links: [{ thingId: dock, role: "at" }, { thingId: quinn, role: "with", detail: { medium: "in_person" } }] };
    const newThings = [{ id: dock, kind: "place", name: "Pine Landing", data: { category: "park" } }, { id: quinn, kind: "person", name: "Quinn", data: {} }];
    const photos = [{ id: lake.id, kind: "photo", takenAt: "2020-06-06T18:00:00.000Z", latitude: null, longitude: null }];
    const entry = (its: object, id?: string) => me.entry({ ...save, title: "Canoe", photos, ...its } as unknown as EntrySave, id);
    const { id: canoe } = await entry({ newThings });
    const { id: swim } = await entry({ date: "2020-06-08", title: "Swim", photos: [] });

    const id = randomUUID();
    const choices = { ...firstChoices(await look(of)), who: true };
    const press = (its: ShareLookDTO, status = 200) => me.send<{ error: string }>("PUT", `/api/shares/${id}`, asSeen(of, choices, its), status);
    const thing = (its: object, name: string) => me.send("PUT", `/api/things/${its === newThings[0] ? dock : quinn}`, { name, aliases: [], data: {}, tags: [] });

    let seen = await look(of);
    // None of that is on it.
    await entry({ title: "Canoe, and more about it", body: "At length" }, canoe);
    await press(seen);
    await ctx.shares.idle();
    const [first] = (await list()).filter((share) => share.id === id);
    const before = await page(first!);
    expect(words(before)).toBe("June 6 to 8, 2020 June 6 to 8, 2020 Saturday, June 6 Pine Landing · With Quinn Monday, June 8 Pine Landing · With Quinn");

    const changes: [string, () => Promise<unknown>][] = [
      ["a place has another name", () => thing(newThings[0]!, "Quinn's dock")],
      ["and so has somebody", () => thing(newThings[1]!, "Quinn Ames")],
      ["it was on another day", () => entry({ date: "2020-06-07" }, canoe)],
      ["it has no photo", () => entry({ date: "2020-06-07", photos: [] }, canoe)],
      ["somebody else was there", () => entry({ date: "2020-06-07", photos: [], links: [{ thingId: dock, role: "at" }] }, canoe)],
      ["one is deleted", () => me.send("DELETE", `/api/entries/${swim}`)],
      ["there is somebody in the log who is named on it now", () => entry({ date: "2020-07-01", newThings: [{ id: june, kind: "person", name: "June", data: {} }], links: [{ thingId: june, role: "mentioned" }] })],
    ];
    for (const [what, change] of changes) {
      seen = await look(of);
      await change();
      expect((await press(seen, 409)).error, what).toMatch(/^Something in your log changed since you looked at this page/);
      await ctx.shares.idle();
      expect((await list()).find((share) => share.id === id), what).toEqual(first);
      expect(await page(first!), what).toBe(before);
    }
    // Looked at again, it goes up.
    await press(await look(of));
    await ctx.shares.idle();
    const after = (await list()).find((share) => share.id === id);
    expect(after).toMatchObject({ url: first?.url, problem: null });
    expect(words(await page(after!))).toBe("June 6 to 8, 2020 Sunday, June 7, 2020 Quinn&#39;s dock");
  });

  it("puts up what you saw, also when your log changes while it is still to be made", async () => {
    const landing = randomUUID();
    await me.entry({ date: "2020-08-01", title: "Ferry", body: null, newThings: [{ id: landing, kind: "place", name: "Old Landing", data: { category: "park" } }], links: [{ thingId: landing, role: "at" }], tags: ["ferry"], noteIds: [], mediaIds: [] } as unknown as EntrySave);
    // Pages are made one after the other, and the one before this one takes its time.
    let goOn: () => void = () => undefined;
    const held = new Promise<void>((done) => (goOn = done));
    const real = globalThis.fetch;
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      if (String(input).includes("/assets/")) await held;
      return real(input, init);
    });
    const id = randomUUID();
    const [trip, ferry] = [await look(), await look({ tag: "ferry" })];
    await me.send("PUT", `/api/shares/${randomUUID()}`, asSeen(TRIP, firstChoices(trip), trip));
    await me.send("PUT", `/api/shares/${id}`, asSeen({ tag: "ferry" }, firstChoices(ferry), ferry));
    await me.send("PUT", `/api/things/${landing}`, { name: "New Landing", aliases: [], data: { category: "park" }, tags: [] });
    goOn();
    await ctx.shares.idle();
    spy.mockRestore();
    const share = (await list()).find((one) => one.id === id);
    expect(words(await page(share!))).toBe("Ferry Saturday, August 1, 2020 Old Landing");
  });

  it("is refused to an app that does not say which page you saw", async () => {
    const count = (await up()).length;
    const { error } = await me.send<{ error: string }>("PUT", `/api/shares/${randomUUID()}`, { of: TRIP, choices: firstChoices(await look()) }, 409);
    expect(error).toMatch(/Update the app/);
    await ctx.shares.idle();
    expect(await up()).toHaveLength(count);
  });

  it("remembers which page you saw, to tell whether it still is that one when you try again", async () => {
    const id = randomUUID();
    immich.state.down = true;
    const failed = await publish({ title: "Not yet" }, { id });
    immich.state.down = false;
    expect(failed.problem).toMatch(/^Immich did not answer/);
    const { choices, look: its, seen } = await me.get<SharePageDTO>(`/api/shares/${id}`);
    expect(seen).toBe(versionOf(choices, its));
    await me.send("PUT", `/api/shares/${id}`, { of: its.of, choices, seen });
    await ctx.shares.idle();
    expect((await list()).find((share) => share.id === id)).toMatchObject({ title: "Not yet", problem: null, photos: 3 });
  });

  it("is not possible on a server without an address for it", async () => {
    const without = createShares({ db: ctx.db, connect: ctx.connect, env: { ...ctx.env, SHARE_URL: undefined } });
    expect((await without.list(me.id)).ready).toBe(false);
    await expect(without.share(me.id, randomUUID(), { of: TRIP, choices: firstChoices(await look()) })).rejects.toThrow("Sharing is not set up on this server.");
    expect((await me.get<SharesDTO>("/api/shares")).ready).toBe(true);
  });
});

describe("taking it down", () => {
  const isUp = async (share: ShareDTO) => (await up()).includes(tokenOf(share));

  it("deletes everything there was at its address, and the next one has another", async () => {
    const id = randomUUID();
    const share = await publish({}, { id });
    expect(await isUp(share)).toBe(true);
    const stopped = await me.send<ShareDTO>("POST", `/api/shares/${id}/stop`);
    expect(stopped).toMatchObject({ url: null, ended: "stopped" });
    expect(await isUp(share)).toBe(false);
    expect(await readdir(join(ctx.env.SHARES_DIR, "work"))).toEqual([]);
    const again = await publish({}, { id });
    expect(again).toMatchObject({ ended: null, problem: null });
    expect(tokenOf(again)).toHaveLength(26);
    expect(again.url).not.toBe(share.url);
    expect(await isUp(share)).toBe(false);
  });

  it("works while it is still being made", async () => {
    const id = randomUUID();
    const count = (await up()).length;
    const its = await look();
    await me.send("PUT", `/api/shares/${id}`, asSeen(TRIP, firstChoices(its), its));
    await me.send("POST", `/api/shares/${id}/stop`);
    await ctx.shares.idle();
    expect(await up()).toHaveLength(count);
    expect((await list()).find((share) => share.id === id)).toMatchObject({ url: null, making: null, ended: null });
  });

  it("happens by itself when its time is over", async () => {
    const [week, forGood] = [await publish({ days: 7 }), await publish()];
    const left = Date.parse(week.endsAt ?? "") - Date.parse(week.publishedAt ?? "");
    expect(left).toBe(7 * 86_400_000);
    await ctx.shares.sweep();
    expect(await isUp(week)).toBe(true);
    await ctx.pool.query("update shares set ends_at = now() - interval '1 second' where id = $1", [week.id]);
    await ctx.shares.sweep();
    expect([await isUp(week), await isUp(forGood)]).toEqual([false, true]);
    expect((await list()).find(({ id }) => id === week.id)).toMatchObject({ url: null, ended: "over" });
  });

  it("is for good: neither a restart nor a restored database brings it back", async () => {
    const [stopped, kept, wrong] = [await publish(), await publish(), await publish()];
    const { rows: before } = await ctx.pool.query("select * from shares where id = $1", [stopped.id]);
    await me.send("POST", `/api/shares/${stopped.id}/stop`);
    // A database from yesterday says that the first is up. And of the last it knows nothing yet.
    await ctx.pool.query("update shares set token = $2, ended = null where id = $1", [stopped.id, before[0].token]);
    await ctx.pool.query("delete from shares where id = $1", [wrong.id]);
    // What is no page is left alone.
    await mkdir(join(pages(), "lost+found"), { recursive: true });
    await writeFile(join(ctx.env.SHARES_DIR, "keep.txt"), "");

    const after = createShares({ db: ctx.db, connect: ctx.connect, env: ctx.env });
    await after.start();
    expect([await isUp(stopped), await isUp(kept), await isUp(wrong)]).toEqual([false, true, false]);
    expect((await up()).includes("lost+found")).toBe(true);
    expect(existsSync(join(ctx.env.SHARES_DIR, "keep.txt"))).toBe(true);
    expect((await list()).find(({ id }) => id === stopped.id)).toMatchObject({ url: null, ended: "gone" });
    await after.close();
  });

  it("does not go on by itself with one that was being made when the server stopped", async () => {
    const share = await publish();
    await ctx.pool.query("update shares set making_since = now() where id = $1", [share.id]);
    const after = createShares({ db: ctx.db, connect: ctx.connect, env: ctx.env });
    await after.start();
    expect((await list()).find(({ id }) => id === share.id)).toMatchObject({ url: share.url, making: null, problem: "The server was restarted while this page was being made. Share it again." });
    await after.close();
  });

  it("never deletes anything but a page, whatever the database says", async () => {
    const share = await publish();
    const beside = join(ctx.env.SHARES_DIR, "not a page");
    await mkdir(beside, { recursive: true });
    await writeFile(join(beside, "keep.txt"), "");
    await ctx.pool.query("update shares set token = '../not a page' where id = $1", [share.id]);
    await me.send("POST", `/api/shares/${share.id}/stop`);
    expect(existsSync(join(beside, "keep.txt"))).toBe(true);
  });

  it("forgets one altogether", async () => {
    const share = await publish();
    expect(await me.send("DELETE", `/api/shares/${share.id}`)).toEqual({ ok: true });
    expect(await isUp(share)).toBe(false);
    expect((await list()).some(({ id }) => id === share.id)).toBe(false);
    expect((await me.send<{ error: string }>("GET", `/api/shares/${share.id}`, undefined, 404)).error).toBe("There is no such page.");
  });

  it("takes the pages of an account along when that is deleted", async () => {
    const third = await person(ctx, "third@example.test");
    await third.entry({ date: "2020-02-02", title: "Mine", body: null, newThings: [], links: [], tags: ["x"], noteIds: [], mediaIds: [] } as unknown as EntrySave);
    const its = await look({ tag: "x" }, third);
    const id = randomUUID();
    await third.send("PUT", `/api/shares/${id}`, asSeen({ tag: "x" }, { ...firstChoices(its), entries: [{ id: its.entries[0]?.id ?? "", text: "Hello", photos: [] }] }, its));
    await ctx.shares.idle();
    const [share] = await list(third);
    expect(await isUp(share!)).toBe(true);
    await ctx.pool.query('delete from "user" where id = $1', [third.id]);
    await ctx.shares.sweep();
    expect(await isUp(share!)).toBe(false);
  });
});

it("leaves the pages of others alone", async () => {
  const share = await publish();
  await other.send("GET", `/api/shares/${share.id}`, undefined, 404);
  await other.send("POST", `/api/shares/${share.id}/stop`, undefined, 404);
  await other.send("DELETE", `/api/shares/${share.id}`);
  const its = await look(TRIP, other);
  const theirs = firstChoices(its);
  await other.send("PUT", `/api/shares/${share.id}`, asSeen(TRIP, { ...theirs, entries: [{ ...theirs.entries[0]!, text: "Mine now" }] }, its), 404);
  await ctx.shares.idle();
  expect(await list(other)).toEqual([]);
  expect((await list()).find(({ id }) => id === share.id)).toEqual(share);
  expect((await up()).includes(tokenOf(share))).toBe(true);
  // And of what is somebody else's nothing can be put on one of yours.
  const { error } = await me.send<{ error: string }>("PUT", `/api/shares/${randomUUID()}`, { of: { entries: [theirs.entries[0]?.id] }, choices: { ...theirs, entries: [{ ...theirs.entries[0], text: "Mine now" }] } }, 400);
  expect(error).toMatch(/^There is nothing on this page yet/);
  expect((await ctx.app.request("/api/shares")).status).toBe(401);
});

it("knows a photo on a note again among those of that day, and goes by when it was taken", async () => {
  const [note] = (await me.get<{ notes: NoteDTO[] }>("/api/days/2018-11-03")).notes;
  const before = await look();
  expect(before.entries.map(({ title, at }) => [title, at])).toEqual([
    ["Drove up with Dana", "2018-11-04T00:00:00.000Z"],
    ["Campfire. Omar burned the marshmallows again", "2018-11-04T02:00:00.000Z"],
    ["Fish fry", "2018-11-05T18:00:00.000Z"],
  ]);
  const byteSize = note?.media[0]?.byteSize ?? 0;
  const same = immich.add("2018-11-03T17:50:00", { size: byteSize });
  // Somebody else has one that is as long.
  const theirs = randomUUID();
  await other.send("PUT", `/api/notes/${randomUUID()}`, { capturedAt: "2018-11-03T20:00:00.000-06:00", timezone: "America/Chicago", text: "Theirs", attachments: [{ clientId: theirs, kind: "photo", mimeType: "image/jpeg", byteSize }] });
  await other.send("PUT", `/api/media/${theirs}`, Buffer.alloc(byteSize, 1));
  const found = await me.send<MorePhotosDTO>("POST", "/api/shares/photos", { days: ["2018-11-03"] });
  expect(found.photos.map(({ id }) => id)).toContain(same.id);
  expect(found.onNotes).toEqual([{ photo: same.id, file: snapshot }]);
  // It was taken before they drove up, whenever the note was written.
  expect((await look()).entries.map(({ title, at }) => [title, at])).toEqual([["Campfire. Omar burned the marshmallows again", "2018-11-03T23:50:00.000Z"], ...[0, 2].map((at) => [before.entries[at]?.title, before.entries[at]?.at])]);
});

it("names whoever everyone has heard of by the whole name, and hides no place because of them", async () => {
  const [butler, diner] = [randomUUID(), randomUUID()];
  await me.entry({
    date: "2015-05-05",
    title: "Read in the sun",
    body: "Octavia Butler all afternoon.",
    newThings: [
      { id: butler, kind: "person", name: "Octavia Butler", data: { public: true } },
      { id: diner, kind: "place", name: "Octavia's Diner", data: { category: "restaurant", city: "Duluth" } },
    ],
    links: [{ thingId: diner, role: "at" }, { thingId: butler, role: "mentioned" }],
    tags: [],
    noteIds: [],
    mediaIds: [],
  });
  const of = { from: "2015-05-05", to: "2015-05-05" };
  const found = await look(of);
  expect(found.entries).toMatchObject([{ where: "Octavia's Diner, Duluth", whereUnnamed: "Octavia's Diner, Duluth", who: [] }]);
  expect(found.names).toContain("Octavia Butler");
  expect(found.names).not.toContain("Octavia");
  // Before it is shared, the page says that it names them when your words do, and never that they were there.
  const choices = { ...firstChoices(found), who: true };
  expect(namesOn(choices, found)).toEqual([]);
  const written = { ...choices, entries: choices.entries.map((one) => ({ ...one, text: "Octavia Butler all afternoon." })) };
  expect(namesOn(written, found)).toEqual(["Octavia Butler"]);
});
