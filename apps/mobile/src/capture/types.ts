import type { AboutPhotos, MediaKind, NoteLocation } from "@forget-me-not/schema";

/** A file fresh from the camera, recorder or picker. It may sit in cache storage, which the system can clear. */
export interface CapturedFile {
  uri: string;
  kind: MediaKind;
  mimeType: string;
  durationMs?: number;
  /** What it is called where it comes from, if that is known. It says whether it is a picture of a screen, and goes nowhere. */
  name?: string | null;
}

export interface CaptureInput {
  /** Made up beforehand, so that saving again after a lost answer does not make a second note. */
  id?: string;
  text?: string;
  files?: CapturedFile[];
  location?: NoteLocation | null;
  /** The day it is about, when that is not today. */
  day?: string;
  /** The old photos it is about. Then it needs no words. */
  photos?: AboutPhotos;
  /** It was said that this becomes several notes if it is too much for one (`notesNeeded`). Without this, too much is turned down. */
  mayBecomeSeveral?: boolean;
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
  /** The day it is about: YYYY-MM-DD. */
  day: string;
  location: NoteLocation | null;
  text: string | null;
  photos: AboutPhotos | null;
  attachments: LocalAttachment[];
  /** True once the server has the note and every file. */
  synced: boolean;
  /** Why the last attempt to send it failed, in plain words. */
  problem: string | null;
}

export interface SyncOutcome {
  sent: number;
  waiting: number;
  /** Why something was not sent that may go another time: offline, logged out, or a fault of the server. */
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
  /** Notes of whoever is logged in that are still on the phone, newest first. Includes ones already sent, for a few days. */
  list(): Promise<LocalNote[]>;
  /** Sends whatever is waiting of theirs. Safe to call at any time; overlapping calls share one run. */
  sync(): Promise<SyncOutcome>;
  /** Says whose login this is. From then on the phone knows it by itself, also without a connection. */
  loggedInAs(account: string, token: string): Promise<void>;
  /** Unsent notes that nobody knows the owner of: saved while nobody was logged in, or by an app from before that was kept. */
  unclaimed(): Promise<LocalNote[]>;
  /** Makes some of those a part of the log of whoever is logged in, or does not show them to this one again. */
  claim(clientIds: readonly string[], isMine: boolean): Promise<void>;
  /** Takes a note off this phone for good, with its files. For one that the server will not have. */
  remove(clientId: string): Promise<void>;
  /** Calls back whenever the phone's notes change, or one got to the server. Returns a function that stops it. */
  subscribe(listener: () => void): () => void;
}
