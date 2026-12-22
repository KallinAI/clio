import { z } from "zod";

/**
 * Quick notes: something jotted on the phone to be expanded on later.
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

/** Largest single file the server accepts. */
export const MAX_UPLOAD_BYTES = 500 * 1024 * 1024;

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
});
export type AttachmentDeclaration = z.infer<typeof attachmentDeclaration>;

/** What the phone sends for one note. Sending it again changes nothing, or updates the text. */
export const noteUpload = z.strictObject({
  /** The moment it was captured, with offset, for example 2026-12-21T18:04:11.000-06:00. */
  capturedAt: z.iso.datetime({ offset: true }),
  /** Where the phone was, as a timezone name such as America/Chicago. */
  timezone: z.string().min(1).max(64),
  location: noteLocation.nullish(),
  text: z.string().max(20_000).nullish(),
  attachments: z.array(attachmentDeclaration).max(20).default([]),
});
export type NoteUpload = z.input<typeof noteUpload>;

export const noteChange = z
  .strictObject({
    status: z.enum(["inbox", "dismissed"]).optional(),
    text: z.string().max(20_000).nullable().optional(),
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
}

export interface NoteDTO {
  id: string;
  clientId: string;
  capturedAt: string;
  timezone: string;
  /** The date it was where the note was captured, as YYYY-MM-DD. */
  day: string;
  location: NoteLocation | null;
  text: string | null;
  /** Words recognized in the note's recordings so far, in order. Null when there are none yet. */
  transcript: string | null;
  status: NoteStatus;
  media: MediaDTO[];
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
