import type {
  AnswerDTO,
  AskedAnswer,
  AskRequest,
  BirthdayDTO,
  ConnectionsDTO,
  DayDTO,
  DayEventsDTO,
  DayPhotosDTO,
  DaySummaryDTO,
  EntryDTO,
  EntrySave,
  FoundInTimeline,
  FoundWork,
  HeldUpDTO,
  HolidayDTO,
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
  LogAllDTO,
  LogDTO,
  LogFiltersDTO,
  LogQuery,
  LookupHit,
  MorePhotosDTO,
  NoteChange,
  NoteDTO,
  NoteUpload,
  NoteUploadResult,
  OlderAnswer,
  OldNote,
  PhotoGroupChange,
  PhotoHistoryDTO,
  PhotoPersonChange,
  PhotoQueueDTO,
  QuestionQueueDTO,
  ReadNote,
  SameNameProblem,
  ShareDTO,
  ShareLookDTO,
  ShareOf,
  SharePageDTO,
  ShareSave,
  SharesDTO,
  TagDTO,
  TagLookDTO,
  TagMany,
  TagManyDTO,
  TagPageDTO,
  TagSave,
  ThingChange,
  ThingDTO,
  ThingPageDTO,
  Timeline,
  TripAnswers,
  TripDTO,
  TripsAnsweredDTO,
  TripsAsked,
  WorkMedium,
} from "@forget-me-not/schema";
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

/** A question may have to wait for a note the assistant is still reading. */
const QUESTION_WITHIN_MS = 60_000;

/** A public catalog can be slow, and may be asked twice. */
const LOOKUP_WITHIN_MS = 45_000;

/** The first one waits until the model is loaded, and all of them for a note the assistant is still reading. */
const OLD_NOTE_WITHIN_MS = 90_000;

/** A file of old records can be large, and takes its time to send. */
const IMPORT_WITHIN_MS = 180_000;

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

