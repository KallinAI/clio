import { randomUUID } from "node:crypto";
import { MAX_NOTE_CHARS, MAX_NOTE_FILES, MAX_UPLOAD_BYTES, type NoteDTO } from "@forget-me-not/schema";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createUser, findUserByEmail } from "../src/users.ts";
import { BASE_URL, createTestContext, type TestContext } from "./helpers.ts";
import { aPhone, type Phone } from "./phone.ts";

/** The notes a phone keeps until they are sent, with this server at the other end. */

let ctx: TestContext;
let phone: Phone;
/** Two people, others in each test: one address gets only so many login codes. */
let [ANA, BEN] = ["", ""];
let count = 0;
/** Of each of them, a login that is not on the phone. */
const at = new Map<string, string>();

beforeAll(async () => {
  ctx = await createTestContext();
});
afterAll(() => ctx.cleanup());
beforeEach(async () => {
  count += 1;
  [ANA, BEN] = [`ana-${count}@example.test`, `ben-${count}@example.test`];
  for (const email of [ANA, BEN]) {
    await createUser(ctx.db, { email, name: "Someone" });
    at.set(email, await ctx.login(email));
  }
  phone = await aPhone(ctx);
});
afterEach(() => {
  phone.state.online = false;
});

/** What is in someone's log, in the order they wrote it. */
const logOf = async (email: string) => {
  const { rows } = await ctx.pool.query<{ client_id: string }>("select client_id from notes order by captured_at, created_at");
  const notes = (await (await ctx.get("/api/notes", { cookie: at.get(email) ?? "" })).json()) as NoteDTO[];
  return rows.flatMap(({ client_id }) => notes.find(({ clientId }) => clientId === client_id) ?? []);
};
const saidBy = async (email: string) => (await logOf(email)).map(({ text }) => text);
const onPhone = async () => (await phone.queue.list()).map(({ text, synced }) => [text, synced]);
const inDoubt = async () => (await phone.queue.unclaimed()).map(({ text }) => text);
/** Saves something and waits until the try to send it is over. */
const save = async (text: string, more: object = {}) => {
  const note = await phone.queue.save({ text, ...more });
  await phone.queue.sync();
  return note;
};

