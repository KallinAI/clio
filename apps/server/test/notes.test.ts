import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { MediaUploadResult, NoteDTO, NoteUploadResult } from "@forget-me-not/schema";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { entries, media, notes } from "../src/db/schema.ts";
import { createUser } from "../src/users.ts";
import { BASE_URL, createTestContext, type TestContext } from "./helpers.ts";

const OWNER = "owner@example.com";
const OTHER = "other@example.com";

let ctx: TestContext;
let cookie: string;
let otherCookie: string;

beforeAll(async () => {
  ctx = await createTestContext();
  await createUser(ctx.db, { email: OWNER, name: "Owner" });
  await createUser(ctx.db, { email: OTHER, name: "Other" });
  cookie = await ctx.login(OWNER);
  otherCookie = await ctx.login(OTHER);
});

afterAll(async () => {
  await ctx.cleanup();
});

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

function putNote(clientId: string, body: unknown, as = cookie) {
  return ctx.app.request(`/api/notes/${clientId}`, {
    method: "PUT",
    headers: { "content-type": "application/json", origin: BASE_URL, cookie: as },
    body: JSON.stringify(body),
  });
}

function putMedia(clientId: string, bytes: Uint8Array, as = cookie) {
  return ctx.app.request(`/api/media/${clientId}`, {
    method: "PUT",
    headers: { "content-type": "application/octet-stream", origin: BASE_URL, cookie: as },
    body: bytes,
  });
}

/** The notes that are in the log. */
async function kept(as = cookie): Promise<NoteDTO[]> {
  const res = await ctx.get("/api/notes?status=used", { cookie: as });
  expect(res.status).toBe(200);
  return (await res.json()) as NoteDTO[];
}

/** Every regular file under the uploads folder, as paths relative to it. */
async function storedFiles(): Promise<string[]> {
  const found = await readdir(ctx.env.UPLOADS_DIR, { recursive: true, withFileTypes: true });
  return found.filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name));
}

const base = { capturedAt: "2026-12-21T18:04:11.000-06:00", timezone: "America/Chicago" };