/** `as` is the login to send it with, where that must not be whoever is logged in by the time it goes out. */
function request<T>(method: string, path: string, body?: unknown, { within = ANSWER_WITHIN_MS, as }: { within?: number; as?: Record<string, string> | undefined } = {}): Promise<T> {
  return withTimeLimit(within, async (signal) => {
    let response: Response;
    try {
      response = await fetch(`${API_URL}${path}`, {
        method,
        headers: {
          Accept: "application/json",
          ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
          ...(as ?? (await sessionHeaders())),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        // The browser sends its cookie itself; the phone sends the stored one as a header.
        credentials: Platform.OS === "web" ? "include" : "omit",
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

/** What is asked for, as it stands in an address. What is left out or empty asks for nothing. */
const asParams = (query: LogQuery | TripsAsked) => new URLSearchParams(Object.entries(query).flatMap(([name, value]) => (value === undefined || value === "" ? [] : [[name, String(value)]])));

export const api = {
  things: () => request<ThingDTO[]>("GET", "/api/things"),
  /** One person, place, dish or work, with its history. */
  thing: (id: string) => request<ThingPageDTO>("GET", `/api/things/${id}`),
  /** Corrects its name, what else it goes by, its facts and its tags. All of it is replaced. */
  changeThing: (id: string, change: ThingChange) => request<ThingPageDTO>("PUT", `/api/things/${id}`, change),
  /** Your tags, each with what it says more about. */
  tags: () => request<TagDTO[]>("GET", "/api/tags"),
  /** One tag with everything that has it. */
  tag: (name: string) => request<TagPageDTO>("GET", `/api/tags/${encodeURIComponent(name)}`),
  /** Says what a tag is called, what it is for, who puts it on and what its details are. What is left out stays, and there is a new one when there was none. */
  saveTag: (name: string, tag: TagSave) => request<TagPageDTO>("PUT", `/api/tags/${encodeURIComponent(name)}`, tag),
  /** Puts a tag on many entries, or takes it off. It is made when there is none by that name. */
  tagEntries: (name: string, many: TagMany) => request<TagManyDTO>("POST", `/api/tags/${encodeURIComponent(name)}/entries`, many),
  /** How far the assistant is with looking for older entries that a tag fits, and what it found. */
  older: (name: string) => request<TagLookDTO>("GET", `/api/tags/${encodeURIComponent(name)}/older`),
  /** Has it look through them now. */
  lookForOlder: (name: string) => request<TagLookDTO>("POST", `/api/tags/${encodeURIComponent(name)}/older/look`),
  /** Says which of the ones it found get the tag and which do not, or takes that back. */
  answerOlder: (name: string, said: OlderAnswer) => request<TagManyDTO>("POST", `/api/tags/${encodeURIComponent(name)}/older`, said),
  /** Takes a tag off everything and forgets it. A list that fills itself from it goes too. */
  deleteTag: (name: string) => request<{ ok: true }>("DELETE", `/api/tags/${encodeURIComponent(name)}`),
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
  log: (query: LogQuery) => request<LogDTO>("GET", `/api/log?${asParams(query)}`),
  /** Every entry that fits, to pick all of them at once. */
  logAll: (query: LogQuery) => request<LogAllDTO>("GET", `/api/log/all?${asParams(query)}`),
  /** What there is to narrow the log down by. */
  logFilters: () => request<LogFiltersDTO>("GET", "/api/log/filters"),
  /** Asks the log something in plain language. */
  ask: (question: AskRequest) => request<AnswerDTO>("POST", "/api/log/ask", question, { within: QUESTION_WITHIN_MS }),
  /** Everyone whose birthday is known. */
  birthdays: () => request<BirthdayDTO[]>("GET", "/api/birthdays"),
  /** Those that are coming and that the log has something of, from an earlier year. */
  holidays: (today: string) => request<HolidayDTO[]>("GET", `/api/holidays?today=${today}`),
  /** What happened on this date in earlier years. */
  onThisDay: (date: string) => request<EntryDTO[]>("GET", `/api/log/on-this-day?date=${date}`),
  /** Safe to repeat: the app makes up the ids, so the same save never makes anything twice. */
  saveEntry: (id: string, entry: EntrySave) => request<EntryDTO>("PUT", `/api/entries/${id}`, entry),
  deleteEntry: (id: string) => request<{ ok: true }>("DELETE", `/api/entries/${id}`),
  /** The trips in the log that you have not said anything about, the last one first. */
  trips: (asked: TripsAsked) => request<TripDTO[]>("GET", `/api/trips?${asParams(asked)}`),
  /** Puts a tag on them, says that they were none, or takes that back. */
  answerTrips: (answers: TripAnswers) => request<TripsAnsweredDTO>("POST", "/api/trips", answers),
  /** The pages you shared, and whether this server can share any. */
  shares: () => request<SharesDTO>("GET", "/api/shares"),
  /** What there is to put on a page. */
  lookAtShare: (of: ShareOf) => request<ShareLookDTO>("POST", "/api/shares/look", of),
  /** Everything you took on some days. Apart from the rest, because Immich may be slow or away. */
  photosOfDays: (days: string[]) => request<MorePhotosDTO>("POST", "/api/shares/photos", { days }),
  /** One of your pages with everything chosen for it, to change it. */
  share: (id: string) => request<SharePageDTO>("GET", `/api/shares/${id}`),
  /** Puts a page up, or the new one in the place of the old one. The server makes it in the background. Safe to repeat: the app makes up the id. */
  putShare: (id: string, page: ShareSave) => request<ShareDTO>("PUT", `/api/shares/${id}`, page),
  /** Takes it down. What was chosen for it is kept. */
  stopShare: (id: string) => request<ShareDTO>("POST", `/api/shares/${id}/stop`),
  /** Takes it down and forgets it. */
  forgetShare: (id: string) => request<{ ok: true }>("DELETE", `/api/shares/${id}`),
  days: () => request<DaySummaryDTO[]>("GET", "/api/days?limit=30"),
  day: (date: string) => request<DayDTO>("GET", `/api/days/${date}`),
  /** What the assistant was not sure about, from all days. */
  reading: () => request<HeldUpDTO>("GET", "/api/reading"),
  questions: () => request<QuestionQueueDTO>("GET", "/api/questions"),
  /** Takes a birthday that a note brought off that person's page again. */
  takeOffBirthday: (id: string) => request<{ ok: true }>("DELETE", `/api/birthdays/${id}`),
  answerQuestion: (id: string, answer: AskedAnswer) => request<{ ok: true }>("POST", `/api/questions/${id}`, answer),
  /** What the assistant filled in is right, so it counts as yours from now on. */
  entryIsRight: (id: string) => request<{ ok: true }>("POST", `/api/entries/${id}/right`),
  /** What the assistant put together from several notes is one entry each again. */
  takeApart: (id: string) => request<{ ok: true }>("POST", `/api/entries/${id}/apart`),
  /** A tag that does not belong on an entry. The assistant leaves it off from then on. */
  tagOff: (id: string, tag: string) => request<{ ok: true }>("POST", `/api/entries/${id}/tags/off`, { tag }),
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
  /** The next of your old photos to write about. */
  photoGroups: () => request<PhotoQueueDTO>("GET", "/api/photo-groups"),
  /** Has the server look through them, in the background, when that is a while ago. With `again` in any case. */
  lookForPhotoGroups: (again: boolean) => request<PhotoQueueDTO>("POST", "/api/photo-groups", { again }),
  /** Skips some, puts them off, or takes that back. */
  changePhotoGroup: (id: string, change: PhotoGroupChange) => request<PhotoQueueDTO>("PUT", `/api/photo-groups/${id}`, change),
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
  /** How far looking through your years of photos is, and what was found from a year on. */
  photoHistory: (from: number | null) => request<PhotoHistoryDTO>("GET", `/api/imports/photos${from === null ? "" : `?from=${from}`}`, undefined, { within: IMPORT_WITHIN_MS }),
  /** Has the server read them, in the background. With `again` also when it did a moment ago. */
  readPhotos: (again: boolean) => request<PhotoHistoryDTO>("POST", "/api/imports/photos", { again }, { within: IMPORT_WITHIN_MS }),
  /** What a Timeline says about your days, from a year on. Null for the first there is. */
  timeline: (its: Timeline, from: number | null) => request<FoundInTimeline>("POST", "/api/imports/timeline", { timeline: its, from }, { within: IMPORT_WITHIN_MS }),
  undoImport: (id: string) => request<ImportUndoneDTO>("DELETE", `/api/imports/${id}`, undefined, { within: IMPORT_WITHIN_MS }),
  /** Safe to repeat: the server stores a note with the same id once. */
  putNote: (clientId: string, note: NoteUpload, as?: Record<string, string>) => request<NoteUploadResult>("PUT", `/api/notes/${clientId}`, note, { as }),
  changeNote: (id: string, change: NoteChange) => request<NoteDTO>("PATCH", `/api/notes/${id}`, change),
  /** Undoes what the assistant made of a note, and has it leave the note alone. */
  justMyWords: (id: string) => request<{ ok: true }>("POST", `/api/notes/${id}/own-words`),
  /** Has the assistant go over a note again. */
  readNoteAgain: (id: string) => request<{ ok: true }>("POST", `/api/notes/${id}/read`),
  mediaUploadUrl: (clientId: string) => `${API_URL}/api/media/${clientId}`,
  /** Everything in the log as one file, named after the day it is where you are. */
  exportUrl: (today: string) => `${API_URL}/api/export?today=${today}`,
  mediaFileUrl: (id: string) => `${API_URL}/api/media/${id}/file`,
  /** Asks the server to have another go at turning a recording into words. */
  retryTranscript: (mediaId: string) => request<{ ok: true }>("POST", `/api/media/${mediaId}/transcript/retry`),
};
