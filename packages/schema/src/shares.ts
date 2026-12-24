import { z } from "zod";
import { addDays, fullDate, monthName, spanInWords, UNKNOWN_DATE, weekdayOf } from "./dates.ts";
import { namedIn } from "./names.ts";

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

/** What fits on one page. */
export const MOST_SHARED_ENTRIES = 200;
export const MOST_SHARED_PHOTOS = 300;

/** What a page is made of: everything with a tag, some days, or entries you picked. */
export const shareOf = z.union([
  z.strictObject({ tag: z.string().trim().min(1).max(60) }),
  z.strictObject({ from: fullDate, to: fullDate }),
  z.strictObject({ entries: z.array(id).min(1).max(MOST_SHARED_ENTRIES) }),
]);
export type ShareOf = z.infer<typeof shareOf>;

/** A photo in Immich that none of the entries has, with the day it was taken on there, and the moment. */
export const loosePhoto = z.strictObject({ id, date: fullDate, at: z.iso.datetime() });
export type LoosePhoto = z.infer<typeof loosePhoto>;

/** Which days to look for more photos on. */
export const morePhotosAsked = z.strictObject({ days: z.array(fullDate).min(1).max(MOST_SHARED_ENTRIES) });

export interface MorePhotosDTO {
  /** off: Immich is not connected. problem: it is, but could not be read just now. */
  state: "off" | "ready" | "problem";
  /** What went wrong, in plain words. */
  problem: string | null;
  /** Everything you took on those days, oldest first, whether an entry has it or not. */
  photos: LoosePhoto[];
  /** Which of them are on a note of yours, each with the file there. */
  onNotes: { photo: string; file: string }[];
}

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
    /** More photos of those days, besides the ones the entries have. Left out by an app that does not know of them. */
    loose: z.array(loosePhoto).max(MOST_SHARED_PHOTOS).default([]),
    /** Whether a link to it shows the title and a photo where you send it. Without this it only says that something was shared. */
    inLink: z.boolean(),
    days: z.union(SHARE_DAYS.map((days) => z.literal(days))),
  })
  .refine(({ entries, loose }) => entries.length + loose.length > 0, "Leave at least one entry in.")
  .refine(({ entries, loose }) => entries.reduce((count, { photos }) => count + photos.length, loose.length) <= MOST_SHARED_PHOTOS, `That is too many photos for one page. ${MOST_SHARED_PHOTOS} fit on it.`);
export type ShareChoices = z.infer<typeof shareChoices>;

export const shareSave = z.strictObject({
  of: shareOf,
  choices: shareChoices,
  /** Which page you were shown (`versionOf`). An app that does not know of it leaves it out, and can share nothing. */
  seen: z.string().max(40).optional(),
});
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
  /** When it was during that day, going by its photos or by the note it came from. Null when nothing says so. */
  at: string | null;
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
  /** Which page you were shown when you last shared it (`versionOf`). Null for one from before that was kept. */
  seen: string | null;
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
    loose: [],
    inLink: false,
    days: null,
  };
};

/** Your own words about an entry. A short note is its title, a long one its text. */
export const wordsOf = ({ title, body }: Pick<ShareableEntry, "title" | "body">): string => body ?? title ?? "";

/** So many days without an entry, between two with one, still belong to a trip. */
const MOST_QUIET_DAYS = 4;
/** What goes on for longer is no trip. */
const LONGEST_TRIP = 60;

/**
 * The days that can have more photos for a page: the ones its entries are from.
 * Those in between count too when the page is about some days, or when its
 * entries follow each other as closely as on a trip.
 */
export function daysAround({ of, entries }: Pick<ShareLookDTO, "of" | "entries">): string[] {
  const days = [...new Set(entries.map(({ date }) => date).filter((date) => fullDate.safeParse(date).success))].sort();
  const isTrip = "from" in of || days.every((day, at) => at === 0 || day <= addDays(days[at - 1] ?? day, MOST_QUIET_DAYS + 1));
  const [first = "", last = ""] = "from" in of ? [of.from, of.to] : [days[0], days.at(-1)];
  if (!isTrip || first === "" || last >= addDays(first, LONGEST_TRIP)) return days;
  const all = [first];
  for (let day = addDays(first, 1); day <= last; day = addDays(day, 1)) all.push(day);
  return all;
}

export interface PagePart {
  /** How many of your entries this is: none for photos from in between, and more than one when photos without a word go together. */
  entries: number;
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
  const on = entries.flatMap((entry) => {
    const choice = chosen.get(entry.id);
    return choice ? [{ entry, text: choice.text.trim() || null, photos: entry.photos.filter((photo) => choice.photos.includes(photo.id)) }] : [];
  });
  // One that was loose when you chose it can be on an entry by now.
  const taken = new Set(on.flatMap(({ photos }) => photos.map((photo) => photo.id)));
  const loose = choices.loose.filter((photo) => !taken.has(photo.id)).sort((one, other) => Date.parse(one.at) - Date.parse(other.at));

