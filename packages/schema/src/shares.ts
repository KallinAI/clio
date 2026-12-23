import { z } from "zod";
import { literally } from "./clean.ts";
import { isDay, MONTH_NAMES, UNKNOWN_DATE, WEEKDAY_NAMES } from "./dates.ts";

/**
 * Pages to share: a finished copy of some entries and their photos, with a link
 * of its own, for people who have no login. What is on one is worked out by
 * `pageOf` for the preview in the app and for the page alike, so what you see
 * there is what they get.
 *
 * Nothing of yours goes on it by itself but dates, places and the photos you
 * leave in. Your words and who was there are left out until you say so.
 */

const id = z.uuid().toLowerCase();
const day = z.string().refine(isDay, "Expected YYYY-MM-DD");

/** What fits on one page. */
export const MOST_SHARED_ENTRIES = 200;
export const MOST_SHARED_PHOTOS = 300;

/** What a page is made of: everything with a tag, some days, or entries you picked. */
export const shareOf = z.union([
  z.strictObject({ tag: z.string().trim().min(1).max(60) }),
  z.strictObject({ from: day, to: day }),
  z.strictObject({ entries: z.array(id).min(1).max(MOST_SHARED_ENTRIES) }),
]);
export type ShareOf = z.infer<typeof shareOf>;

/** For how many days a page is up. Null is until you take it down. */
export const SHARE_DAYS = [7, 30, 365, null] as const;

export const shareChoices = z
  .strictObject({
    title: z.string().trim().min(1, "Give the page a title.").max(120),
    /** What you say at the top. */
    intro: z.string().trim().max(5000),
    /** Say where each was. */
    where: z.boolean(),
    /** Say who was there. */
    who: z.boolean(),
    /** What is on it, with what it says there and which photos. The page goes by date, whatever their order here. */
    entries: z.array(z.strictObject({ id, text: z.string().trim().max(20_000), photos: z.array(id).max(MOST_SHARED_PHOTOS) })).max(MOST_SHARED_ENTRIES),
    /** Whether a link to it shows the title and a photo where you send it. Without this it only says that something was shared. */
    inLink: z.boolean(),
    days: z.union(SHARE_DAYS.map((days) => z.literal(days))),
  })
  .refine(({ entries }) => entries.length > 0, "Leave at least one entry in.")
  .refine(({ entries }) => entries.reduce((count, { photos }) => count + photos.length, 0) <= MOST_SHARED_PHOTOS, `That is too many photos for one page. ${MOST_SHARED_PHOTOS} fit on it.`);
export type ShareChoices = z.infer<typeof shareChoices>;

export const shareSave = z.strictObject({ of: shareOf, choices: shareChoices });
export type ShareSave = z.infer<typeof shareSave>;

/** A photo that can go on a page: one from a quick note, or one in Immich. */
export interface SharePhoto {
  id: string;
  from: "note" | "immich";
}

/** An entry with what it could say on a page. */
export interface ShareableEntry {
  id: string;
  /** At the precision it is known, or "unknown". */
  date: string;
  /** Your own, to tell it from the others and to take the words from. */
  title: string | null;
  body: string | null;
  /** "Joe's Diner, Springfield". Null when nothing says where, and for home and work. */
  where: string | null;
  /** The same without anybody's name in it: only the town, for "Mom's house". */
  whereUnnamed: string | null;
  /** Whoever was there in person. */
  who: string[];
  photos: SharePhoto[];
}

export interface ShareLookDTO {
  of: ShareOf;
  /** What the page could be called. */
  title: string;
  /** In the order they come on the page. */
  entries: ShareableEntry[];
  /** There were more than fit on a page. These are the last ones. */
  more: boolean;
  /** What the people in your log go by, to notice when your words name one. */
  names: string[];
}

/** Why a page is not up any more: you took it down, its time was over, or its files are gone. */
export const SHARE_ENDS = ["stopped", "over", "gone"] as const;

