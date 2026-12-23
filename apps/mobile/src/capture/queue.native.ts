import type { AboutPhotos, MediaUploadResult, NoteUpload } from "@clio/schema";
import * as Crypto from "expo-crypto";
import { Directory, File, Paths, UploadType } from "expo-file-system";
import * as SQLite from "expo-sqlite";
import { ApiError, api, UNREACHABLE, withTimeLimit } from "@/lib/api";
import { sessionHeaders } from "@/lib/auth";
import { dateOf, thisTimezone } from "@/lib/format";
import type { AttachmentState, CaptureInput, CaptureQueue, LocalAttachment, LocalNote, SyncOutcome } from "./types";

/**
 * The phone's own store of quick notes.
 *
 * Rules it keeps (PLAN.md, "Quick capture"):
 * - A note counts as saved only once its row is in the database and every file
 *   is out of cache storage, which the system may clear at any time.
 * - Nothing is sent twice: the phone makes up the ids and the server stores each id once.
 * - The phone deletes its copy of a file only after the server confirms it has the same file.
 */

const KEEP_SENT_NOTES_MS = 7 * 24 * 60 * 60 * 1000;
/** An upload is given up on, and sent again later, when nothing has moved for this long. */
const UPLOAD_QUIET_MS = 90_000;
/** Until the first sign of movement, a file gets this much time for every byte: about 20 KB a second. */
const UPLOAD_MS_PER_BYTE = 1 / 20;
/** After a try that could not reach the server, try again by itself: soon, then less often. */
const TRY_AGAIN_AFTER_MS = [15_000, 60_000, 5 * 60_000];
const LOGGED_OUT = "You are logged out. Log in and your notes will be sent.";

interface NoteRow {
  client_id: string;
  captured_at: string;
  timezone: string;
  lat: number | null;
  lng: number | null;
  accuracy_m: number | null;
  text: string | null;
  /** The day it is about, when that is not the day it was written. */
  day: string | null;
  /** The old photos it is about, as JSON. */
  photos: string | null;
  created_ms: number;
  revision: number;
  dirty: number;
  synced_ms: number | null;
  last_error: string | null;
}

interface AttachmentRow {
  client_id: string;
  note_client_id: string;
  kind: LocalAttachment["kind"];
  mime_type: string;
  file_name: string;
  source_uri: string | null;
  byte_size: number;
  sha256: string | null;
  duration_ms: number | null;
  position: number;
  state: AttachmentState;
}

const SCHEMA = `
pragma journal_mode = wal;
-- Wait for the disk on every commit: a note must survive the phone losing power right after "Saved".
pragma synchronous = full;
pragma foreign_keys = on;
create table if not exists notes (
  client_id text primary key,
  captured_at text not null,
  timezone text not null,
  lat real,
  lng real,
  accuracy_m real,
  text text,
  created_ms integer not null,
  revision integer not null default 0,
  dirty integer not null default 1,
  synced_ms integer,
  last_error text
);
create table if not exists attachments (
  client_id text primary key,
  note_client_id text not null references notes(client_id) on delete cascade,
  kind text not null,
  mime_type text not null,
  file_name text not null,
  source_uri text,
  byte_size integer not null default 0,
  sha256 text,
  duration_ms integer,
  position integer not null,
  state text not null
);
create index if not exists attachments_note_idx on attachments(note_client_id, position);
`;

let opening: Promise<SQLite.SQLiteDatabase> | null = null;

function database(): Promise<SQLite.SQLiteDatabase> {
  opening ??= (async () => {
    // Lives in the app's documents folder, so clearing the cache does not touch it.
    const db = await SQLite.openDatabaseAsync("capture.db");
    await db.execAsync(SCHEMA);
    // A phone that had the app before notes could be about another day, or about old photos.
    const columns = await db.getAllAsync<{ name: string }>("select name from pragma_table_info('notes')");
    for (const added of ["day", "photos"]) {
      if (!columns.some(({ name }) => name === added)) await db.execAsync(`alter table notes add column ${added} text`);
    }
    return db;
  })().catch((error) => {
    opening = null;
    throw error;
  });
  return opening;
}

/** Files wait here until the server has them. Documents storage, never cache. */
function captureFolder(): Directory {
  const folder = new Directory(Paths.document, "capture");
  if (!folder.exists) folder.create({ intermediates: true, idempotent: true });
  return folder;
}

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/heic": "heic",
  "image/webp": "webp",
  "image/heif": "heif",
  "image/gif": "gif",
  "audio/mp4": "m4a",
  "audio/m4a": "m4a",
  "audio/x-m4a": "m4a",
  "audio/mpeg": "mp3",
  "audio/ogg": "ogg",
  "audio/wav": "wav",
  "audio/3gpp": "3gp",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
};

