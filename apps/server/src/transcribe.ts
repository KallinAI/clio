import { openAsBlob } from "node:fs";
import { basename, resolve, sep } from "node:path";
import { and, eq, sql } from "drizzle-orm";
import type { Db } from "./db/client.ts";
import { media } from "./db/schema.ts";
import type { Env } from "./env.ts";
import { wordsChanged } from "./placing.ts";

/**
 * Turns voice notes into words.
 *
 * The list of work is the media table itself: a stored recording whose
 * transcript_state is "waiting". Nothing is queued anywhere else, so a
 * recording cannot be forgotten by a restart or a crash.
 */

export interface Transcriber {
  /** Name of the model, kept with each transcript. */
  readonly model: string;
  transcribe(file: { path: string; mimeType: string }): Promise<string>;
}

/** The speech service could not be reached, or is not ready. Try again later; this is not the recording's fault. */
export class SpeechServiceDown extends Error {}

/** The speech service looked at this recording and turned it down. */
export class RecordingRejected extends Error {}

/** A recording the speech service keeps turning down is left alone after this many tries. */
export const MAX_REJECTIONS = 3;
/** A try that has not finished after this long is taken to have died, and the recording is picked up again. */
const CLAIM_MS = 15 * 60_000;
const REQUEST_TIMEOUT_MS = 10 * 60_000;

/**
 * Talks to any service with an OpenAI-style /audio/transcriptions endpoint:
 * the Whisper server in this stack, or a hosted one.
 */