export interface ShareDTO {
  id: string;
  of: ShareOf;
  title: string;
  /** Where it is, while it is up. */
  url: string | null;
  publishedAt: string | null;
  /** When it comes down by itself. Null when it does not. */
  endsAt: string | null;
  /** How many entries and photos are on it. */
  entries: number;
  photos: number;
  /** Photos that could not be put on it. */
  leftOut: number;
  /** It is being made right now, with so many photos done. What was up before stays up until then. */
  making: { done: number; of: number } | null;
  /** Why it could not be made the last time. */
  problem: string | null;
  /** Why it is not up any more, when it was. */
  ended: (typeof SHARE_ENDS)[number] | null;
}

export interface SharesDTO {
  /** False when this server has no address to put pages on. */
  ready: boolean;
  shares: ShareDTO[];
}

/** One page again, to change it. */
export interface SharePageDTO {
  share: ShareDTO;
  choices: ShareChoices;
  look: ShareLookDTO;
}

/** A page before you chose anything: every entry with its photos and where it was, but none of your words and nobody's name. */
export const firstChoices = ({ title, entries }: ShareLookDTO): ShareChoices => {
  let left = MOST_SHARED_PHOTOS;
  return {
    title,
    intro: "",
    where: true,
    who: false,
    entries: entries.map((entry) => {
      const photos = entry.photos.slice(0, left).map((photo) => photo.id);
      left -= photos.length;
      return { id: entry.id, text: "", photos };
    }),
    inLink: false,
    days: null,
  };
};

/** Your own words about an entry. A short note is its title, a long one its text. */
export const wordsOf = ({ title, body }: Pick<ShareableEntry, "title" | "body">): string => body ?? title ?? "";

export interface PagePart {
  /** Where, and who was there: "Joe's Diner, Springfield · With Dana and Sam". */
  about: string | null;
  text: string | null;
  photos: SharePhoto[];
}

export interface SharedPage {
  title: string;
  /** "November 3 to 14, 2018". Null when no date is known. */
  when: string | null;
  intro: string | null;
  days: {
    /** "Saturday, November 3". Null when `when` says it already. */
    heading: string | null;
    parts: PagePart[];
  }[];
}

/** What a page says about where an entry was, and about who was there. */
export const aboutOf = (entry: ShareableEntry, { where, who }: Pick<ShareChoices, "where" | "who">): { where: string | null; who: string | null } => ({
  where: where ? (who ? entry.where : entry.whereUnnamed) : null,
  who: who && entry.who.length > 0 ? `With ${listed(entry.who)}` : null,
});

/** What is on the page. Nothing else about your entries leaves the server. */
export function pageOf(choices: ShareChoices, entries: readonly ShareableEntry[]): SharedPage {
  const chosen = new Map(choices.entries.map((choice) => [choice.id, choice]));
  const groups: { date: string; parts: PagePart[] }[] = [];
  /** What is said already on that day. The same place, or the same company, is not said again under every photo of an evening. */
  let before: { where: string | null; who: string | null } = { where: null, who: null };
  for (const entry of entries) {
    const choice = chosen.get(entry.id);
    if (!choice) continue;
    const { where, who } = aboutOf(entry, choices);
    const text = choice.text.trim() || null;
    const photos = entry.photos.filter((photo) => choice.photos.includes(photo.id));
    if (!where && !who && !text && photos.length === 0) continue;

    let group = groups.at(-1);
    if (group?.date !== entry.date) {
      groups.push((group = { date: entry.date, parts: [] }));
      before = { where: null, who: null };
    }
    const about = [where === before.where ? null : where, who === before.who ? null : who].filter((part) => part !== null).join(" · ") || null;
    before = { where, who };
    if (about || text || photos.length > 0) group.parts.push({ about, text, photos });
  }

  const dates = groups.map(({ date }) => date);
  const severalYears = new Set(dates.filter((date) => date !== UNKNOWN_DATE).map((date) => date.slice(0, 4))).size > 1;
  return {
    title: choices.title,
    when: spanInWords(dates),
    intro: choices.intro.trim() || null,
    days: groups.map(({ date, parts }) => ({ heading: groups.length === 1 ? null : headingOf(date, severalYears), parts })),
  };
}

