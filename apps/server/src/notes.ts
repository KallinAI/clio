import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import {
  MAX_UPLOAD_BYTES,
  type MediaDTO,
  type MediaUploadResult,
  type NoteChange,
  type NoteDTO,
  type NoteStatus,
  type NoteUploadResult,
  localDay,
  noteUpload,
} from "@forget-me-not/schema";
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { z } from "zod";
import { freshId } from "./assist/match.ts";
import type { Db, DbOrTx } from "./db/client.ts";
import { days, entries, media, notes } from "./db/schema.ts";
import { dismissNote, placeNote, wordsChanged } from "./placing.ts";
import { claimGroup } from "./shown.ts";

/** Every function here is scoped to one owner. Nothing reads or writes across accounts. */

export type NoteRow = typeof notes.$inferSelect;
export type MediaRow = typeof media.$inferSelect;

/** A refusal the caller should pass on to the phone as-is. */
export class UploadProblem extends Error {
  readonly status: 400 | 404 | 409 | 413;
  constructor(status: 400 | 404 | 409 | 413, message: string) {
    super(message);
    this.status = status;
  }
}

export function toMediaDTO(row: MediaRow): MediaDTO {
  return {
    id: row.id,
    clientId: row.clientId,
    kind: row.kind,
    mimeType: row.mimeType,
    byteSize: row.byteSize,
    durationMs: row.durationMs,
    stored: row.storedAt !== null,
    sha256: row.sha256,
    transcriptState: row.transcriptState,
    transcript: row.transcript,
    takenAt: row.takenAt?.toISOString() ?? null,
    ...(row.isScreenshot ? { screenshot: true } : {}),
  };
}

export function toNoteDTO(row: NoteRow, files: MediaRow[]): NoteDTO {
  return {
    id: row.id,
    clientId: row.clientId,
    capturedAt: row.capturedAt.toISOString(),
    timezone: row.timezone,
    day: row.day,
    location:
      row.lat !== null && row.lng !== null
        ? { lat: row.lat, lng: row.lng, ...(row.accuracyM !== null ? { accuracyM: row.accuracyM } : {}) }
        : null,
    text: row.text,
    transcript:
      files
        .map((file) => file.transcript)
        .filter((words) => words !== null)
        .join("\n\n") || null,
    status: row.status,
    reading: row.readState,
    media: files.map(toMediaDTO),
  };
}

export async function mediaForNotes(db: DbOrTx, ownerId: string, noteIds: string[]): Promise<Map<string, MediaRow[]>> {
  const byNote = new Map<string, MediaRow[]>();
  if (noteIds.length === 0) return byNote;
  const rows = await db
    .select()
    .from(media)
    .where(and(eq(media.ownerId, ownerId), inArray(media.noteId, noteIds)))
    .orderBy(asc(media.position), asc(media.createdAt), asc(media.id));
  for (const row of rows) {
    if (!row.noteId) continue;
    const list = byNote.get(row.noteId) ?? [];
    list.push(row);
    byNote.set(row.noteId, list);
  }
  return byNote;
}

/**
 * Stores a note and makes it an entry. Safe to repeat: the same client id never
 * makes a second note. A repeat may carry edited text.
 */
