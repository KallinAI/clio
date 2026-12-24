import { type AboutPhotos, isScreenshotName, type MediaUploadResult, type NoteUpload, textInParts } from "@forget-me-not/schema";
import * as Crypto from "expo-crypto";
import { Directory, File, Paths, UploadType } from "expo-file-system";
import * as SQLite from "expo-sqlite";
import { ApiError, api, UNREACHABLE, withTimeLimit } from "@/lib/api";
import { sessionHeaders } from "@/lib/auth";
import { dateOf, thisTimezone } from "@/lib/format";
import type { AttachmentState, CaptureInput, CapturedFile, CaptureQueue, LocalAttachment, LocalNote, SyncOutcome } from "./types";

/**
 * The phone's own store of quick notes.
 *
 * Rules it keeps (PLAN.md, "Quick capture"):
 * - A note counts as saved only once its row is in the database and every file
 *   is out of cache storage, which the system may clear at any time.
 * - Nothing is sent twice: the phone makes up the ids and the server stores each id once.
 * - The phone deletes its copy of a file only after the server confirms it has the same file.
 * - A note belongs to whoever was logged in when it was saved, and is sent and
 *   shown with their login only. One that nobody can be sure about is asked about.
 */

const KEEP_SENT_NOTES_MS = 7 * 24 * 60 * 60 * 1000;
/** An upload is given up on, and sent again later, when nothing has moved for this long. */
const UPLOAD_QUIET_MS = 90_000;
/** Until the first sign of movement, a file gets this much time for every byte: about 20 KB a second. */
const UPLOAD_MS_PER_BYTE = 1 / 20;
/** After a try that could not reach the server, try again by itself: soon, then less often. */
const TRY_AGAIN_AFTER_MS = [15_000, 60_000, 5 * 60_000];
const LOGGED_OUT = "You are logged out. Log in and your notes will be sent.";
/**
 * What one note can hold: MAX_NOTE_CHARS, MAX_NOTE_FILES and MAX_UPLOAD_BYTES in the schema.
 * They stand here too, so that this file hangs on little else, and a test holds both equal.
 */