function isInside(uri: string, folder: Directory): boolean {
  const base = folder.uri.endsWith("/") ? folder.uri : `${folder.uri}/`;
  return uri.startsWith(base);
}

const listeners = new Set<() => void>();
function changed() {
  for (const listener of listeners) listener();
}

/**
 * Moves one file from wherever it was captured into the capture folder and
 * records its size and checksum. Safe to run again after a crash at any point.
 */
async function stage(db: SQLite.SQLiteDatabase, row: AttachmentRow): Promise<void> {
  const kept = new File(captureFolder(), row.file_name);
  if (!kept.exists) {
    const source = row.source_uri ? new File(row.source_uri) : null;
    if (!source?.exists) {
      await db.runAsync("update attachments set state = 'lost', source_uri = null where client_id = ?", row.client_id);
      return;
    }
    // Cache files are ours to move. Anything else (a picture from the gallery) is copied and left alone.
    if (isInside(source.uri, Paths.cache)) await source.move(kept);
    else await source.copy(kept);
  }
  const size = kept.size;
  if (!size) {
    kept.delete();
    await db.runAsync("update attachments set state = 'lost', source_uri = null where client_id = ?", row.client_id);
    return;
  }
  const digest = (await kept.digest("SHA-256").catch(() => "")).toLowerCase();
  await db.runAsync(
    "update attachments set state = 'ready', source_uri = null, byte_size = ?, sha256 = ? where client_id = ? and state = 'staging'",
    size,
    /^[0-9a-f]{64}$/.test(digest) ? digest : null,
    row.client_id,
  );
}

/** Finishes any move that a crash interrupted. */
async function recover(db: SQLite.SQLiteDatabase): Promise<void> {
  const stuck = await db.getAllAsync<AttachmentRow>("select * from attachments where state = 'staging'");
  for (const row of stuck) await stage(db, row);
}

const photosOf = (note: NoteRow): AboutPhotos | null => (note.photos ? (JSON.parse(note.photos) as AboutPhotos) : null);

function toLocalNote(note: NoteRow, files: AttachmentRow[]): LocalNote {
  const folder = captureFolder();
  return {
    clientId: note.client_id,
    capturedAt: note.captured_at,
    timezone: note.timezone,
    day: note.day ?? dateOf(note.captured_at),
    location:
      note.lat !== null && note.lng !== null
        ? { lat: note.lat, lng: note.lng, ...(note.accuracy_m !== null ? { accuracyM: note.accuracy_m } : {}) }
        : null,
    text: note.text,
    photos: photosOf(note),
    attachments: files.map((file) => ({
      clientId: file.client_id,
      kind: file.kind,
      mimeType: file.mime_type,
      uri: file.state === "ready" || file.state === "staging" ? new File(folder, file.file_name).uri : null,
      byteSize: file.byte_size,
      durationMs: file.duration_ms,
      state: file.state,
    })),
    synced: note.synced_ms !== null && note.dirty === 0,
    problem: note.last_error,
  };
}

async function attachmentsOf(db: SQLite.SQLiteDatabase, noteClientId: string): Promise<AttachmentRow[]> {
  return db.getAllAsync<AttachmentRow>(
    "select * from attachments where note_client_id = ? order by position",
    noteClientId,
  );
}

async function save(input: CaptureInput): Promise<LocalNote> {
  const db = await database();
  const noteId = input.id ?? Crypto.randomUUID();
  const now = new Date();
  const timezone = thisTimezone();
  const text = input.text?.trim() ? input.text : null;
  const files = (input.files ?? []).map((file, position) => {
    const clientId = Crypto.randomUUID();
    return { ...file, clientId, position, fileName: `${clientId}.${EXTENSIONS[file.mimeType] ?? "bin"}` };
  });
  if (!text && files.length === 0 && !input.photos) throw new Error("There is nothing to save yet.");

  // 1. Write down what is being kept, including where each file currently is.
  await db.withExclusiveTransactionAsync(async (tx) => {
    await tx.runAsync(
      "insert into notes (client_id, captured_at, timezone, lat, lng, accuracy_m, text, day, photos, created_ms) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      noteId,
      now.toISOString(),
      timezone,
      input.location?.lat ?? null,
      input.location?.lng ?? null,
      input.location?.accuracyM ?? null,
      text,
      input.day ?? null,
      input.photos ? JSON.stringify(input.photos) : null,
      now.getTime(),
    );
    for (const file of files) {
      await tx.runAsync(
        "insert into attachments (client_id, note_client_id, kind, mime_type, file_name, source_uri, duration_ms, position, state) values (?, ?, ?, ?, ?, ?, ?, ?, 'staging')",
        file.clientId,
        noteId,
        file.kind,
        file.mimeType,
        file.fileName,
        file.uri,
        file.durationMs ?? null,
        file.position,
      );
    }
  });

  // 2. Move the files out of cache storage. Only after this is the note reported as saved.
  for (const row of await attachmentsOf(db, noteId)) await stage(db, row);

  const rows = await attachmentsOf(db, noteId);
  const note = await db.getFirstAsync<NoteRow>("select * from notes where client_id = ?", noteId);
  if (!note) throw new Error("The note could not be saved.");
  if (rows.some((row) => row.state === "lost")) {
    if (!text && rows.every((row) => row.state === "lost")) {
      // Nothing of this capture exists, so do not leave an empty note to be sent.
      await db.withExclusiveTransactionAsync(async (tx) => {
        await tx.runAsync("delete from attachments where note_client_id = ?", noteId);
        await tx.runAsync("delete from notes where client_id = ?", noteId);
      });
      changed();
      throw new Error("The file was lost before it could be kept. Please capture it again.");
    }
    changed();
    void sync();
    throw new Error("Saved, but one of the files was lost before it could be kept.");
  }
  changed();
  void sync();
  return toLocalNote(note, rows);
}