export function createTranscriber(env: Env): Transcriber | null {
  if (!env.TRANSCRIBE_URL) return null;
  const endpoint = `${env.TRANSCRIBE_URL.replace(/\/+$/, "")}/audio/transcriptions`;
  const model = env.TRANSCRIBE_MODEL;

  return {
    model,
    async transcribe(file) {
      const form = new FormData();
      form.set("file", await openAsBlob(file.path, { type: file.mimeType }), basename(file.path));
      form.set("model", model);
      form.set("response_format", "json");
      // Whisper copies the style of this hint. Without it, flat speech comes back in lowercase with no punctuation.
      if (env.TRANSCRIBE_PROMPT) form.set("prompt", env.TRANSCRIBE_PROMPT);
      // Skip stretches with no voice. Without this Whisper invents words for silence ("Thank you. Thank you.").
      // A faster-whisper setting; services that do not know it ignore it.
      form.set("vad_filter", "true");

      let response: Response;
      try {
        response = await fetch(endpoint, {
          method: "POST",
          body: form,
          headers: env.TRANSCRIBE_API_KEY ? { authorization: `Bearer ${env.TRANSCRIBE_API_KEY}` } : {},
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
      } catch (error) {
        throw new SpeechServiceDown(`could not reach the speech service: ${reason(error)}`);
      }

      const body = await response.text().catch(() => "");
      if (response.status === 400 || response.status === 415 || response.status === 422) {
        throw new RecordingRejected(`the speech service refused the recording (${response.status}): ${body.slice(0, 300)}`);
      }
      // Anything else that is not a success (busy, starting up, wrong key, model missing) is the service's state, not the recording's.
      if (!response.ok) {
        throw new SpeechServiceDown(`the speech service answered ${response.status}: ${body.slice(0, 300)}`);
      }

      let text: unknown;
      try {
        text = (JSON.parse(body) as { text?: unknown }).text;
      } catch {
        throw new SpeechServiceDown(`the speech service sent something unreadable: ${body.slice(0, 120)}`);
      }
      if (typeof text !== "string") throw new SpeechServiceDown("the speech service answered without any text field");
      return text;
    },
  };
}

function reason(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const cause = (error as { cause?: unknown }).cause;
  return cause instanceof Error ? `${error.message}: ${cause.message}` : error.message;
}

export type TranscribeOutcome =
  /** No recording is waiting right now. */
  | "nothing"
  | "done"
  /** The speech service turned the recording down. It will be tried again, up to the limit. */
  | "rejected"
  /** The speech service is unreachable. Stop for now. */
  | "service-down";

/**
 * Transcribes one waiting recording, if there is one.
 *
 * This is the one place that looks across accounts: it takes the oldest waiting
 * recording whoever owns it. Every write after that names the owner. One whose
 * note you deleted is left out, and goes on waiting in case you put that back.
 */
export async function transcribeNext(
  db: Db,
  uploadsDir: string,
  transcriber: Transcriber,
  now: Date = new Date(),
): Promise<TranscribeOutcome> {
  // Claim it by pushing its next-try time out. Two workers never get the same recording,
  // and if this try dies the recording comes up again when the claim runs out.
  const claimed = await db.execute<{ id: string; owner_id: string; path: string; mime_type: string; transcript_attempts: number }>(sql`
    update media set transcript_next_at = ${new Date(now.getTime() + CLAIM_MS)}
    where id = (
      select m.id from media as m
      where m.transcript_state = 'waiting' and m.stored_at is not null
        and (m.transcript_next_at is null or m.transcript_next_at <= ${now})
        and not exists (select 1 from notes as n where n.id = m.note_id and n.status = 'dismissed')
      order by m.stored_at, m.id
      limit 1
      for update skip locked
    )
    returning id, owner_id, path, mime_type, transcript_attempts
  `);
  const row = claimed.rows[0];
  if (!row) return "nothing";

  const mine = and(eq(media.id, row.id), eq(media.ownerId, row.owner_id), eq(media.transcriptState, "waiting"));
  const root = resolve(uploadsDir);
  const file = resolve(root, row.path);

  try {
    if (!file.startsWith(root + sep)) throw new RecordingRejected("the recording's path is outside the uploads folder");
    const text = (await transcriber.transcribe({ path: file, mimeType: row.mime_type })).trim();
    await db.transaction(async (tx) => {
      const saved = await tx
        .update(media)
        .set({
          transcriptState: "done",
          transcript: text === "" ? null : text,
          transcriptModel: transcriber.model,
          transcribedAt: sql`now()`,
          transcriptNextAt: null,
          transcriptError: null,
        })
        .where(mine)
        .returning({ noteId: media.noteId });
      // They are the text of its entry from now on, for the assistant to go over.
      const noteId = saved[0]?.noteId;
      if (noteId && text !== "") await wordsChanged(tx, row.owner_id, noteId);
    });
    return "done";
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (error instanceof RecordingRejected) {
      const attempts = row.transcript_attempts + 1;
      const givenUp = attempts >= MAX_REJECTIONS;
      await db
        .update(media)
        .set({
          transcriptState: givenUp ? "failed" : "waiting",
          transcriptAttempts: attempts,
          transcriptNextAt: givenUp ? null : new Date(now.getTime() + attempts * 5 * 60_000),
          transcriptError: message,
        })
        .where(mine);
      return "rejected";
    }
    // Service trouble, or anything unexpected: keep the recording waiting and say why.
    await db
      .update(media)
      .set({ transcriptNextAt: new Date(now.getTime() + 60_000), transcriptError: message })
      .where(mine);
    return "service-down";
  }
}

/** Puts a recording the server gave up on back in line. Returns false when there was nothing to retry. */
export async function retryTranscript(db: Db, ownerId: string, mediaId: string): Promise<boolean> {
  const updated = await db
    .update(media)
    .set({ transcriptState: "waiting", transcriptAttempts: 0, transcriptNextAt: null, transcriptError: null })
    .where(and(eq(media.ownerId, ownerId), eq(media.id, mediaId), eq(media.transcriptState, "failed")))
    .returning({ id: media.id });
  return updated.length > 0;
}

export interface TranscriptionWorker {
  /** Call when a recording has just been stored, so it is not left until the next check. */
  nudge(): void;
  stop(): Promise<void>;
}

/**
 * Works through waiting recordings one at a time (the graphics card is shared),
 * checking again every so often for ones that became due.
 */
export function startTranscriptionWorker(options: {
  db: Db;
  uploadsDir: string;
  transcriber: Transcriber;
  /** Called when a recording was dealt with, so that its note can be read. */
  onDone?: () => void;
  everyMs?: number;
  log?: (line: string) => void;
}): TranscriptionWorker {
  const { db, uploadsDir, transcriber, onDone, everyMs = 30_000, log = console.log } = options;
  let running: Promise<void> | null = null;
  let again = false;
  let stopped = false;
  let lastTrouble = "";

  async function drain() {
    for (;;) {
      if (stopped) return;
      const outcome = await transcribeNext(db, uploadsDir, transcriber);
      if (outcome === "nothing") return;
      if (outcome === "service-down") {
        const rows = await db
          .select({ error: media.transcriptError })
          .from(media)
          .where(and(eq(media.transcriptState, "waiting"), sql`${media.transcriptError} is not null`))
          .limit(1);
        const trouble = rows[0]?.error ?? "unknown reason";
        // Say it once, not every half minute.
        if (trouble !== lastTrouble) log(`Voice notes are waiting to be transcribed: ${trouble}`);
        lastTrouble = trouble;
        return;
      }
      if (lastTrouble) log("Transcribing voice notes again.");
      lastTrouble = "";
      onDone?.();
    }
  }

  function kick() {
    if (stopped) return;
    if (running) {
      again = true;
      return;
    }
    running = drain()
      .catch((error) => log(`Transcription check failed: ${error instanceof Error ? error.message : String(error)}`))
      .finally(() => {
        running = null;
        if (again) {
          again = false;
          kick();
        }
      });
  }

  const timer = setInterval(kick, everyMs);
  timer.unref();
  kick();

  return {
    nudge: kick,
    async stop() {
      stopped = true;
      clearInterval(timer);
      await running;
    },
  };
}