describe("a phone that more than one person uses", () => {
  it("sends each note to whoever wrote it, and to nobody else", async () => {
    await phone.logIn(ANA);
    phone.state.online = false;
    await save("Written by Ana on the train");
    expect(await phone.queue.sync()).toMatchObject({ sent: 0, waiting: 1 });
    await phone.logOut();

    phone.state.online = true;
    await phone.logIn(BEN);
    expect(await phone.queue.sync()).toEqual({ sent: 0, waiting: 0, stoppedBecause: null });
    await save("Written by Ben at home");
    expect(await saidBy(BEN)).toEqual(["Written by Ben at home"]);
    expect(await saidBy(ANA)).toEqual([]);
    // Nor does Ben see on the phone that there is one, or gets asked about it.
    expect(await onPhone()).toEqual([["Written by Ben at home", true]]);
    expect(await inDoubt()).toEqual([]);
    await phone.logOut();

    // Another login of Ana's, weeks later and after the app was closed.
    phone.restart();
    await phone.logIn(ANA);
    expect(await onPhone()).toEqual([["Written by Ana on the train", false]]);
    expect(await phone.queue.sync()).toEqual({ sent: 1, waiting: 0, stoppedBecause: null });
    expect(await saidBy(ANA)).toEqual(["Written by Ana on the train"]);
    expect(await saidBy(BEN)).toEqual(["Written by Ben at home"]);
  });

  it("does so when the login changes while notes are being sent", async () => {
    await phone.logIn(ANA);
    phone.state.online = false;
    for (const text of ["First of Ana's", "Second of Ana's"]) await save(text, { files: [{ uri: phone.file(`${text}.jpg`), kind: "photo", mimeType: "image/jpeg" }] });
    phone.state.online = true;
    // With the first note on its way, Ana logs out and Ben logs in and writes something.
    let isUnderWay = false;
    phone.state.before = async () => {
      if (isUnderWay) return;
      isUnderWay = true;
      await phone.logOut();
      await phone.logIn(BEN);
      await phone.queue.save({ text: "Written by Ben" });
    };
    await phone.queue.sync();
    expect(await saidBy(ANA)).toEqual([]);
    // Ben's goes out all the same, without anything else having to happen.
    expect(await saidBy(BEN)).toEqual(["Written by Ben"]);
    expect((await logOf(BEN)).flatMap(({ media }) => media)).toEqual([]);

    await phone.logIn(ANA);
    await phone.queue.sync();
    expect(await saidBy(ANA)).toEqual(["First of Ana's", "Second of Ana's"]);
    expect((await logOf(ANA)).flatMap(({ media }) => media.map(({ stored }) => stored))).toEqual([true, true]);
  });

  it("knows whose a login is before it could ask, once it hears", async () => {
    // The code was right, and the connection was gone right after.
    await phone.logIn(ANA, { isKnown: false });
    phone.state.online = false;
    await save("Saved in between");
    expect(await onPhone()).toEqual([["Saved in between", false]]);
    phone.state.online = true;
    await phone.logOut();
    // Nobody ever heard whose that was, so whoever comes next is asked, and has not got it meanwhile.
    await phone.logIn(BEN);
    await phone.queue.sync();
    expect(await saidBy(BEN)).toEqual([]);
    expect(await inDoubt()).toEqual(["Saved in between"]);
    await phone.logOut();

    await phone.logIn(ANA, { isKnown: false });
    const { cookie } = phone.state;
    phone.state.online = false;
    await save("Saved in between, again");
    phone.state.online = true;
    const { session } = (await (await ctx.get("/api/auth/get-session", { cookie: cookie ?? "" })).json()) as { session: { token: string; userId: string } };
    await phone.queue.loggedInAs(session.userId, session.token);
    await phone.logOut();
    await phone.logIn(ANA);
    await phone.queue.sync();
    expect(await saidBy(ANA)).toEqual(["Saved in between, again"]);
  });

  it("asks about what was saved while nobody was logged in", async () => {
    const [one, other, third] = [await save("On the bus"), await save("At the lake"), await save("In the queue")];
    expect(await phone.queue.sync()).toMatchObject({ sent: 0, waiting: 3, stoppedBecause: expect.stringContaining("logged out") });
    await expect(phone.queue.claim([one.clientId], true)).rejects.toThrow("logged out");

    await phone.logIn(BEN);
    await phone.queue.sync();
    expect(await saidBy(BEN)).toEqual([]);
    expect(await onPhone()).toEqual([]);
    expect((await inDoubt()).sort()).toEqual(["At the lake", "In the queue", "On the bus"]);
    await phone.queue.claim([one.clientId], true);
    await phone.queue.claim([other.clientId], false);
    await phone.queue.sync();
    expect(await saidBy(BEN)).toEqual(["On the bus"]);
    expect(await inDoubt()).toEqual(["In the queue"]);
    await phone.logOut();

    // What is not Ben's may be Ana's. What is Ben's by now cannot be.
    await phone.logIn(ANA);
    expect((await inDoubt()).sort()).toEqual(["At the lake", "In the queue"]);
    await phone.queue.claim([one.clientId, other.clientId, third.clientId], true);
    await phone.queue.sync();
    expect((await saidBy(ANA)).sort()).toEqual(["At the lake", "In the queue"]);
    expect(await saidBy(BEN)).toEqual(["On the bus"]);
    expect(await inDoubt()).toEqual([]);
  });

  it("asks about what an app from before kept, unless it was sent", async () => {
    phone.storage.exec(`
      create table notes (client_id text primary key, captured_at text not null, timezone text not null, lat real, lng real, accuracy_m real, text text, day text, photos text,
        created_ms integer not null, revision integer not null default 0, dirty integer not null default 1, synced_ms integer, last_error text);
      insert into notes (client_id, captured_at, timezone, text, created_ms, dirty, synced_ms) values
        ('${randomUUID()}', '2026-12-20T18:00:00.000Z', 'America/Chicago', 'Not sent yet', 1, 1, null),
        ('${randomUUID()}', '2026-12-20T19:00:00.000Z', 'America/Chicago', 'Sent long ago', 2, 0, ${Date.now()});`);
    await phone.logIn(ANA);
    await phone.queue.sync();
    expect(await saidBy(ANA)).toEqual([]);
    const [note, another] = await phone.queue.unclaimed();
    expect([note?.text, another]).toEqual(["Not sent yet", undefined]);
    await phone.queue.claim([note?.clientId ?? ""], true);
    await phone.queue.sync();
    expect(await saidBy(ANA)).toEqual(["Not sent yet"]);
  });

  it("says with each note and file whose it is, and the server holds it to that", async () => {
    await phone.logIn(ANA);
    const ana = (await findUserByEmail(ctx.db, ANA))?.id;
    await save("With a photo", { files: [{ uri: phone.file("lake.jpg"), kind: "photo", mimeType: "image/jpeg" }] });
    expect(phone.state.asked.map(({ path, account, status }) => [path.split("/")[2], account, status])).toEqual([["notes", ana, 201], ["media", ana, 200]]);

    const headers = { "content-type": "application/json", origin: BASE_URL, cookie: at.get(BEN) ?? "", "log-account": ana ?? "" };
    const note = await ctx.app.request(`/api/notes/${randomUUID()}`, { method: "PUT", headers, body: JSON.stringify({ capturedAt: "2026-12-20T18:00:00Z", timezone: "UTC", text: "Not Ben's" }) });
    expect([note.status, await note.json()]).toEqual([403, { error: expect.stringContaining("another account") }]);
    const [file] = (await logOf(ANA))[0]?.media ?? [];
    const upload = await ctx.app.request(`/api/media/${file?.clientId}`, { method: "PUT", headers, body: "lake.jpg" });
    expect(upload.status).toBe(403);
    expect(await saidBy(BEN)).toEqual([]);
  });
});

