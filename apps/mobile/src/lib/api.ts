import type {
  AnswerDTO,
  AskRequest,
  ConnectionsDTO,
  DayChange,
  DayDTO,
  DayEventsDTO,
  DayPhotosDTO,
  DaySummaryDTO,
  EntryDTO,
  EntrySave,
  FoundWork,
  ImportBatchDTO,
  ImportReport,
  ImportRequest,
  ImportUndoneDTO,
  KnownNotesDTO,
  ListDTO,
  ListItemAdd,
  ListItemChange,
  ListPageDTO,
  ListSave,
  LogDTO,
  LogFiltersDTO,
  LogQuery,
  LookupHit,
  NoteChange,
  NoteDTO,
  NoteUpload,
  NoteUploadResult,
  OldNote,
  OpenDaysDTO,
  PhotoPersonChange,
  QuestionAnswer,
  ReadNote,
  SameNameProblem,
  SuggestStart,
  ThingChange,
  ThingDTO,
  ThingPageDTO,
  WorkMedium,
} from "@clio/schema";
import { Platform } from "react-native";
import { sessionHeaders } from "./auth";
import { API_URL } from "./config";

export class ApiError extends Error {
  readonly status: number;
  /** Set when a save was held back because a new name is already in the log. */
  readonly sameName?: SameNameProblem["sameName"];
  constructor(status: number, message: string, sameName?: SameNameProblem["sameName"]) {
    super(message);
    this.status = status;
    this.sameName = sameName;
  }
}

export const UNREACHABLE = "Could not reach the server. Check your connection and try again.";

/** The longest an ordinary request may take. */
const ANSWER_WITHIN_MS = 30_000;

/** A question may have to wait for a day the assistant is still reading. */
const QUESTION_WITHIN_MS = 60_000;

/** A public catalog can be slow, and may be asked twice. */
const LOOKUP_WITHIN_MS = 45_000;

/** The first one waits until the model is loaded, and all of them for a day the assistant is still reading. */
const OLD_NOTE_WITHIN_MS = 90_000;

/** A file of old records can be large, and takes its time to send. */
const IMPORT_WITHIN_MS = 180_000;

/** Browsers finish a request for a closed page only up to 64 KB. This many letters stay under that in any script. */
const OUTLIVES_THE_PAGE = 15_000;

/**
 * Runs one request with a time limit. When the time is up the request is cancelled and
 * reported as unreachable, whatever the phone's network code does or fails to do about it.
 * Without this, a request that never ends (seen on the phone when one starts just as the
 * connection changes) holds up every note waiting behind it until the app is restarted.
 * `stillMoving` starts the wait over, for an upload that is slow but getting somewhere.
 */
export function withTimeLimit<T>(
  ms: number,
  work: (signal: AbortSignal, stillMoving: (ms: number) => void) => Promise<T>,
): Promise<T> {
  const giveUp = new AbortController();
  return new Promise<T>((resolve, reject) => {
    const timeIsUp = () => {
      reject(new ApiError(0, UNREACHABLE));
      giveUp.abort();
    };
    let timer = setTimeout(timeIsUp, ms);
    const stillMoving = (more: number) => {
      clearTimeout(timer);
      timer = setTimeout(timeIsUp, more);
    };
    work(giveUp.signal, stillMoving)
      .then(resolve, reject)
      .finally(() => clearTimeout(timer));
  });
}

/**
 * `outlive` lets the browser finish sending after the page is closed or left. Browsers allow
 * that only for small requests, so it is for the last words typed, not for files.
 */
