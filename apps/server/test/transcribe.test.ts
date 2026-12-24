import { randomBytes, randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { NoteDTO } from "@forget-me-not/schema";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { entries, entrySources, media } from "../src/db/schema.ts";
import { loadEnv } from "../src/env.ts";
import { createLookup } from "../src/lookup/lookup.ts";
import {
  createTranscriber,
  MAX_REJECTIONS,
  RecordingRejected,
  SpeechServiceDown,
  startTranscriptionWorker,
  type Transcriber,
  transcribeNext,
} from "../src/transcribe.ts";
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

// Each test starts with nothing waiting, so "the next recording" is the one the test made.
beforeEach(async () => {
  await ctx.db.delete(media);
});

const base = { capturedAt: "2026-12-21T18:04:11.000-06:00", timezone: "America/Chicago" };

/** Sends a note with one file and uploads the file, the way the phone does. Returns the file's client id. */
async function upload(kind: "audio" | "photo", as = cookie): Promise<string> {
  const bytes = randomBytes(2048);
  const clientId = randomUUID();
  const headers = { origin: BASE_URL, cookie: as };
  const note = await ctx.app.request(`/api/notes/${randomUUID()}`, {
    method: "PUT",
    headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify({
      ...base,
      attachments: [{ clientId, kind, mimeType: kind === "audio" ? "audio/mp4" : "image/jpeg", byteSize: bytes.length }],
    }),
  });
  expect(note.status).toBe(201);
  const file = await ctx.app.request(`/api/media/${clientId}`, {
    method: "PUT",
    headers: { ...headers, "content-type": "application/octet-stream" },
    body: bytes,
  });
  expect(file.status).toBe(200);
  return clientId;
}

async function row(clientId: string) {
  const rows = await ctx.db.select().from(media).where(eq(media.clientId, clientId));
  const found = rows[0];
  if (!found) throw new Error("no such file");
  return found;
}

async function kept(as = cookie): Promise<NoteDTO[]> {
  const res = await ctx.get("/api/notes?status=used", { cookie: as });
  expect(res.status).toBe(200);
  return (await res.json()) as NoteDTO[];
}

function noteWith(notes: NoteDTO[], clientId: string): NoteDTO {
  const found = notes.find((note) => note.media.some((file) => file.clientId === clientId));
  if (!found) throw new Error("no such note");
  return found;
}

/** A stand-in speech service that answers whatever each test tells it to. */
function fake(answer: (path: string) => string | Promise<string>): Transcriber & { calls: string[] } {
  const calls: string[] = [];
  return {
    model: "test-model",
    calls,
    async transcribe(file) {
      calls.push(file.path);
      return answer(file.path);
    },
  };
}

const uploads = () => ctx.env.UPLOADS_DIR;
const MINUTE = 60_000;

describe("voice note transcription", () => {
  it("puts a stored recording in line, and leaves photos alone", async () => {
    const voice = await upload("audio");
    const photo = await upload("photo");
    expect((await row(voice)).transcriptState).toBe("waiting");
    expect((await row(photo)).transcriptState).toBe("none");

    const files = (await kept()).flatMap((note) => note.media);
    expect(files.find((file) => file.clientId === voice)).toMatchObject({ transcriptState: "waiting", transcript: null });
    expect(files.find((file) => file.clientId === photo)).toMatchObject({ transcriptState: "none", transcript: null });
  });

  it("tells the app a recording arrived, so work starts without waiting for the next check", async () => {
    let told = 0;
    const { createApp } = await import("../src/app.ts");
    const { createConnect } = await import("../src/connect/connections.ts");
    const app = createApp({ db: ctx.db, auth: ctx.auth, env: ctx.env, connect: createConnect(ctx.env), lookup: createLookup(ctx.env), shares: ctx.shares, onRecordingStored: () => told++ });
    const send = async (kind: "audio" | "photo") => {
      const bytes = randomBytes(64);
      const clientId = randomUUID();
      const headers = { origin: BASE_URL, cookie };
      await app.request(`/api/notes/${randomUUID()}`, {
        method: "PUT",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({
          ...base,
          attachments: [{ clientId, kind, mimeType: kind === "audio" ? "audio/mp4" : "image/jpeg", byteSize: bytes.length }],
        }),
      });
      const put = () => app.request(`/api/media/${clientId}`, { method: "PUT", headers, body: bytes });
      expect((await put()).status).toBe(200);
      // A repeat of the same upload is not news.
      expect((await put()).status).toBe(200);
    };
    await send("photo");
    expect(told).toBe(0);
    await send("audio");
    expect(told).toBe(1);
  });

  it("stores the words and shows them on the note", async () => {
    const voice = await upload("audio");
    const service = fake(() => "  Dinner at Joe's with Grandma.  ");

    expect(await transcribeNext(ctx.db, uploads(), service)).toBe("done");
    expect(service.calls).toHaveLength(1);
    expect(service.calls[0]).toContain(`${voice}.m4a`);

    const stored = await row(voice);
    expect(stored).toMatchObject({
      transcriptState: "done",
      transcript: "Dinner at Joe's with Grandma.",
      transcriptModel: "test-model",
      transcriptError: null,
      transcriptNextAt: null,
    });
    expect(stored.transcribedAt).toBeInstanceOf(Date);

    const note = noteWith(await kept(), voice);
    expect(note.transcript).toBe("Dinner at Joe's with Grandma.");
    expect(note.media[0]).toMatchObject({ transcriptState: "done", transcript: "Dinner at Joe's with Grandma." });
    // They are what its entry says from now on.
    const [entry] = await ctx.db.select({ title: entries.title }).from(entries).innerJoin(entrySources, eq(entrySources.entryId, entries.id)).where(eq(entrySources.noteId, note.id));
    expect(entry?.title).toBe("Dinner at Joe's with Grandma");

    // Nothing left to do.
    expect(await transcribeNext(ctx.db, uploads(), service)).toBe("nothing");
    expect(service.calls).toHaveLength(1);
  });

  it("treats a silent recording as done, with no words", async () => {
    const voice = await upload("audio");
    expect(await transcribeNext(ctx.db, uploads(), fake(() => "   "))).toBe("done");
    expect(await row(voice)).toMatchObject({ transcriptState: "done", transcript: null });
    expect(noteWith(await kept(), voice).transcript).toBeNull();
  });

  it("keeps a recording waiting while the speech service is down, then finishes it", async () => {
    const voice = await upload("audio");
    const now = new Date();
    const down = fake(() => {
      throw new SpeechServiceDown("could not reach the speech service: connection refused");
    });

    expect(await transcribeNext(ctx.db, uploads(), down, now)).toBe("service-down");
    const waiting = await row(voice);
    expect(waiting.transcriptState).toBe("waiting");
    // Being down is not the recording's fault, so it does not count against it.
    expect(waiting.transcriptAttempts).toBe(0);
    expect(waiting.transcriptError).toContain("connection refused");

    // Not hammered: it is left alone for a minute.
    expect(await transcribeNext(ctx.db, uploads(), down, now)).toBe("nothing");
    expect(down.calls).toHaveLength(1);

    // However many times the service is down, the recording is never given up on.
    let later = now;
    for (let i = 0; i < 10; i++) {
      later = new Date(later.getTime() + 2 * MINUTE);
      expect(await transcribeNext(ctx.db, uploads(), down, later)).toBe("service-down");
    }
    expect((await row(voice)).transcriptState).toBe("waiting");

    const up = fake(() => "Back again.");
    expect(await transcribeNext(ctx.db, uploads(), up, new Date(later.getTime() + 2 * MINUTE))).toBe("done");
    expect(await row(voice)).toMatchObject({ transcriptState: "done", transcript: "Back again.", transcriptError: null });
  });

  it("leaves the recording of a deleted note alone, until that is put back", async () => {
    const [gone, stays] = [await upload("audio"), await upload("audio")];
    const change = async (status: string) => {
      const res = await ctx.app.request(`/api/notes/${(await row(gone)).noteId}`, { method: "PATCH", headers: { origin: BASE_URL, cookie, "content-type": "application/json" }, body: JSON.stringify({ status }) });
      expect(res.status).toBe(200);
    };
    await change("dismissed");
    const service = fake(() => "the words of it");
    expect(await transcribeNext(ctx.db, uploads(), service)).toBe("done");
    expect(await transcribeNext(ctx.db, uploads(), service)).toBe("nothing");
    expect(service.calls).toEqual([expect.stringContaining(stays)]);
    expect(await row(gone)).toMatchObject({ transcriptState: "waiting", transcript: null });

    await change("inbox");
    expect(await transcribeNext(ctx.db, uploads(), service)).toBe("done");
    expect(noteWith(await kept(), gone).transcript).toBe("the words of it");
  });

  it("gives up on a recording the service keeps refusing, and can be asked to try again", async () => {
    const voice = await upload("audio");
    const refuses = fake(() => {
      throw new RecordingRejected("the speech service refused the recording (400): not audio");
    });

    let now = new Date();
    for (let attempt = 1; attempt <= MAX_REJECTIONS; attempt++) {
      expect(await transcribeNext(ctx.db, uploads(), refuses, now)).toBe("rejected");
      const state = await row(voice);
      expect(state.transcriptAttempts).toBe(attempt);
      expect(state.transcriptState).toBe(attempt < MAX_REJECTIONS ? "waiting" : "failed");
      now = new Date(now.getTime() + 60 * MINUTE);
    }
    expect(await transcribeNext(ctx.db, uploads(), refuses, now)).toBe("nothing");
    expect(refuses.calls).toHaveLength(MAX_REJECTIONS);

    const failed = await row(voice);
    expect(failed.transcriptError).toContain("not audio");
    expect(noteWith(await kept(), voice).media[0]).toMatchObject({ transcriptState: "failed", transcript: null });

    // Someone else cannot retry it.
    const headers = { origin: BASE_URL };
    const stranger = await ctx.app.request(`/api/media/${failed.id}/transcript/retry`, {
      method: "POST",
      headers: { ...headers, cookie: otherCookie },
    });
    expect(stranger.status).toBe(409);
    expect((await row(voice)).transcriptState).toBe("failed");

    const retry = await ctx.app.request(`/api/media/${failed.id}/transcript/retry`, {
      method: "POST",
      headers: { ...headers, cookie },
    });
    expect(retry.status).toBe(200);
    expect(await row(voice)).toMatchObject({ transcriptState: "waiting", transcriptAttempts: 0, transcriptError: null });
    expect(await transcribeNext(ctx.db, uploads(), fake(() => "Second time lucky."))).toBe("done");
    expect((await row(voice)).transcript).toBe("Second time lucky.");

    // Nothing to retry once it is done.
    const again = await ctx.app.request(`/api/media/${failed.id}/transcript/retry`, {
      method: "POST",
      headers: { ...headers, cookie },
    });
    expect(again.status).toBe(409);
  });

  it("transcribes each recording once when several workers run at the same time", async () => {
    const voices = [await upload("audio"), await upload("audio"), await upload("audio")];
    const service = fake(async (path) => {
      await new Promise((done) => setTimeout(done, 30));
      return `words for ${path}`;
    });

    const outcomes = await Promise.all(Array.from({ length: 8 }, () => transcribeNext(ctx.db, uploads(), service)));
    expect(outcomes.filter((outcome) => outcome === "done")).toHaveLength(3);
    expect(outcomes.filter((outcome) => outcome === "nothing")).toHaveLength(5);
    expect(new Set(service.calls).size).toBe(3);
    expect(service.calls).toHaveLength(3);
    for (const voice of voices) expect((await row(voice)).transcriptState).toBe("done");
  });

  it("picks a recording up again when a try died half-way", async () => {
    const voice = await upload("audio");
    const now = new Date();
    // The server stops while the speech service is still working: the try never reports back.
    let release: (words: string) => void = () => undefined;
    const hangs = fake(() => new Promise<string>((done) => (release = done)));
    const dying = transcribeNext(ctx.db, uploads(), hangs, now);
    await new Promise((done) => setTimeout(done, 50));

    const other = fake(() => "Recovered.");
    // While the first try may still be running, nobody else takes it.
    expect(await transcribeNext(ctx.db, uploads(), other, new Date(now.getTime() + 5 * MINUTE))).toBe("nothing");
    // Long after, it is taken to have died.
    expect(await transcribeNext(ctx.db, uploads(), other, new Date(now.getTime() + 20 * MINUTE))).toBe("done");
    expect((await row(voice)).transcript).toBe("Recovered.");

    // If the first try does come back late, it does not overwrite the finished transcript.
    release("Late and stale.");
    await dying;
    expect((await row(voice)).transcript).toBe("Recovered.");
  });

  it("keeps accounts apart", async () => {
    const mine = await upload("audio");
    const theirs = await upload("audio", otherCookie);
    const service = fake((path) => (path.includes(mine) ? "Mine." : "Theirs."));
    expect(await transcribeNext(ctx.db, uploads(), service)).toBe("done");
    expect(await transcribeNext(ctx.db, uploads(), service)).toBe("done");

    expect(noteWith(await kept(), mine).transcript).toBe("Mine.");
    expect(noteWith(await kept(otherCookie), theirs).transcript).toBe("Theirs.");
    expect((await kept()).some((note) => note.transcript === "Theirs.")).toBe(false);
  });

  it("works through everything waiting in the background, oldest first", async () => {
    const first = await upload("audio");
    const second = await upload("audio");
    const service = fake((path) => (path.includes(first) ? "One." : "Two."));
    const worker = startTranscriptionWorker({ db: ctx.db, uploadsDir: uploads(), transcriber: service, everyMs: 20, log: () => undefined });
    try {
      await expect.poll(async () => (await row(second)).transcriptState, { timeout: 5000 }).toBe("done");
      expect((await row(first)).transcript).toBe("One.");
      expect(service.calls[0]).toContain(first);

      // A recording that arrives later is picked up when the worker is told about it.
      const third = await upload("audio");
      worker.nudge();
      await expect.poll(async () => (await row(third)).transcriptState, { timeout: 5000 }).toBe("done");
    } finally {
      await worker.stop();
    }
  });
});

describe("talking to the speech service", () => {
  let server: Server;
  let url: string;
  let handler: (body: Buffer, headers: Record<string, string | string[] | undefined>) => { status: number; body: string };

  beforeAll(async () => {
    server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => {
        if (req.url !== "/v1/audio/transcriptions" || req.method !== "POST") {
          res.writeHead(404).end("not found");
          return;
        }
        const answer = handler(Buffer.concat(chunks), req.headers);
        res.writeHead(answer.status, { "content-type": "application/json" }).end(answer.body);
      });
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  });

  afterAll(async () => {
    await new Promise((done) => server.close(done));
  });

  const settings = (extra: Record<string, string> = {}) =>
    loadEnv({ ...(ctx.env as unknown as Record<string, string>), PORT: "8787", RATE_LIMIT_IN_TESTS: "false", TRANSCRIBE_URL: url, TRANSCRIBE_MODEL: "whisper-test", ...extra });

  it("is off when no address is set", () => {
    expect(createTranscriber(ctx.env)).toBeNull();
  });

  it("sends the recording and the model, and reads the words back", async () => {
    const voice = await upload("audio");
    const stored = await row(voice);
    let seen = "";
    let auth: unknown;
    handler = (body, headers) => {
      seen = body.toString("latin1");
      auth = headers.authorization;
      return { status: 200, body: JSON.stringify({ text: "Hello from the speech service." }) };
    };

    const transcriber = createTranscriber(settings({ TRANSCRIBE_API_KEY: "secret-key" }));
    if (!transcriber) throw new Error("expected a transcriber");
    expect(await transcribeNext(ctx.db, uploads(), transcriber)).toBe("done");

    expect(seen).toContain('name="model"\r\n\r\nwhisper-test');
    expect(seen).toContain('name="vad_filter"\r\n\r\ntrue');
    expect(seen).toContain('name="prompt"\r\n\r\nA voice note');
    expect(seen).toContain(`filename="${voice}.m4a"`);
    expect(seen).toContain("Content-Type: audio/mp4");
    expect(seen.length).toBeGreaterThan(stored.byteSize);
    expect(auth).toBe("Bearer secret-key");
    expect(await row(voice)).toMatchObject({ transcriptState: "done", transcript: "Hello from the speech service.", transcriptModel: "whisper-test" });
  });

  it("tells a refused recording apart from a service that is not ready", async () => {
    const transcriber = createTranscriber(settings());
    if (!transcriber) throw new Error("expected a transcriber");
    const voice = await upload("audio");
    const file = { path: `${uploads()}/${(await row(voice)).path}`, mimeType: "audio/mp4" };

    handler = () => ({ status: 400, body: JSON.stringify({ detail: "Invalid data found when processing input" }) });
    await expect(transcriber.transcribe(file)).rejects.toBeInstanceOf(RecordingRejected);

    for (const status of [401, 404, 500, 503]) {
      handler = () => ({ status, body: "{}" });
      await expect(transcriber.transcribe(file)).rejects.toBeInstanceOf(SpeechServiceDown);
    }

    handler = () => ({ status: 200, body: "<html>proxy error</html>" });
    await expect(transcriber.transcribe(file)).rejects.toBeInstanceOf(SpeechServiceDown);

    const nowhere = createTranscriber(settings({ TRANSCRIBE_URL: "http://127.0.0.1:9/v1" }));
    if (!nowhere) throw new Error("expected a transcriber");
    await expect(nowhere.transcribe(file)).rejects.toBeInstanceOf(SpeechServiceDown);
  });
});