describe("notes", () => {
  it("needs a login", async () => {
    const res = await ctx.app.request(`/api/notes/${randomUUID()}`, {
      method: "PUT",
      headers: { "content-type": "application/json", origin: BASE_URL },
      body: JSON.stringify(base),
    });
    expect(res.status).toBe(401);
  });

  it("stores a text note with its time, timezone and location", async () => {
    const id = randomUUID();
    const res = await putNote(id, {
      ...base,
      text: "Dinner at Joe's with Grandma, had the short rib",
      location: { lat: 41.88, lng: -87.63, accuracyM: 12 },
    });
    expect(res.status).toBe(201);
    const { note, created } = (await res.json()) as NoteUploadResult;
    expect(created).toBe(true);
    expect(note).toMatchObject({
      clientId: id,
      capturedAt: "2026-12-22T00:04:11.000Z",
      timezone: "America/Chicago",
      location: { lat: 41.88, lng: -87.63, accuracyM: 12 },
      text: "Dinner at Joe's with Grandma, had the short rib",
      // It is an entry already.
      status: "used",
      reading: "waiting",
      media: [],
    });
  });

  it("accepts a note without location", async () => {
    const res = await putNote(randomUUID(), { ...base, text: "No location here" });
    expect(res.status).toBe(201);
    expect(((await res.json()) as NoteUploadResult).note.location).toBeNull();
  });

  it("stores a repeated note once", async () => {
    const id = randomUUID();
    const body = { ...base, text: "Sent twice" };
    const first = await putNote(id, body);
    const second = await putNote(id, body);
    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(((await second.json()) as NoteUploadResult).created).toBe(false);
    expect((await kept()).filter((n) => n.clientId === id)).toHaveLength(1);
  });

  it("stores ten simultaneous copies of a note once", async () => {
    const id = randomUUID();
    const responses = await Promise.all(Array.from({ length: 10 }, () => putNote(id, { ...base, text: "Racing" })));
    expect(responses.filter((r) => r.status === 201)).toHaveLength(1);
    expect(responses.filter((r) => r.status === 200)).toHaveLength(9);
    expect((await kept()).filter((n) => n.clientId === id)).toHaveLength(1);
    // And it is one entry.
    expect(await ctx.db.select().from(entries).where(eq(entries.title, "Racing"))).toHaveLength(1);
  });

  it("takes edited text from a repeat", async () => {
    const id = randomUUID();
    await putNote(id, { ...base, text: "Frist draft" });
    const res = await putNote(id, { ...base, text: "First draft" });
    expect(((await res.json()) as NoteUploadResult).note.text).toBe("First draft");
  });

  it("takes words with a character in them that the database has no room for, without it", async () => {
    // Pasted text can have one. Turned down, the note would hold up every one behind it on the phone.
    const id = randomUUID();
    expect((await putNote(id, { ...base, text: "Soup\u0000 with Theo" })).status).toBe(201);
    expect((await kept()).find((note) => note.clientId === id)?.text).toBe("Soup with Theo");
    const note = (await kept()).find((one) => one.clientId === id)!;
    const changed = await ctx.app.request(`/api/notes/${note.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json", origin: BASE_URL, cookie },
      body: JSON.stringify({ text: "Lentil\u0000 soup with Theo" }),
    });
    expect(changed.status).toBe(200);
    expect((await kept()).find((one) => one.clientId === id)?.text).toBe("Lentil soup with Theo");
  });

  it("rejects a malformed note and says why", async () => {
    const res = await putNote(randomUUID(), { ...base, capturedAt: "yesterday" });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toContain("capturedAt");
  });

  it("keeps each account's notes apart", async () => {
    const id = randomUUID();
    await putNote(id, { ...base, text: "Mine" });
    expect((await kept(otherCookie)).some((n) => n.clientId === id)).toBe(false);
    // The other account may use the same id for its own note without touching mine.
    const theirs = await putNote(id, { ...base, text: "Theirs" }, otherCookie);
    expect(theirs.status).toBe(201);
    expect((await kept()).find((n) => n.clientId === id)?.text).toBe("Mine");
  });

  it("takes a note out of the log and can put it back", async () => {
    const id = randomUUID();
    const { note } = (await (await putNote(id, { ...base, text: "Never mind" })).json()) as NoteUploadResult;
    const patch = (body: unknown, as = cookie) =>
      ctx.app.request(`/api/notes/${note.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json", origin: BASE_URL, cookie: as },
        body: JSON.stringify(body),
      });
    expect((await patch({ status: "dismissed" }, otherCookie)).status).toBe(404);
    expect((await patch({ status: "dismissed" })).status).toBe(200);
    expect((await kept()).some((n) => n.clientId === id)).toBe(false);
    // A late repeat from the phone must not undo that or change the text.
    const repeat = (await (await putNote(id, { ...base, text: "Changed later" })).json()) as NoteUploadResult;
    expect(repeat.note).toMatchObject({ status: "dismissed", text: "Never mind" });
    expect((await patch({ status: "inbox" })).status).toBe(200);
    expect((await kept()).some((n) => n.clientId === id)).toBe(true);
  });
});