export async function saveNote(
  db: Db,
  ownerId: string,
  clientId: string,
  input: z.output<typeof noteUpload>,
): Promise<NoteUploadResult> {
  return db.transaction(async (tx) => {
    const capturedAt = new Date(input.capturedAt);
    const fields = {
      capturedAt,
      timezone: input.timezone,
      day: input.day ?? localDay(capturedAt, input.timezone),
      lat: input.location?.lat ?? null,
      lng: input.location?.lng ?? null,
      accuracyM: input.location?.accuracyM ?? null,
      text: input.text?.trim() ? input.text : null,
    };

    const inserted = await tx
      .insert(notes)
      .values({ ownerId, clientId, ...fields })
      .onConflictDoNothing({ target: [notes.ownerId, notes.clientId] })
      .returning();
    let note = inserted[0];
    const created = note !== undefined;

    if (!note) {
      const existing = await tx
        .select()
        .from(notes)
        .where(and(eq(notes.ownerId, ownerId), eq(notes.clientId, clientId)))
        .for("update");
      note = existing[0];
      if (!note) throw new Error("note vanished between insert and read");
      if (note.status !== "dismissed" && note.text !== fields.text) {
        await tx.update(notes).set({ text: fields.text }).where(eq(notes.id, note.id));
        await wordsChanged(tx, ownerId, note.id);
      }
    }

    if (input.attachments.length > 0) {
      await tx
        .insert(media)
        .values(
          input.attachments.map((a, position) => ({
            ownerId,
            position,
            clientId: a.clientId,
            noteId: note.id,
            kind: a.kind,
            isScreenshot: a.kind === "photo" && a.screenshot === true,
            mimeType: a.mimeType.toLowerCase(),
            byteSize: a.byteSize,
            declaredSha256: a.sha256 ?? null,
            durationMs: a.durationMs ?? null,
          })),
        )
        .onConflictDoNothing({ target: [media.ownerId, media.clientId] });
    }

    if (created) {
      if (input.photos) await claimGroup(tx, ownerId, note.id, input.photos);
      await placeNote(tx, ownerId, note.id);
    }
    const [now] = await tx.select().from(notes).where(eq(notes.id, note.id));

    const files = await tx
      .select()
      .from(media)
      .where(and(eq(media.ownerId, ownerId), eq(media.noteId, note.id)))
      .orderBy(asc(media.position), asc(media.createdAt), asc(media.id));
    return { note: toNoteDTO(now ?? note, files), created };
  });
}

/**
 * What was told about a whole day is a note for that day like any other. An app
 * from before still asks for a day to be told in one go. Told twice in the same
 * words, it is one note.
 */
export async function tellDay(db: DbOrTx, ownerId: string, date: string, text: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [last] = await tx.select({ timezone: notes.timezone }).from(notes).where(eq(notes.ownerId, ownerId)).orderBy(desc(notes.capturedAt)).limit(1);
    const [note] = await tx
      .insert(notes)
      .values({ ownerId, clientId: freshId(ownerId, `told|${date}|${text.trim()}`), capturedAt: new Date(), timezone: last?.timezone ?? "UTC", day: date, text })
      .onConflictDoNothing({ target: [notes.ownerId, notes.clientId] })
      .returning({ id: notes.id });
    if (note) await placeNote(tx, ownerId, note.id);
    await tx.update(days).set({ journal: null }).where(and(eq(days.ownerId, ownerId), eq(days.day, date)));
  });
}

/** Days that were told before that made a note, and that nothing came of yet. Done once, when the server starts. */
export async function placeTold(db: Db): Promise<number> {
  const told = await db
    .select({ ownerId: days.ownerId, day: days.day, journal: days.journal })
    .from(days)
    .where(and(isNotNull(days.journal), sql`not exists (select 1 from ${entries} where ${entries.ownerId} = ${days.ownerId} and ${entries.day} = ${days.day} and ${entries.source} <> 'note')`));
  for (const { ownerId, day, journal } of told) if (journal?.trim()) await tellDay(db, ownerId, day, journal);
  return told.length;
}

/** Keeps what was written about a day as a whole. An empty text clears it. */
export async function saveJournal(db: DbOrTx, ownerId: string, date: string, text: string): Promise<void> {
  const journal = text.trim() === "" ? null : text;
  await db
    .insert(days)
    .values({ ownerId, day: date, status: "open", journal })
    .onConflictDoUpdate({ target: [days.ownerId, days.day], set: { journal, updatedAt: sql`now()` } });
}

export async function listNotes(
  db: Db,
  ownerId: string,
  filter: { status?: NoteStatus; limit?: number } = {},
): Promise<NoteDTO[]> {
  const rows = await db
    .select()
    .from(notes)
    .where(and(eq(notes.ownerId, ownerId), filter.status ? eq(notes.status, filter.status) : undefined))
    .orderBy(desc(notes.capturedAt), desc(notes.id))
    .limit(filter.limit ?? 200);
  const files = await mediaForNotes(
    db,
    ownerId,
    rows.map((r) => r.id),
  );
  return rows.map((row) => toNoteDTO(row, files.get(row.id) ?? []));
}