const listed = (names: readonly string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

const monthName = (month: string | undefined) => MONTH_NAMES[Number(month) - 1] ?? "";
const weekdayOf = (date: string) => WEEKDAY_NAMES[new Date(`${date}T00:00:00Z`).getUTCDay()] ?? "";

/** What is above the entries of a day, a month or a year on the page. */
function headingOf(date: string, withYear: boolean): string {
  if (date === UNKNOWN_DATE) return "No date";
  const [year, month, dayOfMonth] = date.split("-");
  if (!month) return date;
  if (!dayOfMonth) return `${monthName(month)} ${year}`;
  return `${weekdayOf(date)}, ${monthName(month)} ${Number(dayOfMonth)}${withYear ? `, ${year}` : ""}`;
}

/** From the first to the last of some dates, only as exactly as every one of them is known: "November 3 to 14, 2018". Null when none is. */
export function spanInWords(dates: readonly string[]): string | null {
  const known = dates.filter((date) => date !== UNKNOWN_DATE).map((date) => date.split("-"));
  if (known.length === 0) return null;
  const exact = Math.min(...known.map((parts) => parts.length));
  const cut = known.map((parts) => parts.slice(0, exact).join("-")).sort();
  const [first = "", last = ""] = [cut[0], cut.at(-1)];
  const [year, month, dayOfMonth] = first.split("-");
  const [lastYear, lastMonth, lastDay] = last.split("-");
  if (exact === 1) return first === last ? first : `${first} to ${last}`;
  if (exact === 2) {
    if (first === last) return `${monthName(month)} ${year}`;
    return year === lastYear ? `${monthName(month)} to ${monthName(lastMonth)} ${year}` : `${monthName(month)} ${year} to ${monthName(lastMonth)} ${lastYear}`;
  }
  if (first === last) return `${weekdayOf(first)}, ${monthName(month)} ${Number(dayOfMonth)}, ${year}`;
  if (year !== lastYear) return `${monthName(month)} ${Number(dayOfMonth)}, ${year} to ${monthName(lastMonth)} ${Number(lastDay)}, ${lastYear}`;
  return `${monthName(month)} ${Number(dayOfMonth)} to ${month === lastMonth ? "" : `${monthName(lastMonth)} `}${Number(lastDay)}, ${year}`;
}

/** Whom a page names: whoever it says was there, and whoever your own words name. */
export function namesOn(choices: ShareChoices, { entries, names }: Pick<ShareLookDTO, "entries" | "names">): string[] {
  const on = new Set(choices.entries.map((choice) => choice.id));
  const there = choices.who ? entries.filter((entry) => on.has(entry.id)).flatMap(({ who }) => who) : [];
  const written = namedIn([choices.title, choices.intro, ...choices.entries.map(({ text }) => text)].join("\n"), names);
  // "Dana" is Dana Lee, who is on it already.
  const others = written.filter((name) => ![...there, ...written].some((one) => one.length > name.length && ` ${one.toLowerCase()} `.includes(` ${name.toLowerCase()} `)));
  return [...there, ...others].filter((name, at, all) => all.findIndex((one) => one.toLowerCase() === name.toLowerCase()) === at);
}

/** Names that are also words. In small letters they are most likely the word. */
const ALSO_WORDS = new Set(
  "amber april art august bill chance chase daisy dawn dean drew eve faith frank gene ginger grace grant hope hunter ivy jack jay joy june lily mark may miles olive pat pearl penny ray rob robin rose ruby sue summer sunny violet will".split(" "),
);

/** Whom some words name, as it is written there. */
export function namedIn(text: string, names: readonly string[]): string[] {
  if (names.length === 0 || text.trim() === "") return [];
  // The longest first, so that "Sam Rivera" is not taken for Sam.
  const any = [...names].sort((a, b) => b.length - a.length).map(literally).join("|");
  const found = [...text.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])(?:${any})(?![\\p{L}\\p{N}])`, "giu"))].map(([name]) => name).filter((name) => !ALSO_WORDS.has(name));
  return [...new Map(found.map((name) => [name.toLowerCase(), name])).values()];
}
