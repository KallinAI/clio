import { type ContactMedium, type EntryLinkDTO, isDay, type LinkRole, type MentionsDTO, MONTH_NAMES, parsePartialDate, type PlaceCategory, type Progress, type Reaction, takeDate, type ThingDTO, UNKNOWN_DATE, WEEKDAY_NAMES, type WorkMedium } from "@forget-me-not/schema";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const NOBODY_KNOWS = "Date unknown";

/** "2019" stays "2019", "2019-05" becomes "May 2019", "2019-05-14" becomes "May 14, 2019". Something can also have no date at all. */
export function formatDate(date: string): string {
  if (date === UNKNOWN_DATE) return NOBODY_KNOWS;
  const [year, month, day] = date.split("-");
  const monthName = month ? MONTHS[Number(month) - 1] : undefined;
  if (!year || !monthName) return date;
  return day ? `${monthName} ${Number(day)}, ${year}` : `${monthName} ${year}`;
}

/** When an entry was, in a box to type in. Empty when nobody knows. */
export const typedWhen = (date: string): string => (date === UNKNOWN_DATE ? "" : formatDate(date));

/** Reads what was typed there: "Dec 21, 2026", "12/21/2026", "May 2019", "2019", or nothing at all. Null when it is no date. */
export function readWhen(text: string): string | null {
  if (text.trim() === "") return UNKNOWN_DATE;
  const read = takeDate(text.trim());
  return read?.rest === "" && parsePartialDate(read.date) ? read.date : null;
}

/** Reads a day typed in a box: any full date, and "Dec 12" or "12/12" for the last one there was. Null for none, or one that is still to come. */
export function readDay(text: string): string | null {
  const now = today();
  const year = Number(now.slice(0, 4));
  const between = /^\s*\d+\s*\/\s*\d+\s*$/.test(text) ? "/" : ", ";
  for (const tried of [text, `${text}${between}${year}`, `${text}${between}${year - 1}`]) {
    const date = readWhen(tried);
    if (date && isDay(date) && date <= now) return date;
  }
  return null;
}

/** The month something is from, as a heading: "December 2026". Only a year stays a year. */
export function formatMonth(date: string): string {
  if (date === UNKNOWN_DATE) return NOBODY_KNOWS;
  const [year, month] = date.split("-");
  const monthName = month ? MONTH_NAMES[Number(month) - 1] : undefined;
  return year && monthName ? `${monthName} ${year}` : date;
}

/** A full date with its weekday: "Monday, December 21, 2026", or short, "Mon, Dec 21". Another year is always named. */
export function formatDay(date: string, length: "long" | "short" | "no-year" = "long"): string {
  const [year, month, day] = date.split("-").map(Number);
  if (!year || !month || !day) return date;
  const weekday = WEEKDAY_NAMES[new Date(Date.UTC(year, month - 1, day)).getUTCDay()] ?? "";
  if (length !== "long") {
    const otherYear = length === "no-year" || year === Number(today().slice(0, 4)) ? "" : `, ${year}`;
    return `${weekday.slice(0, 3)}, ${MONTHS[month - 1]} ${day}${otherYear}`;
  }
  return `${weekday}, ${MONTH_NAMES[month - 1]} ${day}, ${year}`;
}

/** The date a moment falls on where this device is, as YYYY-MM-DD. */
export function dateOf(iso: string): string {
  const moment = new Date(iso);
  const two = (value: number) => String(value).padStart(2, "0");
  return `${moment.getFullYear()}-${two(moment.getMonth() + 1)}-${two(moment.getDate())}`;
}

/** Today's date where this device is. */
export const today = (): string => dateOf(new Date().toISOString());

/**
 * The time of day of a moment, such as "6:04 PM". With a timezone it is the
 * time it was there, so a note from a trip reads as it did when it was written.
 */