/** Changes the words of a note, takes it out of the log, or puts it back in as an entry of its own. */
export async function changeNote(db: Db, ownerId: string, noteId: string, change: NoteChange): Promise<NoteDTO | null> {
  return db.transaction(async (tx) => {
    const mine = and(eq(notes.ownerId, ownerId), eq(notes.id, noteId));
    const [before] = await tx.select().from(notes).where(mine).for("update");
    if (!before) return null;
    if (change.text !== undefined) {
      await tx.update(notes).set({ text: change.text?.trim() ? change.text : null }).where(mine);
      await wordsChanged(tx, ownerId, noteId);
    }
    if (change.status === "dismissed" && before.status !== "dismissed") await dismissNote(tx, ownerId, noteId);
    if (change.status === "inbox" && before.status === "dismissed") {
      // As if it had just arrived, so what it asks for on a list is done again too.
      await tx.update(notes).set({ readVersion: 0 }).where(mine);
      await placeNote(tx, ownerId, noteId);
    }
    const [row] = await tx.select().from(notes).where(mine);
    const files = await mediaForNotes(tx, ownerId, [noteId]);
    return row ? toNoteDTO(row, files.get(noteId) ?? []) : null;
  });
}

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/heic": "heic",
  "image/heif": "heif",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
  "audio/mp4": "m4a",
  "audio/m4a": "m4a",
  "audio/x-m4a": "m4a",
  "audio/aac": "aac",
  "audio/mpeg": "mp3",
  "audio/3gpp": "3gp",
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/wav": "wav",
};

/** Where a file lives under the uploads folder: owner / year / month / id.ext */
function storagePath(row: MediaRow): string {
  const when = row.createdAt;
  const year = String(when.getUTCFullYear());
  const month = String(when.getUTCMonth() + 1).padStart(2, "0");
  const extension = EXTENSIONS[row.mimeType] ?? "bin";
  return join(row.ownerId, year, month, `${row.clientId}.${extension}`);
}

/**
 * Stores one uploaded file. Safe to repeat: if the file is already stored the
 * new copy is ignored and the stored one is reported. A file is only reported
 * as stored once it is complete on disk and matches what the phone declared.
 */
export async function storeMedia(
  db: Db,
  uploadsDir: string,
  ownerId: string,
  clientId: string,
  body: ReadableStream<Uint8Array> | null,
  onRecordingStored?: () => void,
): Promise<MediaUploadResult> {
  const found = await db
    .select()
    .from(media)
    .where(and(eq(media.ownerId, ownerId), eq(media.clientId, clientId)));
  const row = found[0];
  if (!row) throw new UploadProblem(404, "Unknown file. Send its note first.");
  if (row.storedAt && row.sha256) {
    // Already have it. Drop the copy being sent rather than writing it again.
    await body?.cancel().catch(() => undefined);
    return { stored: true, byteSize: row.byteSize, sha256: row.sha256 };
  }
  if (!body) throw new UploadProblem(400, "The upload was empty.");

  const root = resolve(uploadsDir);
  const incoming = join(root, ".incoming", randomUUID());
  await mkdir(dirname(incoming), { recursive: true });

  const hash = createHash("sha256");
  let received = 0;
  const meter = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      received += chunk.length;
      if (received > row.byteSize || received > MAX_UPLOAD_BYTES) {
        done(new UploadProblem(413, "The file is larger than its note said it would be."));
        return;
      }
      hash.update(chunk);
      done(null, chunk);
    },
  });

  try {
    // flush: the bytes must be on disk before the phone is told it may delete its copy.
    await pipeline(Readable.fromWeb(body as never), meter, createWriteStream(incoming, { flush: true }));
    if (received !== row.byteSize) {
      throw new UploadProblem(400, `The file arrived incomplete: ${received} of ${row.byteSize} bytes.`);
    }
    const sha256 = hash.digest("hex");
    if (row.declaredSha256 && row.declaredSha256 !== sha256) {
      throw new UploadProblem(400, "The file does not match its checksum.");
    }

    const relative = storagePath(row);
    const final = resolve(root, relative);
    if (!final.startsWith(root + sep)) throw new Error("refusing to write outside the uploads folder");
    await mkdir(dirname(final), { recursive: true });
    await rename(incoming, final);

    const claimed = await db
      .update(media)
      .set({
        sha256,
        path: relative,
        storedAt: sql`now()`,
        // A recording is now in line to be turned into words.
        ...(row.kind === "audio" ? { transcriptState: "waiting" as const } : {}),
      })
      .where(and(eq(media.id, row.id), isNull(media.storedAt)))
      .returning();
    if (claimed[0]) {
      if (row.kind === "audio") onRecordingStored?.();
      return { stored: true, byteSize: row.byteSize, sha256 };
    }

    // Another upload of the same file finished first. Same id means same path, so nothing is duplicated.
    const again = await db.select().from(media).where(eq(media.id, row.id));
    const winner = again[0];
    if (!winner?.sha256) throw new Error("file stored but its record is missing");
    return { stored: true, byteSize: winner.byteSize, sha256: winner.sha256 };
  } catch (error) {
    await rm(incoming, { force: true });
    if (error instanceof UploadProblem) throw error;
    // An upload cut off mid-way lands here. The phone still has its copy and will retry.
    if (received < row.byteSize && isAbort(error)) {
      throw new UploadProblem(400, `The file arrived incomplete: ${received} of ${row.byteSize} bytes.`);
    }
    throw error;
  }
}