  // "2018-11" comes before the days of that month, and "unknown" after all others.
  const groups = [...new Set([...on.map(({ entry }) => entry.date), ...loose.map(({ date }) => date)])].sort().flatMap((date) => {
    const parts: PagePart[] = [];
    /** Photos that nothing is said about go together, whosever they are. */
    const put = (part: PagePart) => {
      const last = parts.at(-1);
      const together = last && [last, part].every(({ about, text }) => about === null && text === null);
      if (!together) return void parts.push(part);
      const there = new Set(last.photos.map((photo) => photo.id));
      parts[parts.length - 1] = { ...last, entries: last.entries + part.entries, photos: [...last.photos, ...part.photos.filter((photo) => !there.has(photo.id))] };
    };
    let left = loose.filter((photo) => photo.date === date);
    /** Loose photos go where they were taken: before the first entry that is known to be later. */
    const putLoose = (until: string | null) => {
      const now = until === null ? left : left.filter(({ at }) => Date.parse(at) < Date.parse(until));
      left = left.slice(now.length);
      if (now.length > 0) put({ entries: 0, about: null, text: null, photos: now.map((photo) => ({ id: photo.id, from: "immich" })) });
    };
    /** What is said already on that day. The same place, or the same company, is not said again under every photo of an evening. */
    let before: { where: string | null; who: string | null } = { where: null, who: null };
    for (const { entry, text, photos } of on) {
      if (entry.date !== date) continue;
      const { where, who } = aboutOf(entry, choices);
      if (!where && !who && !text && photos.length === 0) continue;
      const about = [where === before.where ? null : where, who === before.who ? null : who].filter((part) => part !== null).join(" · ") || null;
      before = { where, who };
      if (!about && !text && photos.length === 0) continue;
      if (entry.at !== null) putLoose(entry.at);
      put({ entries: 1, about, text, photos });
    }
    putLoose(null);
    return parts.length > 0 ? [{ date, parts }] : [];
  });

  const dates = groups.map(({ date }) => date);
  const severalYears = new Set(dates.filter((date) => date !== UNKNOWN_DATE).map((date) => date.slice(0, 4))).size > 1;
  return {
    title: choices.title.trim(),
    when: spanInWords(dates),
    intro: choices.intro.trim() || null,
    days: groups.map(({ date, parts }) => ({ heading: groups.length === 1 ? null : headingOf(date, severalYears), parts })),
  };
}

const listed = (names: readonly string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/** What is above the entries of a day, a month or a year on the page. */
function headingOf(date: string, withYear: boolean): string {
  if (date === UNKNOWN_DATE) return "No date";
  const [year, month, dayOfMonth] = date.split("-");
  if (!month) return date;
  if (!dayOfMonth) return `${monthName(month)} ${year}`;
  return `${weekdayOf(date)}, ${monthName(month)} ${Number(dayOfMonth)}${withYear ? `, ${year}` : ""}`;
}

/**
 * Whom a page names: whoever it says was there, and whoever comes up in anything
 * else on it, your own words and the names of places alike. The dates over the
 * days are not looked at, or June would be somebody.
 */
export function namesOn(choices: ShareChoices, { entries, names }: Pick<ShareLookDTO, "entries" | "names">): string[] {
  const on = new Set(choices.entries.map((choice) => choice.id));
  const there = choices.who ? entries.filter((entry) => on.has(entry.id)).flatMap(({ who }) => who) : [];
  const page = pageOf(choices, entries);
  const says = page.days.flatMap(({ parts }) => parts.flatMap(({ about, text }) => [about, text]));
  const written = namedIn([page.title, page.intro, ...says].filter((words) => words !== null).join("\n"), names);
  // "Dana" is Dana Lee, who is on it already.
  const others = written.filter((name) => ![...there, ...written].some((one) => one.length > name.length && ` ${one.toLowerCase()} `.includes(` ${name.toLowerCase()} `)));
  return [...there, ...others].filter((name, at, all) => all.findIndex((one) => one.toLowerCase() === name.toLowerCase()) === at);
}

/**
 * Stands for all that a page shows, and for whom it names. The app sends it
 * along when you share, and the server works it out again from your log. When
 * that has changed in between it is another one, and you see the page as it is
 * now before anybody else does.
 */
export function versionOf(choices: ShareChoices, look: Pick<ShareLookDTO, "entries" | "names">): string {
  const { title, when, intro, days } = pageOf(choices, look.entries);
  const shown = days.map(({ heading, parts }) => [heading, parts.map(({ about, text, photos }) => [about, text, photos.map(({ id, from }) => `${from} ${id}`)])]);
  return digest(JSON.stringify([title, when, intro, shown, namesOn(choices, look)]));
}

/** A few letters for a long text, the same on every device. They only have to tell that something changed, and keep nothing secret. */
function digest(text: string): string {
  let [one, two] = [0xdeadbeef, 0x41c6ce57];
  for (let at = 0; at < text.length; at += 1) {
    one = Math.imul(one ^ text.charCodeAt(at), 2_654_435_761);
    two = Math.imul(two ^ text.charCodeAt(at), 1_597_334_677);
  }
  one = Math.imul(one ^ (one >>> 16), 2_246_822_507) ^ Math.imul(two ^ (two >>> 13), 3_266_489_909);
  two = Math.imul(two ^ (two >>> 16), 2_246_822_507) ^ Math.imul(one ^ (one >>> 13), 3_266_489_909);
  return [two, one].map((half) => (half >>> 0).toString(16).padStart(8, "0")).join("");
}
