import type { ContactMedium, EntryLinkDTO, LinkRole, Progress, Reaction, ThingDTO, WorkMedium } from "@clio/schema";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2019" stays "2019", "2019-05" becomes "May 2019", "2019-05-14" becomes "May 14, 2019". */
export function formatDate(date: string): string {
  const [year, month, day] = date.split("-");
  const monthName = month ? MONTHS[Number(month) - 1] : undefined;
  if (!year || !monthName) return date;
  return day ? `${monthName} ${Number(day)}, ${year}` : `${monthName} ${year}`;
}

/** The month something is from, as a heading: "December 2026". Only a year stays a year. */
export function formatMonth(date: string): string {
  const [year, month] = date.split("-");
  const monthName = month ? MONTHS_LONG[Number(month) - 1] : undefined;
  return year && monthName ? `${monthName} ${year}` : date;
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS_LONG = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** A full date with its weekday: "Monday, December 21, 2026", or short, "Mon, Dec 21". Another year is always named. */
export function formatDay(date: string, length: "long" | "short" = "long"): string {
  const [year, month, day] = date.split("-").map(Number);
  if (!year || !month || !day) return date;
  const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()] ?? "";
  if (length === "short") {
    const otherYear = year === Number(today().slice(0, 4)) ? "" : `, ${year}`;
    return `${weekday.slice(0, 3)}, ${MONTHS[month - 1]} ${day}${otherYear}`;
  }
  return `${weekday}, ${MONTHS_LONG[month - 1]} ${day}, ${year}`;
}

/** Today's date where this device is, as YYYY-MM-DD. */
export function today(): string {
  const now = new Date();
  const two = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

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

export function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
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
export function describeLink(link: EntryLinkDTO): string {
  const extras = [link.detail.medium ? MEDIUM_WORDS[link.detail.medium] : undefined, link.detail.reaction].filter(
    (part): part is string => Boolean(part),
  );
  return [`${ROLE_WORDS[link.role]} ${link.thing.name}`, ...extras].join(" · ");
}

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

/** One of a medium, in a sentence: "a new book", "a new TV show". */
export const workWord = (medium: unknown): string => {
  const word = medium === "other" ? undefined : WORK_MEDIUM_WORDS[medium as WorkMedium];
  return word?.replace(/^[A-Z](?=[a-z])/, (letter) => letter.toLowerCase()) ?? KIND_WORDS.work;
};

/** The order the kinds are shown in. */
export const KIND_ORDER: readonly ThingDTO["kind"][] = ["person", "place", "dish", "work"];

export const KIND_HEADINGS: Record<ThingDTO["kind"], string> = {
  person: "People",
  place: "Places",
  dish: "Dishes",
  work: "Books, films and shows",
};
