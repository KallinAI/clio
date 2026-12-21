import type { MediaKind, NoteLocation } from "@clio/schema";

/** A file fresh from the camera, recorder or picker. It may sit in cache storage, which the system can clear. */
export interface CapturedFile {
  uri: string;
  kind: MediaKind;
  mimeType: string;
  durationMs?: number;
}

export interface CaptureInput {
  text?: string;
  files?: CapturedFile[];
  location?: NoteLocation | null;
}

/** Where one attached file stands on its way to the server. */
export type AttachmentState =
  /** Being moved out of cache storage. */
  | "staging"
  /** Safe on the phone, waiting to upload. */
  | "ready"
  /** The server confirmed it has the file. The phone's copy is gone. */
  | "uploaded"
  /** The file disappeared before it could be kept. */
  | "lost";

export interface LocalAttachment {
  clientId: string;
  kind: MediaKind;
  mimeType: string;
  /** Where the phone's copy is, while it still has one. */
  uri: string | null;
  byteSize: number;
  durationMs: number | null;
  state: AttachmentState;
}

/** A note as the phone knows it. */
export interface LocalNote {
  clientId: string;
  capturedAt: string;
  timezone: string;
  location: NoteLocation | null;
  text: string | null;
  attachments: LocalAttachment[];
  /** True once the server has the note and every file. */
  synced: boolean;
  /** Why the last attempt to send it failed, in plain words. */
  problem: string | null;
}

export interface SyncOutcome {
  sent: number;
  waiting: number;
  /** Set when sending stopped early: offline, logged out, or the server refused. */
  stoppedBecause: string | null;
}

export interface CaptureQueue {
  /** False in the browser, which has no storage of its own and saves straight to the server. */
  readonly worksOffline: boolean;
  /**
   * Keeps a note and its files. Resolves only once everything is in storage
   * that survives the app closing and the cache being cleared.
   */
  save(input: CaptureInput): Promise<LocalNote>;
  /** Changes the words of a note already saved, for example a caption added after a photo. */
  setText(clientId: string, text: string): Promise<void>;
  /** Notes still on the phone, newest first. Includes ones already sent, for a few days. */
  list(): Promise<LocalNote[]>;
  /** Sends whatever is waiting. Safe to call at any time; overlapping calls share one run. */
  sync(): Promise<SyncOutcome>;
  /** Calls back whenever the phone's notes change. Returns a function that stops it. */
  subscribe(listener: () => void): () => void;
}