describe("uploaded files", () => {
  const photo = randomBytes(300_000);
  const voice = randomBytes(40_000);

  async function noteWithFiles() {
    const noteId = randomUUID();
    const photoId = randomUUID();
    const voiceId = randomUUID();
    const res = await putNote(noteId, {
      ...base,
      attachments: [
        { clientId: photoId, kind: "photo", mimeType: "image/jpeg", byteSize: photo.length, sha256: sha256(photo) },
        { clientId: voiceId, kind: "audio", mimeType: "audio/mp4", byteSize: voice.length, durationMs: 4200 },
      ],
    });
    expect(res.status).toBe(201);
    return { noteId, photoId, voiceId, note: ((await res.json()) as NoteUploadResult).note };
  }

  it("lists declared files as not stored until they arrive", async () => {
    const { note } = await noteWithFiles();
    expect(note.media.map((m) => [m.kind, m.stored, m.sha256])).toEqual([
      ["photo", false, null],
      ["audio", false, null],
    ]);
  });

  it("stores a file, confirms its size and checksum, and serves it back", async () => {
    const { noteId, photoId } = await noteWithFiles();
    const res = await putMedia(photoId, photo);
    expect(res.status).toBe(200);
    expect((await res.json()) as MediaUploadResult).toEqual({
      stored: true,
      byteSize: photo.length,
      sha256: sha256(photo),
    });

    const listed = (await kept()).find((n) => n.clientId === noteId)?.media.find((m) => m.clientId === photoId);
    expect(listed).toMatchObject({ stored: true, sha256: sha256(photo) });

    const file = await ctx.get(`/api/media/${listed?.id}/file`, { cookie });
    expect(file.status).toBe(200);
    expect(file.headers.get("content-type")).toBe("image/jpeg");
    expect(sha256(new Uint8Array(await file.arrayBuffer()))).toBe(sha256(photo));
  });

  it("serves part of a file when a player asks for part, so a recording can be skipped through", async () => {
    const { noteId, voiceId } = await noteWithFiles();
    expect((await putMedia(voiceId, voice)).status).toBe(200);
    const id = (await kept()).find((n) => n.clientId === noteId)?.media.find((m) => m.clientId === voiceId)?.id;
    const part = async (range: string) => {
      const res = await ctx.get(`/api/media/${id}/file`, { cookie, range });
      return { res, bytes: Buffer.from(await res.arrayBuffer()) };
    };

    const whole = await ctx.get(`/api/media/${id}/file`, { cookie });
    expect(whole.headers.get("accept-ranges")).toBe("bytes");
    await whole.arrayBuffer();

    const middle = await part("bytes=100-299");
    expect(middle.res.status).toBe(206);
    expect(middle.res.headers.get("content-range")).toBe(`bytes 100-299/${voice.length}`);
    expect(middle.res.headers.get("content-length")).toBe("200");
    expect(middle.bytes.equals(voice.subarray(100, 300))).toBe(true);

    const toEnd = await part("bytes=39000-");
    expect(toEnd.res.status).toBe(206);
    expect(toEnd.bytes.equals(voice.subarray(39_000))).toBe(true);

    const tail = await part("bytes=-500");
    expect(tail.res.headers.get("content-range")).toBe(`bytes ${voice.length - 500}-${voice.length - 1}/${voice.length}`);
    expect(tail.bytes.equals(voice.subarray(voice.length - 500))).toBe(true);

    // Asking past the end is cut to the end; asking to start past the end is refused.
    const over = await part(`bytes=39900-${voice.length + 5000}`);
    expect(over.res.status).toBe(206);
    expect(over.bytes.equals(voice.subarray(39_900))).toBe(true);
    expect((await part(`bytes=${voice.length}-`)).res.status).toBe(416);

    // A header that is not a byte range gets the whole file.
    const odd = await part("pages=1-2");
    expect(odd.res.status).toBe(200);
    expect(odd.bytes.length).toBe(voice.length);
  });

  it("stores a repeated file once, even when the repeats race", async () => {
    const { photoId } = await noteWithFiles();
    const before = (await storedFiles()).length;
    const responses = await Promise.all(Array.from({ length: 6 }, () => putMedia(photoId, photo)));
    for (const res of responses) {
      expect(res.status).toBe(200);
      expect(((await res.json()) as MediaUploadResult).sha256).toBe(sha256(photo));
    }
    const after = await storedFiles();
    expect(after.length).toBe(before + 1);
    expect(after.some((f) => f.includes(".incoming"))).toBe(false);
    const rows = await ctx.db.select().from(media);
    expect(rows.filter((r) => r.clientId === photoId)).toHaveLength(1);
  });

  it("survives a sync that is cut off after the server saved: the retry finds everything already there", async () => {
    const { noteId, photoId, voiceId } = await noteWithFiles();
    // First attempt: everything reaches the server, but pretend the phone never heard back.
    await putMedia(photoId, photo);
    await putMedia(voiceId, voice);
    const filesBefore = (await storedFiles()).length;
    const notesBefore = (await ctx.db.select().from(notes)).length;

    // The retry sends the note again and learns both files are stored.
    const retry = await putNote(noteId, {
      ...base,
      attachments: [
        { clientId: photoId, kind: "photo", mimeType: "image/jpeg", byteSize: photo.length, sha256: sha256(photo) },
        { clientId: voiceId, kind: "audio", mimeType: "audio/mp4", byteSize: voice.length, durationMs: 4200 },
      ],
    });
    const { note, created } = (await retry.json()) as NoteUploadResult;
    expect(created).toBe(false);
    expect(note.media.map((m) => m.stored)).toEqual([true, true]);
    expect(note.media.map((m) => m.byteSize)).toEqual([photo.length, voice.length]);
    // And a repeated file upload is confirmed without storing it again.
    expect((await putMedia(voiceId, voice)).status).toBe(200);
    expect((await storedFiles()).length).toBe(filesBefore);
    expect((await ctx.db.select().from(notes)).length).toBe(notesBefore);
  });

  it("refuses a file that arrives incomplete and keeps nothing of it", async () => {
    const { noteId, photoId } = await noteWithFiles();
    const before = await storedFiles();
    const res = await putMedia(photoId, photo.subarray(0, 1000));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toContain("incomplete");
    expect(await storedFiles()).toEqual(before);
    expect((await kept()).find((n) => n.clientId === noteId)?.media[0]?.stored).toBe(false);
    // The phone still has its copy, so the full file goes through afterwards.
    expect((await putMedia(photoId, photo)).status).toBe(200);
  });

  it("refuses a file that is larger than declared or does not match its checksum", async () => {
    const { photoId } = await noteWithFiles();
    const before = await storedFiles();
    const tooLong = await putMedia(photoId, Buffer.concat([photo, Buffer.from("extra")]));
    expect(tooLong.status).toBe(413);
    const corrupted = Buffer.from(photo);
    corrupted[5] = (corrupted[5] ?? 0) ^ 0xff;
    const wrong = await putMedia(photoId, corrupted);
    expect(wrong.status).toBe(400);
    expect(((await wrong.json()) as { error: string }).error).toContain("checksum");
    expect(await storedFiles()).toEqual(before);
  });

  it("refuses a file nobody declared, and one that belongs to another account", async () => {
    expect((await putMedia(randomUUID(), photo)).status).toBe(404);
    const { photoId } = await noteWithFiles();
    expect((await putMedia(photoId, photo, otherCookie)).status).toBe(404);
    await putMedia(photoId, photo);
    const mine = (await ctx.db.select().from(media)).find((r) => r.clientId === photoId);
    expect((await ctx.get(`/api/media/${mine?.id}/file`, { cookie: otherCookie })).status).toBe(404);
  });

  it("keeps files in a folder per account and never outside the uploads folder", async () => {
    const { voiceId } = await noteWithFiles();
    await putMedia(voiceId, voice);
    const row = (await ctx.db.select().from(media)).find((r) => r.clientId === voiceId);
    expect(row?.path).toMatch(new RegExp(`^${row?.ownerId}/\\d{4}/\\d{2}/${voiceId}\\.m4a$`));
    expect(sha256(await readFile(join(ctx.env.UPLOADS_DIR, row?.path ?? "")))).toBe(sha256(voice));
  });
});