async function setText(clientId: string, text: string): Promise<void> {
  const db = await database();
  await db.runAsync(
    "update notes set text = ?, revision = revision + 1, dirty = 1 where client_id = ?",
    text.trim() ? text : null,
    clientId,
  );
  changed();
  void sync();
}

async function list(): Promise<LocalNote[]> {
  const db = await database();
  const noteRows = await db.getAllAsync<NoteRow>("select * from notes order by created_ms desc limit 200");
  const result: LocalNote[] = [];
  for (const note of noteRows) result.push(toLocalNote(note, await attachmentsOf(db, note.client_id)));
  return result;
}

/** True when the server's record of a file is the same file the phone holds. */
function confirms(remote: { byteSize: number; sha256: string | null }, local: AttachmentRow): boolean {
  if (remote.byteSize !== local.byte_size) return false;
  return !local.sha256 || !remote.sha256 || remote.sha256 === local.sha256;
}

async function markUploaded(db: SQLite.SQLiteDatabase, row: AttachmentRow): Promise<void> {
  await db.runAsync("update attachments set state = 'uploaded' where client_id = ?", row.client_id);
  const kept = new File(captureFolder(), row.file_name);
  if (kept.exists) kept.delete();
}

function parseAnswer(text: string): (Partial<MediaUploadResult> & { error?: string }) | null {
  try {
    return JSON.parse(text) as Partial<MediaUploadResult> & { error?: string };
  } catch {
    return null;
  }
}

async function uploadFile(row: AttachmentRow): Promise<MediaUploadResult> {
  const kept = new File(captureFolder(), row.file_name);
  const headers = { "Content-Type": row.mime_type, Accept: "application/json", ...(await sessionHeaders()) };
  // Sending the same file again is safe, so an upload that has stopped moving is dropped and retried later.
  const response = await withTimeLimit(UPLOAD_QUIET_MS + row.byte_size * UPLOAD_MS_PER_BYTE, async (signal, stillMoving) => {
    try {
      return await kept.upload(api.mediaUploadUrl(row.client_id), {
        httpMethod: "PUT",
        uploadType: UploadType.BINARY_CONTENT,
        headers,
        signal,
        onProgress: () => stillMoving(UPLOAD_QUIET_MS),
      });
    } catch {
      throw new ApiError(0, UNREACHABLE);
    }
  });
  const body = parseAnswer(response.body);
  if (response.status !== 200 || !body?.stored || typeof body.byteSize !== "number" || typeof body.sha256 !== "string") {
    throw new ApiError(response.status, body?.error ?? `The server answered ${response.status}`);
  }
  return { stored: true, byteSize: body.byteSize, sha256: body.sha256 };
}