export function formatTime(iso: string, timezone?: string): string {
  const moment = new Date(iso);
  if (timezone) {
    try {
      return moment.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", timeZone: timezone });
    } catch {
      // A timezone name this device does not know. Fall back to the device's own.
    }
  }
  return moment.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/** The date it was where a note was written, which may be another than the day it is about. */
export function writtenOn({ capturedAt, timezone }: { capturedAt: string; timezone: string }): string {
  try {
    const [month, day, year] = new Date(capturedAt).toLocaleDateString("en-US", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).split("/");
    if (year) return `${year}-${month}-${day}`;
  } catch {
    // A timezone name this device does not know. Fall back to the device's own.
  }
  return dateOf(capturedAt);
}

/** The time on the clock where something happened: "2026-12-21T18:04:11" becomes "6:04 PM", wherever this device is. */
export function formatClock(local: string): string {
  return formatTime(`${local}Z`, "UTC");
}

/** The timezone this device is in, like "America/Chicago". */
export function thisTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

/** When an event was, seen from one of its days: "6:00 PM to 8:00 PM", "Until 2:00 AM" or "All day". */
export function eventTime({ from, to }: { from: string | null; to: string | null }, date: string): string {
  if (!from || !to || (from < date && to.slice(0, 10) > date)) return "All day";
  if (from < date) return `Until ${formatClock(to)}`;
  return from === to ? formatClock(from) : `${formatClock(from)} to ${formatClock(to)}`;
}

/** "A", "A and B", "A, B and C". */
export function listed(names: readonly string[], last = "and"): string {
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} ${last} ${names.at(-1)}`;
}

/** "A", "A or B", "A, B or C". */
export const eitherOf = (names: readonly string[]) => listed(names, "or");

/** "MM-DD" becomes "Mar 14"; "YYYY-MM-DD" becomes "Mar 14, 1950". */
export function formatBirthday(birthday: string): string {
  const parts = birthday.split("-");
  const [year, month, day] = parts.length === 3 ? parts : [undefined, parts[0], parts[1]];
  const monthName = MONTHS[Number(month) - 1];
  if (!monthName || !day) return birthday;
  return year ? `${monthName} ${Number(day)}, ${year}` : `${monthName} ${Number(day)}`;
}

/**
 * Reads a birthday the way people write one: "March 14", "Mar 14, 1950",
 * "14 March 1950", "3/14/1950" (the month first) or "1950-03-14". Answers with
 * how it is kept, "MM-DD" or "YYYY-MM-DD", or null when it is no such date.
 */
export function readBirthday(text: string): string | null {
  const read = takeDate(text.trim().replace(/^(\d{1,2})-(\d{1,2})$/, "$1/$2"));
  return read?.rest === "" && /^(\d{4}-)?\d{2}-\d{2}$/.test(read.date) ? read.date : null;
}

/** How far off a day is: "today", "tomorrow", "in 6 days". */
export const inDays = (away: number): string => (away === 0 ? "today" : away === 1 ? "tomorrow" : `in ${away} days`);

/** "1 day", "1,222 days". */
export function plural(count: number, one: string, many: string): string {
  return `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;
}

/** "34 photos, 2 videos". */
export function countPhotos({ photos, videos, screenshots = 0 }: { photos: number; videos: number; screenshots?: number }): string {
  return [
    photos > 0 ? plural(photos, "photo", "photos") : null,
    videos > 0 ? plural(videos, "video", "videos") : null,
    screenshots > 0 ? plural(screenshots, "screenshot", "screenshots") : null,
  ].filter((part) => part !== null).join(", ");
}

/** The same for the ones themselves. Recordings do not count. */
export function countOf(files: readonly { kind: string }[]): string {
  const count = (kind: string) => files.filter((file) => file.kind === kind).length;
  return countPhotos({ photos: count("photo"), videos: count("video"), screenshots: count("screenshot") });
}

/** "9:12 AM to 6:40 PM", from two times on a clock. Just one when they are the same. */
export function clockSpan(from: string, to: string): string {
  const [first, last] = [formatClock(from), formatClock(to)];
  return first === last ? first : `${first} to ${last}`;
}

export const ROLE_WORDS: Record<LinkRole, string> = {
  at: "at",
  with: "with",
  ate: "ate",
  drank: "drank",
  watched: "watched",
  read: "read",
  listened: "listened to",
  played: "played",
  mentioned: "mentioned",
};

const MEDIUM_WORDS: Record<string, string> = {
  in_person: "in person",
  call: "call",
  video: "video call",
  message: "message",
};

/** A short phrase for one link, such as "with Grandma Jo · in person" or "ate Short rib · loved". */
export function describeLink(link: Pick<EntryLinkDTO, "role" | "detail"> & { thing: { name: string } }): string {
  const extras = [link.detail.medium ? MEDIUM_WORDS[link.detail.medium] : undefined, link.detail.reaction].filter(
    (part): part is string => Boolean(part),
  );
  return [`${ROLE_WORDS[link.role]} ${link.thing.name}`, ...extras].join(" · ");
}

/** "From your photos: Dana and Joe's Diner. From your calendar: Grandma." Empty when all of it is from your words. */
export const fromWhere = (links: readonly Pick<EntryLinkDTO, "detail" | "thing">[]): string =>
  (["photos", "calendar"] as const)
    .map((source) => ({ source, names: links.filter(({ detail }) => detail.from === source).map(({ thing }) => thing.name) }))
    .flatMap(({ source, names }) => (names.length > 0 ? [`From your ${source}: ${listed(names)}.`] : []))
    .join(" ");

export const MEDIUM_CHOICES: { value: ContactMedium; label: string }[] = [
  { value: "in_person", label: "In person" },
  { value: "call", label: "Call" },
  { value: "video", label: "Video call" },
  { value: "message", label: "Message" },
  { value: "unknown", label: "Not sure" },
];

export const REACTION_CHOICES: { value: Reaction; label: string }[] = [
  { value: "loved", label: "Loved it" },
  { value: "liked", label: "Liked it" },
  { value: "fine", label: "It was fine" },
  { value: "disliked", label: "Didn't like it" },
];