describe("a picture of a screen", () => {
  it("is sent as one, going by its name, which stays on the phone", async () => {
    await phone.logIn(ANA);
    const file = (name: string | null, kind: "photo" | "video" = "photo") => ({ uri: phone.file(`cache-${name}`), kind, mimeType: kind === "photo" ? "image/jpeg" : "video/mp4", name });
    await save("Look at this", { files: [file("Screenshot_20261221_180411_Maps.jpg"), file("PXL_20261221_1804.jpg"), file(null), file("Screenshot of my game.mp4", "video")] });
    const [note] = await logOf(ANA);
    expect(note?.media.map(({ kind, screenshot }) => [kind, screenshot])).toEqual([["photo", true], ["photo", undefined], ["photo", undefined], ["video", undefined]]);
    const { rows } = await ctx.pool.query<{ held: string }>("select it::text as held from media as it");
    expect(rows.filter(({ held }) => /maps|PXL/i.test(held))).toEqual([]);
  });

  it("can be kept by a phone that had the app before", async () => {
    phone.storage.exec(`
      create table attachments (client_id text primary key, note_client_id text not null, kind text not null, mime_type text not null, file_name text not null, source_uri text,
        byte_size integer not null default 0, sha256 text, duration_ms integer, position integer not null, state text not null);`);
    await phone.logIn(ANA);
    await save("The way there", { files: [{ uri: phone.file("map.jpg"), kind: "photo", mimeType: "image/jpeg", name: "Screenshot_20261221_180411_Maps.jpg" }] });
    expect((await logOf(ANA)).flatMap(({ media }) => media.map(({ stored, screenshot }) => [stored, screenshot]))).toEqual([[true, true]]);
  });
});