export const ONE_NOTE = { characters: 20_000, files: 20, fileBytes: 500 * 1024 * 1024 };
/** What the server takes for the type of a file. Some apps hand over things like "image/*". */
const MIME_TYPE = /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i;
const USUAL_TYPE: Record<LocalAttachment["kind"], string> = { photo: "image/jpeg", video: "video/mp4", audio: "audio/mp4" };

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
  /** The account it belongs to, or which login it was saved with until that is known (`loginOf`). Null when nobody was logged in, and for one from before this was kept. */
  owner: string | null;
  /** The accounts that said it is not theirs, each with a space behind it. */
  declined: string | null;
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
  /** 1 for a picture of a screen. Null for one from before that was kept. */
  screenshot: number | null;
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
create table if not exists logins (
  login text primary key,
  account text not null
);
`;

let opening: Promise<SQLite.SQLiteDatabase> | null = null;

function database(): Promise<SQLite.SQLiteDatabase> {
  opening ??= (async () => {
    // Lives in the app's documents folder, so clearing the cache does not touch it.
    const db = await SQLite.openDatabaseAsync("capture.db");
    await db.execAsync(SCHEMA);
    // A phone that had the app before notes could be about another day or old photos, or said whose they are.
    const columns = await db.getAllAsync<{ name: string }>("select name from pragma_table_info('notes')");
    for (const added of ["day", "photos", "owner", "declined"]) {
      if (!columns.some(({ name }) => name === added)) await db.execAsync(`alter table notes add column ${added} text`);
    }
    const ofFiles = await db.getAllAsync<{ name: string }>("select name from pragma_table_info('attachments')");
    if (!ofFiles.some(({ name }) => name === "screenshot")) await db.execAsync("alter table attachments add column screenshot integer");
    return db;
  })().catch((error) => {
    opening = null;
    throw error;
  });
  return opening;
}

/** Tells one login from another. The session itself stays in the phone's secure storage, so this is only a mark of it. */
function loginOf(token: string): string {
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (let at = 0; at < token.length; at += 1) {
    const code = token.charCodeAt(at);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  return `login ${(a >>> 0).toString(16)}${(b >>> 0).toString(16)}`;
}

interface Login {
  /** Sent with everything of one run. Whoever logs in while it is under way gets nothing of it. */
  headers: Record<string, string>;
  login: string;
  /** What their notes are marked with: the account, or this login while the phone does not know whose it is. */
  owner: string;
}

/** Who is logged in on this phone right now. Null for nobody. */
async function whoIsHere(db: SQLite.SQLiteDatabase): Promise<Login | null> {
  const headers = await sessionHeaders();
  const [, token] = /session_token=([^;.]+)/.exec(headers.Cookie ?? "") ?? [];
  if (!token) return null;
  const login = loginOf(token);
  const known = await db.getFirstAsync<{ account: string }>("select account from logins where login = ?", login);
  if (!known) return { headers, login, owner: login };
  // The server turns a note down when this is not who the login belongs to.
  return { headers: { ...headers, "Log-Account": known.account }, login, owner: known.account };
}

async function loggedInAs(account: string, token: string): Promise<void> {
  const db = await database();
  const login = loginOf(token);
  await db.runAsync("insert into logins (login, account) values (?, ?) on conflict (login) do nothing", login, account);
  await db.runAsync("update notes set owner = ? where owner = ?", account, login);
  changed();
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

/** What the server can keep of some words. There is one character it cannot, which other apps sometimes hand over. */
const wordsOf = (text: string | undefined): string | null => (text?.trim() ? text.replaceAll("\u0000", "") : null);

/** Turns down what the server would, before anything is reported as saved. */
function mustFit(text: string | null, files: readonly CapturedFile[], mayBecomeSeveral: boolean): void {
  if (!mayBecomeSeveral && ((text?.length ?? 0) > ONE_NOTE.characters || files.length > ONE_NOTE.files)) {
    throw new Error(`That is more than one note can hold: ${ONE_NOTE.characters.toLocaleString("en-US")} characters and ${ONE_NOTE.files} files.`);
  }
  if (files.some(({ uri }) => (new File(uri).size ?? 0) > ONE_NOTE.fileBytes)) {
    throw new Error(`${files.length === 1 ? "This file" : "One of these files"} is larger than 500 MB, the most there can be in one.`);
  }
}

async function save(input: CaptureInput): Promise<LocalNote> {
  const db = await database();
  const noteId = input.id ?? Crypto.randomUUID();
  const now = new Date();
  const timezone = thisTimezone();
  const text = wordsOf(input.text);
  mustFit(text, input.files ?? [], input.mayBecomeSeveral ?? false);
  const files = (input.files ?? []).map((file, position) => {
    const clientId = Crypto.randomUUID();
    const mimeType = MIME_TYPE.test(file.mimeType) ? file.mimeType : USUAL_TYPE[file.kind];
    return { ...file, mimeType, clientId, position, fileName: `${clientId}.${EXTENSIONS[mimeType] ?? "bin"}` };
  });
  if (!text && files.length === 0 && !input.photos) throw new Error("There is nothing to save yet.");
  // Not knowing whose it is must not keep it from being saved. Then it is asked about later.
  const owner = (await whoIsHere(db).catch(() => null))?.owner ?? null;

  // 1. Write down what is being kept, including where each file currently is.
  await db.withExclusiveTransactionAsync(async (tx) => {
    await tx.runAsync(
      "insert into notes (client_id, captured_at, timezone, lat, lng, accuracy_m, text, day, photos, owner, created_ms) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      noteId,
      now.toISOString(),
      timezone,
      input.location?.lat ?? null,
      input.location?.lng ?? null,
      input.location?.accuracyM ?? null,
      text,
      input.day ?? null,
      input.photos ? JSON.stringify(input.photos) : null,
      owner,
      now.getTime(),
    );
    for (const file of files) {
      await tx.runAsync(
        "insert into attachments (client_id, note_client_id, kind, mime_type, file_name, source_uri, duration_ms, position, screenshot, state) values (?, ?, ?, ?, ?, ?, ?, ?, ?, 'staging')",
        file.clientId,
        noteId,
        file.kind,
        file.mimeType,
        file.fileName,
        file.uri,
        file.durationMs ?? null,
        file.position,
        file.kind === "photo" && isScreenshotName(file.name ?? "") ? 1 : 0,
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
    wordsOf(text),
    clientId,
  );
  changed();
  void sync();
}

async function toLocalNotes(db: SQLite.SQLiteDatabase, notes: readonly NoteRow[]): Promise<LocalNote[]> {
  const result: LocalNote[] = [];
  for (const note of notes) result.push(toLocalNote(note, await attachmentsOf(db, note.client_id)));
  return result;
}

async function list(): Promise<LocalNote[]> {
  const db = await database();
  const here = await whoIsHere(db);
  if (!here) return [];
  return toLocalNotes(db, await db.getAllAsync<NoteRow>("select * from notes where owner = ? order by created_ms desc limit 200", here.owner));
}

/** Still to be sent, words or files. */
const IS_WAITING = "(dirty = 1 or client_id in (select note_client_id from attachments where state in ('staging', 'ready')))";
/** Of nobody the phone knows. Takes the login that is here, whose own notes are not among them. */
const IS_NOBODYS = "(owner is null or (owner like 'login %' and owner <> ?))";

async function unclaimed(): Promise<LocalNote[]> {
  const db = await database();
  const here = await whoIsHere(db);
  if (!here) return [];
  return toLocalNotes(
    db,
    await db.getAllAsync<NoteRow>(
      `select * from notes where ${IS_NOBODYS} and ${IS_WAITING} and instr(coalesce(declined, ''), ?) = 0 order by created_ms desc limit 200`,
      here.login,
      `${here.owner} `,
    ),
  );
}

async function claim(clientIds: readonly string[], isMine: boolean): Promise<void> {
  const db = await database();
  const here = await whoIsHere(db);
  if (!here) throw new Error("You are logged out. Log in first.");
  await db.withExclusiveTransactionAsync(async (tx) => {
    for (const clientId of clientIds) {
      if (isMine) await tx.runAsync(`update notes set owner = ?, last_error = null where client_id = ? and ${IS_NOBODYS}`, here.owner, clientId, here.login);
      else await tx.runAsync("update notes set declined = coalesce(declined, '') || ? where client_id = ?", `${here.owner} `, clientId);
    }
  });
  changed();
  if (isMine) void sync();
}

async function remove(clientId: string): Promise<void> {
  const db = await database();
  const files = await attachmentsOf(db, clientId);
  await db.withExclusiveTransactionAsync(async (tx) => {
    await tx.runAsync("delete from attachments where note_client_id = ?", clientId);
    await tx.runAsync("delete from notes where client_id = ?", clientId);
  });
  for (const { file_name } of files) {
    const kept = new File(captureFolder(), file_name);
    if (kept.exists) kept.delete();
  }
  changed();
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

async function uploadFile(row: AttachmentRow, { headers: theirs }: Login): Promise<MediaUploadResult> {
  const kept = new File(captureFolder(), row.file_name);
  const headers = { "Content-Type": row.mime_type, Accept: "application/json", ...theirs };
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

async function sendNote(db: SQLite.SQLiteDatabase, note: NoteRow, here: Login): Promise<void> {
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
        mimeType: MIME_TYPE.test(file.mime_type) ? file.mime_type : USUAL_TYPE[file.kind],
        byteSize: file.byte_size,
        ...(file.sha256 ? { sha256: file.sha256 } : {}),
        ...(file.duration_ms !== null ? { durationMs: file.duration_ms } : {}),
        ...(file.screenshot === 1 ? { screenshot: true } : {}),
      })),
  };

  const { note: stored } = await api.putNote(note.client_id, upload, here.headers);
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
    const result = await uploadFile(file, here);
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

const waitingOf = (db: SQLite.SQLiteDatabase, { owner }: Login): Promise<NoteRow[]> =>
  db.getAllAsync<NoteRow>(`select * from notes where owner = ? and ${IS_WAITING} order by created_ms, rowid`, owner);

/**
 * Makes several notes of one that holds more than the server takes. The first
 * keeps its id. Each word and file is on one of them. An app from before saved
 * such notes as they were, and they were turned down each time.
 */
async function part(db: SQLite.SQLiteDatabase, note: NoteRow): Promise<boolean> {
  const files = (await attachmentsOf(db, note.client_id)).filter(({ state }) => state !== "lost");
  const isLong = (note.text?.length ?? 0) > ONE_NOTE.characters;
  if (!isLong && files.length <= ONE_NOTE.files) return false;
  const texts = isLong ? textInParts(note.text ?? "") : [note.text];
  const count = Math.max(texts.length, Math.ceil(files.length / ONE_NOTE.files));
  await db.withExclusiveTransactionAsync(async (tx) => {
    await tx.runAsync("update notes set text = ?, revision = revision + 1, dirty = 1, last_error = null where client_id = ?", texts[0] ?? null, note.client_id);
    for (let at = 1; at < count; at += 1) {
      const id = Crypto.randomUUID();
      // Only the first is about the old photos it was written for. The others are of the same day.
      await tx.runAsync(
        `insert into notes (client_id, captured_at, timezone, lat, lng, accuracy_m, text, day, owner, created_ms)
         select ?, ?, timezone, lat, lng, accuracy_m, ?, day, owner, created_ms + ? from notes where client_id = ?`,
        id,
        new Date(Date.parse(note.captured_at) + at).toISOString(),
        texts[at] ?? null,
        at,
        note.client_id,
      );
      for (const { client_id } of files.slice(at * ONE_NOTE.files, (at + 1) * ONE_NOTE.files)) {
        await tx.runAsync("update attachments set note_client_id = ? where client_id = ?", id, client_id);
      }
    }
  });
  return true;
}

async function runSync(): Promise<SyncOutcome> {
  const db = await database();
  await recover(db);
  const here = await whoIsHere(db);
  if (!here) {
    const left = await db.getFirstAsync<{ n: number }>(`select count(*) as n from notes where ${IS_WAITING}`);
    return { sent: 0, waiting: left?.n ?? 0, stoppedBecause: left?.n ? LOGGED_OUT : null };
  }
  let sent = 0;
  let stoppedBecause: string | null = null;
  /** How many in a row could not be sent for a reason that may be the same for all. */
  let inARow = 0;

  for (const note of await waitingOf(db, here)) await part(db, note);
  for (const note of await waitingOf(db, here)) {
    try {
      await sendNote(db, note, here);
      sent += 1;
      inARow = 0;
    } catch (error) {
      const status = error instanceof ApiError ? error.status : -1;
      const message = status === 401 ? LOGGED_OUT : error instanceof Error ? error.message : String(error);
      await db.runAsync("update notes set last_error = ? where client_id = ?", message, note.client_id);
      // A refusal of this one note does not hold up the others.
      if (status > 0 && status < 500 && status !== 401) continue;
      // Offline, logged out or a server fault mostly affects every note, so stop and try later. It can
      // be this one all the same, a long video on a bad connection or something the server trips over,
      // and that must not keep the others waiting for good. So the next one is tried too.
      stoppedBecause = message;
      inARow += 1;
      if (status === 401 || inARow > 1) break;
    }
  }

  // Forget notes the server has had for a while. Their files are already gone.
  await db.runAsync(
    "delete from notes where dirty = 0 and synced_ms is not null and synced_ms < ? and client_id not in (select note_client_id from attachments where state in ('staging', 'ready'))",
    Date.now() - KEEP_SENT_NOTES_MS,
  );
  changed();
  return { sent, waiting: (await waitingOf(db, here)).length, stoppedBecause };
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
    // Something new was saved mid-run, or somebody else logged in; go round once more when this run ends.
    again = true;
    return running;
  }
  running = (async () => {
    let outcome = await runSync();
    while (again && (!outcome.stoppedBecause || outcome.stoppedBecause === LOGGED_OUT)) {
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
  loggedInAs,
  unclaimed,
  claim,
  remove,
  subscribe(listener) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