function request<T>(method: string, path: string, body?: unknown, { outlive = false, within = ANSWER_WITHIN_MS } = {}): Promise<T> {
  return withTimeLimit(within, async (signal) => {
    let response: Response;
    try {
      response = await fetch(`${API_URL}${path}`, {
        method,
        headers: {
          Accept: "application/json",
          ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
          ...(await sessionHeaders()),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        // The browser sends its cookie itself; the phone sends the stored one as a header.
        credentials: Platform.OS === "web" ? "include" : "omit",
        ...(outlive ? { keepalive: true } : {}),
        signal,
      });
    } catch {
      throw new ApiError(0, UNREACHABLE);
    }
    if (!response.ok) {
      const problem = (await response.json().catch(() => null)) as Partial<SameNameProblem> | null;
      throw new ApiError(response.status, problem?.error ?? `The server answered ${response.status}`, problem?.sameName);
    }
    return (await response.json()) as T;
  });
}

export const api = {
  things: () => request<ThingDTO[]>("GET", "/api/things"),
  /** One person, place, dish or work, with its history. */
  thing: (id: string) => request<ThingPageDTO>("GET", `/api/things/${id}`),
  /** Corrects its name, what else it goes by, its facts and its tags. All of it is replaced. */
  changeThing: (id: string, change: ThingChange) => request<ThingPageDTO>("PUT", `/api/things/${id}`, change),
  lists: () => request<ListDTO[]>("GET", "/api/lists"),
  list: (id: string) => request<ListPageDTO>("GET", `/api/lists/${id}`),
  /** Everything about lists is safe to repeat: the app makes up the ids. Each change answers with the list as it is then. */
  saveList: (id: string, list: ListSave) => request<ListPageDTO>("PUT", `/api/lists/${id}`, list),
  deleteList: (id: string) => request<{ ok: true }>("DELETE", `/api/lists/${id}`),
  /** Something that does not go on a list. It is not offered for it again. */
  leaveOut: (list: string, thingId: string) => request<{ ok: true }>("POST", `/api/lists/${list}/leave-out`, { thingId }),
  addToList: (list: string, item: string, what: ListItemAdd) => request<ListPageDTO>("PUT", `/api/lists/${list}/items/${item}`, what),
  changeListItem: (list: string, item: string, change: ListItemChange) => request<ListPageDTO>("PATCH", `/api/lists/${list}/items/${item}`, change),
  takeOffList: (list: string, item: string) => request<ListPageDTO>("DELETE", `/api/lists/${list}/items/${item}`),
  /** What kinds of titles can be looked up. */
  lookupMedia: () => request<WorkMedium[]>("GET", "/api/lookup/media"),
  /** Asks the server to look a title up in a public catalog. Only the words are sent there. */
  lookup: (medium: WorkMedium, words: string) =>
    request<LookupHit[]>("GET", `/api/lookup?${new URLSearchParams({ medium, q: words })}`, undefined, { within: LOOKUP_WITHIN_MS }),
  /** Says which one a work is in its catalog, or with null that it was none of them. */
  setCatalog: (id: string, found: FoundWork | null) =>
    request<ThingPageDTO>(found ? "PUT" : "DELETE", `/api/things/${id}/catalog`, found ?? undefined),
  /** `small` is for a cover that is only being looked at. The other is kept on the server once it is in your log. */
  coverUrl: (cover: string, size: "small" | "large") => `${API_URL}/api/covers/${encodeURIComponent(cover)}${size === "small" ? "?size=small" : ""}`,
  recent: () => request<EntryDTO[]>("GET", "/api/entries?limit=5"),
  entry: (id: string) => request<EntryDTO>("GET", `/api/entries/${id}`),
  /** Looking through the log, a page of entries at a time. */
  log: (query: LogQuery) => {
    const asked = Object.entries(query).filter(([, value]) => value !== undefined && value !== "");
    return request<LogDTO>("GET", `/api/log?${new URLSearchParams(asked.map(([name, value]) => [name, String(value)]))}`);
  },
  /** What there is to narrow the log down by. */
  logFilters: () => request<LogFiltersDTO>("GET", "/api/log/filters"),
  /** Asks the log something in plain language. */
  ask: (question: AskRequest) => request<AnswerDTO>("POST", "/api/log/ask", question, { within: QUESTION_WITHIN_MS }),
  /** What happened on this date in earlier years. */
  onThisDay: (date: string) => request<EntryDTO[]>("GET", `/api/log/on-this-day?date=${date}`),
  /** Safe to repeat: the app makes up the ids, so the same save never makes anything twice. */
  saveEntry: (id: string, entry: EntrySave) => request<EntryDTO>("PUT", `/api/entries/${id}`, entry),
  deleteEntry: (id: string) => request<{ ok: true }>("DELETE", `/api/entries/${id}`),
  days: () => request<DaySummaryDTO[]>("GET", "/api/days?limit=30"),
  day: (date: string) => request<DayDTO>("GET", `/api/days/${date}`),
  /** `asOf` is the day's own `asOf` as it was on screen: what you reviewed is what you saw. */
  setDay: (date: string, status: DayChange["status"], asOf?: string) =>
    request<DayDTO>("PUT", `/api/days/${date}`, { status, ...(asOf ? { asOf } : {}) }),
  /** The days from the log's first day until `today` that still need looking at, newest first. */
  openDays: (today: string) => request<OpenDaysDTO>("GET", `/api/days/open?today=${today}`),
  /**
   * What you wrote or said about the day, kept exactly as it is. A browser tab closed right
   * after typing still gets it there, unless the text is longer than a browser will carry that way.
   */
  saveJournal: (date: string, text: string) =>
    request<{ ok: true }>("PUT", `/api/days/${date}/journal`, { text }, { outlive: text.length <= OUTLIVES_THE_PAGE }),
  /** Starts the assistant on a day. Answers at once: the day shows the run until it is done. */
  suggest: (date: string, start: SuggestStart) => request<DayDTO>("POST", `/api/days/${date}/suggest`, start),
  answerQuestion: (sessionId: string, answer: QuestionAnswer) => request<DayDTO>("POST", `/api/sessions/${sessionId}/answers`, answer),
  /** Turns a suggestion down, or puts it back. Accepting one is saving its entry. */
  setProposal: (id: string, status: "open" | "rejected") => request<DayDTO>("PUT", `/api/proposals/${id}`, { status }),
  /** The day's photos from Immich, grouped into stops. Apart from the day itself, because Immich may be slow or away. */
  dayPhotos: (date: string) => request<DayPhotosDTO>("GET", `/api/days/${date}/photos`),
  photoUrl: (id: string, size: "small" | "large") => `${API_URL}/api/photos/${id}/image?size=${size}`,
  /** What was in your calendars that day. Its own request for the same reason. */
  dayEvents: (date: string) => request<DayEventsDTO>("GET", `/api/days/${date}/events`),
  connections: () => request<ConnectionsDTO>("GET", "/api/connections"),
  connectImmich: (key: string) => request<ConnectionsDTO>("PUT", "/api/connections/immich", { key }),
  disconnectImmich: () => request<ConnectionsDTO>("DELETE", "/api/connections/immich"),
  /** `timezone` is where you are now, for days with no quick note to say where you were. */
  connectCalendar: (address: string, timezone: string) => request<ConnectionsDTO>("POST", "/api/connections/calendars", { address, timezone }),
  disconnectCalendar: (id: string) => request<ConnectionsDTO>("DELETE", `/api/connections/calendars/${id}`),
  /** Who someone Immich recognizes is. */
  setPhotoPerson: (immichId: string, who: PhotoPersonChange) => request<ConnectionsDTO>("PUT", `/api/photo-people/${immichId}`, who),
  forgetPhotoPerson: (immichId: string) => request<ConnectionsDTO>("DELETE", `/api/photo-people/${immichId}`),
  /** What was imported so far. */
  imports: () => request<ImportBatchDTO[]>("GET", "/api/imports"),
  /** What a file would bring in. Changes nothing. */
  lookAtImport: (file: ImportRequest) => request<ImportReport>("POST", "/api/imports/look", file, { within: IMPORT_WITHIN_MS }),
  /** Safe to repeat: the app makes up the id. */
  importFile: (id: string, file: ImportRequest) => request<ImportReport>("PUT", `/api/imports/${id}`, file, { within: IMPORT_WITHIN_MS }),
  /** Which dated parts of a pasted note came in before, by their keys. */
  knownNotes: (keys: string[]) => request<KnownNotesDTO>("POST", "/api/imports/notes/known", { keys }),
  /** Has the assistant read one of them. Nothing is saved. */
  readOldNote: (note: OldNote) => request<ReadNote>("POST", "/api/imports/notes/read", note, { within: OLD_NOTE_WITHIN_MS }),
  undoImport: (id: string) => request<ImportUndoneDTO>("DELETE", `/api/imports/${id}`, undefined, { within: IMPORT_WITHIN_MS }),
  inbox: () => request<NoteDTO[]>("GET", "/api/notes?status=inbox&limit=100"),
  /** Safe to repeat: the server stores a note with the same id once. */
  putNote: (clientId: string, note: NoteUpload) => request<NoteUploadResult>("PUT", `/api/notes/${clientId}`, note),
  changeNote: (id: string, change: NoteChange) => request<NoteDTO>("PATCH", `/api/notes/${id}`, change),
  mediaUploadUrl: (clientId: string) => `${API_URL}/api/media/${clientId}`,
  /** Everything in the log as one file, named after the day it is where you are. */
  exportUrl: (today: string) => `${API_URL}/api/export?today=${today}`,
  mediaFileUrl: (id: string) => `${API_URL}/api/media/${id}/file`,
  /** Asks the server to have another go at turning a recording into words. */
  retryTranscript: (mediaId: string) => request<{ ok: true }>("POST", `/api/media/${mediaId}/transcript/retry`),
};