describe("more than one note can hold", () => {
  const words = (count: number) => Array.from({ length: count }, (_, at) => `word${at}${at % 90 === 89 ? ".\n\n" : ""}`).join(" ");
  const photos = (count: number) => Array.from({ length: count }, (_, at) => ({ uri: phone.file(`photo ${at}.jpg`), kind: "photo" as const, mimeType: "image/jpeg" }));
  const wordsIn = (texts: readonly (string | null)[]) => texts.flatMap((text) => text?.split(/\s+/) ?? []);

  it("is as much as the server takes", () => {
    expect(phone.limits).toEqual({ characters: MAX_NOTE_CHARS, files: MAX_NOTE_FILES, fileBytes: MAX_UPLOAD_BYTES });
  });

  it("is not reported as saved, unless it was said that it becomes several", async () => {
    await phone.logIn(ANA);
    for (const input of [{ text: "x".repeat(20_001) }, { files: photos(21) }]) await expect(phone.queue.save(input)).rejects.toThrow("more than one note can hold");
    await expect(phone.queue.save({ files: [{ uri: phone.file("wedding.mp4", Buffer.from("film"), 500 * 1024 * 1024 + 1), kind: "video", mimeType: "video/mp4" }] })).rejects.toThrow("This file is larger than 500 MB");
    await expect(phone.queue.save({ text: "Two films", files: [...photos(1), { uri: phone.file("speech.mp4", Buffer.from("film"), 700 * 1024 * 1024), kind: "video", mimeType: "video/mp4" }], mayBecomeSeveral: true })).rejects.toThrow("One of these files is larger");
    expect(await phone.queue.list()).toEqual([]);
    for (const input of [{ text: "x".repeat(20_000) }, { files: photos(20) }]) await phone.queue.save(input);
    await phone.queue.sync();
    expect((await logOf(ANA)).map(({ text, media }) => [text?.length ?? 0, media.length]).sort()).toEqual([[0, 20], [20_000, 0]]);
  });

  it("becomes several notes, with every word and every file on one of them", async () => {
    await phone.logIn(ANA);
    const text = words(6000);
    const { clientId } = await save(text, { files: photos(45), day: "2026-12-19", mayBecomeSeveral: true });
    const notes = await logOf(ANA);
    expect(notes.map(({ media }) => media.length)).toEqual([20, 20, 5]);
    expect(notes[0]?.clientId).toBe(clientId);
    expect(new Set(notes.map(({ day }) => day))).toEqual(new Set(["2026-12-19"]));
    expect(wordsIn(notes.map((note) => note.text))).toEqual(wordsIn([text]));
    expect(notes.flatMap(({ media }) => media.map(({ stored }) => stored))).toEqual(Array(45).fill(true));
    // Each photo once, and its copy on the phone is gone.
    const uploads = phone.state.asked.filter(({ path }) => path.startsWith("/api/media/")).map(({ path }) => path);
    expect([uploads.length, new Set(uploads).size]).toEqual([45, 45]);
    expect([...phone.files.keys()].filter((uri) => uri.startsWith("file:///documents/"))).toEqual([]);
    expect(await phone.queue.sync()).toEqual({ sent: 0, waiting: 0, stoppedBecause: null });
  });

  it("gets out when an app from before kept it as one", async () => {
    // Once with the tables of today, so that there is something to put it into.
    await phone.logIn(ANA);
    await phone.queue.list();
    const id = randomUUID();
    const text = words(4000);
    phone.storage.exec(`insert into notes (client_id, captured_at, timezone, text, created_ms, last_error) values ('${id}', '2026-12-20T18:00:00.000Z', 'America/Chicago', '${text}', 1, 'text: Too big')`);
    for (let position = 0; position < 21; position += 1) {
      const file = randomUUID();
      phone.files.set(`file:///documents/capture/${file}.jpg`, { bytes: Buffer.from(file), size: 36 });
      phone.storage.exec(`insert into attachments (client_id, note_client_id, kind, mime_type, file_name, byte_size, position, state) values ('${file}', '${id}', 'photo', 'image/*', '${file}.jpg', 36, ${position}, 'ready')`);
    }
    await phone.queue.claim([id], true);
    await phone.queue.sync();
    const notes = await logOf(ANA);
    expect(notes.map(({ media }) => media.length)).toEqual([20, 1]);
    expect(wordsIn(notes.map((note) => note.text))).toEqual(wordsIn([text]));
    // What that app took over as the kind of file is not turned down either.
    expect(new Set(notes.flatMap(({ media }) => media.map(({ mimeType }) => mimeType)))).toEqual(new Set(["image/jpeg"]));
    expect((await phone.queue.list()).map(({ synced, problem }) => [synced, problem])).toEqual([[true, null], [true, null]]);
  });

  it("can be what is said about a photo that is sent already, more than once", async () => {
    await phone.logIn(ANA);
    const { clientId } = await phone.queue.save({ files: photos(1) });
    await phone.queue.sync();
    const text = words(4000);
    await phone.queue.setText(clientId, text);
    await phone.queue.sync();
    expect(wordsIn(await saidBy(ANA))).toEqual(wordsIn([text]));
    expect((await logOf(ANA)).map(({ media }) => media.length)).toEqual([1, 0]);
    await phone.queue.setText(clientId, `${text} and more`);
    await phone.queue.sync();
    expect((await phone.queue.list()).every(({ synced }) => synced)).toBe(true);
  });
});

