import { z } from "zod";
import { isDay } from "./dates.ts";
import { aboutPhotos } from "./photoGroups.ts";

/**
 * Notes: what you type, say or photograph. Each is an entry from the moment it
 * arrives, and the assistant fills in the rest.
 * The phone makes up the ids, so the same note or file can be sent again
 * after a failed sync without ever being stored twice.
 */

export const NOTE_STATUSES = ["inbox", "used", "dismissed"] as const;
export type NoteStatus = (typeof NOTE_STATUSES)[number];
export const noteStatus = z.enum(NOTE_STATUSES);

export const MEDIA_KINDS = ["photo", "video", "audio"] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];
export const mediaKind = z.enum(MEDIA_KINDS);

/**
 * Where a recording stands on being turned into words.
 * none: not a recording. waiting: not done yet. done: see `transcript`. failed: the server gave up on it.
 */
export const TRANSCRIPT_STATES = ["none", "waiting", "done", "failed"] as const;
export type TranscriptState = (typeof TRANSCRIPT_STATES)[number];

/**
 * Where a note stands on being filled in by the assistant. waiting: not read
 * yet. done: it was. failed: the assistant could not make anything of it. off:
 * you wanted just your own words, so it is left alone.
 */
export const READ_STATES = ["waiting", "done", "failed", "off"] as const;
export type ReadState = (typeof READ_STATES)[number];

/** Largest single file the server accepts. */
export const MAX_UPLOAD_BYTES = 500 * 1024 * 1024;
/** As many words and files as one note can hold. What is more than that becomes several notes: see noteParts.ts. */
export const MAX_NOTE_CHARS = 20_000;
export const MAX_NOTE_FILES = 20;

export const noteLocation = z.strictObject({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  /** Radius of uncertainty in metres, when the phone reports one. */
  accuracyM: z.number().nonnegative().optional(),
});
export type NoteLocation = z.infer<typeof noteLocation>;

/** A file that belongs to a note. Declared with the note, uploaded separately. */
export const attachmentDeclaration = z.strictObject({
  clientId: z.uuid(),
  kind: mediaKind,
  mimeType: z.string().regex(/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i, "must look like image/jpeg"),
  byteSize: z.number().int().positive().max(MAX_UPLOAD_BYTES),
  /** Lowercase hex. When given, the server refuses a file that does not match. */
  sha256: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
  durationMs: z.number().int().nonnegative().optional(),
  /** A picture of a screen, going by the file's name on the phone (`isScreenshotName`). The name itself stays there. */
  screenshot: z.boolean().optional(),
});
export type AttachmentDeclaration = z.infer<typeof attachmentDeclaration>;

/** What you wrote. Other apps sometimes hand over a character that no database can keep. It says nothing, so it is left out rather than the note turned down. */
const noteText = z.string().max(MAX_NOTE_CHARS).transform((text) => text.replaceAll("\u0000", ""));

/** What the phone sends for one note. Sending it again changes nothing, or updates the text. */
export const noteUpload = z.strictObject({
  /** The moment it was captured, with offset, for example 2026-12-21T18:04:11.000-06:00. */
  capturedAt: z.iso.datetime({ offset: true }),
  /** Where the phone was, as a timezone name such as America/Chicago. */
  timezone: z.string().min(1).max(64),
  location: noteLocation.nullish(),
  text: noteText.nullish(),
  /** The day it is about, when that is not the day it was written. */
  day: z.string().refine(isDay, "Expected a date like 2026-12-21").optional(),
  /** The group of old photos it is about. */
  photos: aboutPhotos.optional(),
  attachments: z.array(attachmentDeclaration).max(MAX_NOTE_FILES).default([]),
});
export type NoteUpload = z.input<typeof noteUpload>;

export const noteChange = z
  .strictObject({
    status: z.enum(["inbox", "dismissed"]).optional(),
    text: noteText.nullable().optional(),
  })
  .refine((change) => change.status !== undefined || change.text !== undefined, "Nothing to change");
export type NoteChange = z.infer<typeof noteChange>;

export interface MediaDTO {
  id: string;
  clientId: string;
  kind: MediaKind;
  mimeType: string;
  byteSize: number;
  durationMs: number | null;
  /** False while the note has arrived but this file has not. */
  stored: boolean;
  /** Checksum of the stored file, lowercase hex. Null until it is stored. */
  sha256: string | null;
  transcriptState: TranscriptState;
  /** Words recognized in a recording. Null until done, and when nothing was said. */
  transcript: string | null;
  /** When it was taken, for a photo or video that is in Immich too. Null for all others: only when it was added is known. */
  takenAt: string | null;
  /** A picture of a screen, as far as anything tells. Like all of those it says nothing about when it was, and is on no shared page. */
  screenshot?: true;
}

export interface NoteDTO {
  id: string;
  clientId: string;
  capturedAt: string;
  timezone: string;
  /** The day it is about, as YYYY-MM-DD: the date it was where it was captured, unless it was written for another. */
  day: string;
  location: NoteLocation | null;
  text: string | null;
  /** Words recognized in the note's recordings so far, in order. Null when there are none yet. */
  transcript: string | null;
  status: NoteStatus;
  reading: ReadState;
  media: MediaDTO[];
  /** With an entry: how many others came of the same note. Left out when there are none. */
  otherEntries?: number;
}

/** What has not been filled in yet, and what is in the way when that is for more than a moment. */
export interface HeldUpDTO {
  /** How many of your notes wait for the assistant to read them. */
  waiting: number;
  /** What is wrong and what to do about it, in plain words. Null while they are read one after the other. */
  problem: string | null;
}

/** The server's answer to a note upload. */
export interface NoteUploadResult {
  note: NoteDTO;
  /** False when the server already had this note. */
  created: boolean;
}

/** The server's answer to a file upload. The phone may delete its copy only when these match its file. */
export interface MediaUploadResult {
  stored: true;
  byteSize: number;
  sha256: string;
}