function isAbort(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  return code === "ABORT_ERR" || code === "ECONNRESET" || code === "ERR_STREAM_PREMATURE_CLOSE";
}

export interface OpenedMedia {
  stream: ReadableStream<Uint8Array>;
  mimeType: string;
  /** Size of the whole file. */
  byteSize: number;
  /** The part being sent, when only a part was asked for. */
  range: { start: number; end: number } | null;
}

/**
 * Reads a "bytes=start-end" header. Players ask for parts of a recording to skip around in it.
 * Returns null for the whole file and "unsatisfiable" for a part that does not exist.
 */
export function parseRange(header: string | undefined, size: number): { start: number; end: number } | null | "unsatisfiable" {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || (match[1] === "" && match[2] === "")) return null;
  if (match[1] === "") {
    // "bytes=-500": the last 500 bytes.
    const length = Number(match[2]);
    if (length === 0 || size === 0) return "unsatisfiable";
    return { start: Math.max(0, size - length), end: size - 1 };
  }
  const start = Number(match[1]);
  const end = match[2] === "" ? size - 1 : Math.min(Number(match[2]), size - 1);
  if (start >= size || start > end) return "unsatisfiable";
  return { start, end };
}

/** Where a file is kept, or null when it is not here. */
export async function findMedia(db: Db, uploadsDir: string, ownerId: string, mediaId: string): Promise<{ file: string; mimeType: string; byteSize: number } | null> {
  const [row] = await db
    .select()
    .from(media)
    .where(and(eq(media.ownerId, ownerId), eq(media.id, mediaId)));
  if (!row?.path) return null;
  const root = resolve(uploadsDir);
  const file = resolve(root, row.path);
  if (!file.startsWith(root + sep)) return null;
  const info = await stat(file).catch(() => null);
  return info && { file, mimeType: row.mimeType, byteSize: info.size };
}

/** Opens a stored file for reading, or returns null when there is nothing to send. */
export async function openMedia(
  db: Db,
  uploadsDir: string,
  ownerId: string,
  mediaId: string,
  rangeHeader?: string,
): Promise<OpenedMedia | "unsatisfiable" | null> {
  const found = await findMedia(db, uploadsDir, ownerId, mediaId);
  if (!found) return null;
  const { file, mimeType, byteSize } = found;
  const range = parseRange(rangeHeader, byteSize);
  if (range === "unsatisfiable") return range;
  return { stream: Readable.toWeb(createReadStream(file, range ?? undefined)) as ReadableStream<Uint8Array>, mimeType, byteSize, range };
}