describe("a note that the server will not have", () => {
  it("is none because of what another app hands over", async () => {
    await phone.logIn(ANA);
    await save("Read this\u0000, she said", { files: [{ uri: phone.file("odd"), kind: "photo", mimeType: "image/*" }] });
    expect(await logOf(ANA)).toMatchObject([{ text: "Read this, she said", media: [{ mimeType: "image/jpeg", stored: true }] }]);
    const { clientId } = await save("A photo");
    await phone.queue.setText(clientId, "A\u0000 photo");
    await phone.queue.sync();
    expect(await saidBy(ANA)).toEqual(["Read this, she said", "A photo"]);
  });

  it("does not keep the others waiting, whatever is wrong with it", async () => {
    await phone.logIn(ANA);
    phone.state.online = false;
    const [bad] = [await save("The first one"), await save("The second one"), await save("The third one")];
    phone.state.online = true;
    for (const status of [400, 500, 0]) {
      phone.state.before = (path) => {
        if (!path.endsWith(bad.clientId)) return;
        if (status === 0) throw new TypeError("Network request failed");
        return Response.json({ error: "Not this one" }, { status });
      };
      const outcome = await phone.queue.sync();
      expect(outcome.waiting).toBe(1);
      // A fault may pass, so it is tried again by itself. A refusal does not.
      expect(outcome.stoppedBecause === null).toBe(status === 400);
      await save(`Another, after ${status}`);
    }
    expect(await saidBy(ANA)).toEqual(["The second one", "The third one", "Another, after 400", "Another, after 500", "Another, after 0"]);
    phone.state.before = null;
    await phone.queue.sync();
    expect(await saidBy(ANA)).toContain("The first one");
  });

  it("does not have every one of them tried in vain while there is no connection", async () => {
    await phone.logIn(ANA);
    phone.state.online = false;
    for (let number = 0; number < 5; number += 1) await save(`Number ${number}`);
    let tries = 0;
    phone.state.before = () => {
      tries += 1;
    };
    expect(await phone.queue.sync()).toMatchObject({ sent: 0, waiting: 5, stoppedBecause: expect.stringContaining("Could not reach the server") });
    expect(tries).toBe(2);
  });

  it("can be taken off the phone, with its files", async () => {
    await phone.logIn(ANA);
    phone.state.online = false;
    const { clientId } = await save("Never mind", { files: [{ uri: phone.file("blurred.jpg"), kind: "photo", mimeType: "image/jpeg" }] });
    await save("This one stays");
    await phone.queue.remove(clientId);
    expect((await phone.queue.list()).map(({ text }) => text)).toEqual(["This one stays"]);
    expect([...phone.files.keys()].filter((uri) => uri.startsWith("file:///documents/"))).toEqual([]);
    phone.state.online = true;
    await phone.queue.sync();
    expect(await saidBy(ANA)).toEqual(["This one stays"]);
  });
});