async function sendNote(db: SQLite.SQLiteDatabase, note: NoteRow): Promise<void> {
  const files = (await attachmentsOf(db, note.client_id)).filter((file) => file.state !== "lost");
  const photos = photosOf(note);
  const upload: NoteUpload = {
    capturedAt: note.captured_at,
    timezone: note.timezone,
    location:
      note.lat !== null && note.lng !== null
        ? { lat: note.lat, lng: note.lng, ...(note.accuracy_m !== null ? { accuracyM: note.accuracy_m } : {}) }
        : null,
    text: note.text,
    ...(note.day ? { day: note.day } : {}),
    ...(photos ? { photos } : {}),
    attachments: files
      .filter((file) => file.state !== "staging")
      .map((file) => ({
        clientId: file.client_id,
        kind: file.kind,
        mimeType: file.mime_type,
        byteSize: file.byte_size,
        ...(file.sha256 ? { sha256: file.sha256 } : {}),
        ...(file.duration_ms !== null ? { durationMs: file.duration_ms } : {}),
      })),
  };

  const { note: stored } = await api.putNote(note.client_id, upload);
  const onServer = new Map(stored.media.map((file) => [file.clientId, file]));

  for (const file of files) {
    if (file.state !== "ready") continue;
    const remote = onServer.get(file.client_id);
    // An earlier attempt may have reached the server without the phone hearing back.
    if (remote?.stored && confirms(remote, file)) {
      await markUploaded(db, file);
      continue;
    }
    if (!new File(captureFolder(), file.file_name).exists) {
      await db.runAsync("update attachments set state = 'lost' where client_id = ?", file.client_id);
      continue;
    }
    const result = await uploadFile(file);
    if (!confirms(result, file)) throw new ApiError(409, "The server's copy of a file does not match. It will be sent again.");
    await markUploaded(db, file);
  }

  const unfinished = await db.getFirstAsync<{ n: number }>(
    "select count(*) as n from attachments where note_client_id = ? and state in ('staging', 'ready')",
    note.client_id,
  );
  if ((unfinished?.n ?? 0) > 0) return;
  // Only clear the flag if the words were not edited while this was running.
  await db.runAsync(
    "update notes set dirty = 0, synced_ms = ?, last_error = null where client_id = ? and revision = ?",
    Date.now(),
    note.client_id,
    note.revision,
  );
}

async function waitingCount(db: SQLite.SQLiteDatabase): Promise<number> {
  const row = await db.getFirstAsync<{ n: number }>(
    "select count(*) as n from notes where dirty = 1 or client_id in (select note_client_id from attachments where state in ('staging', 'ready'))",
  );
  return row?.n ?? 0;
}

async function runSync(): Promise<SyncOutcome> {
  const db = await database();
  await recover(db);
  const waiting = await db.getAllAsync<NoteRow>(
    "select * from notes where dirty = 1 or client_id in (select note_client_id from attachments where state in ('staging', 'ready')) order by created_ms",
  );
  let sent = 0;
  let stoppedBecause: string | null = null;

  for (const note of waiting) {
    try {
      await sendNote(db, note);
      sent += 1;
    } catch (error) {
      const status = error instanceof ApiError ? error.status : -1;
      const message = status === 401 ? LOGGED_OUT : error instanceof Error ? error.message : String(error);
      await db.runAsync("update notes set last_error = ? where client_id = ?", message, note.client_id);
      // Offline, logged out or a server fault affects every note, so stop and try later.
      // A refusal of this one note (4xx) does not hold up the others.
      if (status <= 0 || status === 401 || status >= 500) {
        stoppedBecause = message;
        break;
      }
    }
  }

  // Forget notes the server has had for a while. Their files are already gone.
  await db.runAsync(
    "delete from notes where dirty = 0 and synced_ms is not null and synced_ms < ? and client_id not in (select note_client_id from attachments where state in ('staging', 'ready'))",
    Date.now() - KEEP_SENT_NOTES_MS,
  );
  changed();
  return { sent, waiting: await waitingCount(db), stoppedBecause };
}

let running: Promise<SyncOutcome> | null = null;
let again = false;
let failedTries = 0;
let tryAgain: ReturnType<typeof setTimeout> | null = null;

/**
 * Nothing else may come along to start the next try (the app is open, the connection
 * is back, nothing new is saved), so a try that could not get through books the next one.
 */
function planNextTry(outcome: SyncOutcome): void {
  if (tryAgain) clearTimeout(tryAgain);
  tryAgain = null;
  if (!outcome.stoppedBecause || outcome.stoppedBecause === LOGGED_OUT || outcome.waiting === 0) {
    failedTries = 0;
    return;
  }
  const wait = TRY_AGAIN_AFTER_MS[Math.min(failedTries, TRY_AGAIN_AFTER_MS.length - 1)];
  failedTries += 1;
  tryAgain = setTimeout(() => {
    tryAgain = null;
    void sync().catch(() => undefined);
  }, wait);
}

function sync(): Promise<SyncOutcome> {
  if (running) {
    // Something new was saved mid-run; go round once more when this run ends.
    again = true;
    return running;
  }
  running = (async () => {
    let outcome = await runSync();
    while (again && !outcome.stoppedBecause) {
      again = false;
      outcome = await runSync();
    }
    again = false;
    planNextTry(outcome);
    return outcome;
  })().finally(() => {
    running = null;
  });
  return running;
}

export const queue: CaptureQueue = {
  worksOffline: true,
  save,
  setText,
  list,
  sync,
  subscribe(listener) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