/** How you found something, at the end of a line about it. */
export const REACTION_WORDS: Record<Reaction, string> = {
  loved: "loved it",
  liked: "liked it",
  fine: "it was fine",
  disliked: "didn't like it",
};

export const PROGRESS_CHOICES: { value: Progress; label: string }[] = [
  { value: "started", label: "Started" },
  { value: "continued", label: "Kept going" },
  { value: "finished", label: "Finished" },
  { value: "abandoned", label: "Gave up" },
];

export const WORK_MEDIUM_WORDS: Record<WorkMedium, string> = {
  movie: "Movie",
  tv: "TV show",
  book: "Book",
  album: "Album",
  song: "Song",
  podcast: "Podcast",
  game: "Game",
  other: "Something else",
};

/** One of a kind, in a sentence: "a new person". */
export const KIND_WORDS: Record<ThingDTO["kind"], string> = {
  person: "person",
  place: "place",
  dish: "dish",
  work: "book, film or show",
};

export const PLACE_WORDS: Record<PlaceCategory, string> = {
  restaurant: "Restaurant",
  bar: "Bar",
  cafe: "Cafe",
  home: "Home",
  work: "Work",
  lodging: "Place to stay",
  venue: "Venue",
  park: "Park",
  shop: "Shop",
  city: "City or town",
  other: "Something else",
};

/** What doing something with a work is called: a film is watched, a book is read. */
const DONE_WITH: Record<WorkMedium, string> = {
  movie: "watched",
  tv: "watched",
  book: "read",
  album: "heard",
  song: "heard",
  podcast: "heard",
  game: "played",
  other: "",
};

/** What "the last time" is called for something. */
export function lastTime({ kind, medium }: { kind: ThingDTO["kind"]; medium: WorkMedium | null }): string {
  if (kind === "person") return "Last seen in person";
  if (kind === "place") return "Last there";
  if (kind === "dish") return "Last had";
  return `Last ${(medium && DONE_WITH[medium]) || "time"}`;
}

/** How far you got with something that you did not get to the end of. */
export const NOT_ALL_OF_IT: Partial<Record<Progress, string>> = { started: "started it", continued: "started it", abandoned: "gave up on it" };

/** That it happened, when nobody knows when: "Read, date unknown". */
export function onceWithoutDate({ kind, medium, progress }: { kind: ThingDTO["kind"]; medium: WorkMedium | null; progress?: Progress | null }): string {
  const partly = progress && NOT_ALL_OF_IT[progress];
  const did = partly || (kind === "person" ? "seen in person" : kind === "place" ? "been there" : kind === "dish" ? "had it" : (medium && DONE_WITH[medium]) || "done");
  return `${did.charAt(0).toUpperCase()}${did.slice(1)}, date unknown`;
}

/** How often somebody only came up, like the author of a book: "Mentioned Dec 22, 2026". Null when they never did. */
export function howMentioned(mentioned: MentionsDTO | undefined): string | null {
  if (!mentioned || mentioned.times === 0) return null;
  const when = mentioned.last ? formatDate(mentioned.last.date) : "date unknown";
  return mentioned.times === 1 ? `Mentioned${mentioned.last ? " " : ", "}${when}` : `Mentioned ${mentioned.times} times, ${mentioned.last ? "last " : ""}${when}`;
}

/** What you did when something came up, at the start of a sentence about it: "You were at", "You watched". */
export function whatYouDid({ kind, medium }: { kind: ThingDTO["kind"]; medium: WorkMedium | null }): string {
  if (kind === "person") return "You saw";
  if (kind === "place") return "You were at";
  if (kind === "dish") return "You had";
  return `You ${(medium && DONE_WITH[medium]) || "finished"}`;
}

/** What a new one can be, as choices. */
export const KIND_CHIPS: Record<ThingDTO["kind"], string> = {
  person: "Person",
  place: "Place",
  dish: "Dish or drink",
  work: "Book, film or show",
};

/** One of a medium, in a sentence: "a new book", "a new TV show". */
export const workWord = (medium: unknown): string => {
  const word = medium === "other" ? undefined : WORK_MEDIUM_WORDS[medium as WorkMedium];
  return word?.replace(/^[A-Z](?=[a-z])/, (letter) => letter.toLowerCase()) ?? KIND_WORDS.work;
};

/** What something is, in a word or two: "book", "restaurant", "person". */
export function whatItIs({ kind, data }: Pick<ThingDTO, "kind" | "data">): string {
  if (kind === "work") return workWord(data.medium);
  const category = kind === "place" ? PLACE_WORDS[data.category as PlaceCategory] : undefined;
  return category && data.category !== "other" ? category.toLowerCase() : KIND_WORDS[kind];
}

/** The order the kinds are shown in. */
export const KIND_ORDER: readonly ThingDTO["kind"][] = ["person", "place", "dish", "work"];

export const KIND_HEADINGS: Record<ThingDTO["kind"], string> = {
  person: "People",
  place: "Places",
  dish: "Dishes",
  work: "Books, films and shows",
};
