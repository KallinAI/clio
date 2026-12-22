import { asWritten, type DatedNote, noteKey, type NoteEntry, type ReadEntry, type ReadLink, type ThingKind, type WorkMedium } from "@clio/schema";
import { norm } from "./draftThing";
import { formatDate, plural } from "./format";

/** The dated parts of a pasted note, as you look them over before they come in. */

export interface ReviewedEntry extends ReadEntry {
  /** The date of its part of the note, unless you said otherwise. */
  date: string;
  out: boolean;
}

export interface ReviewedNote extends DatedNote {
  /** What the server knows it by. */
  key: string;
  /** Came in before, still to be read, read, or going in the way it is written. */
  state: "known" | "waiting" | "read" | "plain";
  entries: ReviewedEntry[];
}

export const hasYear = ({ date }: Pick<DatedNote, "date">) => /^\d{4}/.test(date);

export const withEntries = (note: ReviewedNote, entries: readonly ReadEntry[], state: "read" | "plain"): ReviewedNote => ({
  ...note,
  state,
  entries: entries.map((entry) => ({ ...entry, date: note.date, out: false })),
});
/** Goes in the way it is written, without a model having read it. */
export const plainly = (note: ReviewedNote): ReviewedNote => withEntries(note, [asWritten(note.text)], "plain");

/** The parts of a note to begin with. A part that is there twice is taken once. */
export function toReview(dated: readonly DatedNote[], known: readonly string[]): ReviewedNote[] {
  const there = new Set(known);
  const notes = new Map(dated.map((note) => [noteKey(note), note]));
  return [...notes].map(([key, note]) => ({ ...note, key, state: there.has(key) ? "known" : "waiting", entries: [] }));
}

export const isOut = ({ entries }: ReviewedNote) => entries.length > 0 && entries.every(({ out }) => out);

const GENERAL = /^(?:(?:my|the|daily|personal|old|life|food|a) )*(?:journal|diary|log|logs|notes?|days?|entries|memories|misc|stuff|calendar|timeline|things? (?:i|we) did|what (?:i|we) did)\b[^\p{L}]*$/iu;
/** What the days under a title are tagged with: "Japan trip 2018" says something about them, "Journal 2018" does not. */
export function tagOf(title: string | null): string | null {
  const tag = (title ?? "").replace(/[:#]/g, " ").replace(/\s+/g, " ").trim().toLowerCase().slice(0, 50).trim();
  return tag === "" || GENERAL.test(tag) || !/\p{L}{3,}/u.test(tag) ? null : tag;
}

/** The entries of everything that is to come in, ready for the file. */
export function entriesOf(notes: readonly ReviewedNote[], noTags: readonly string[]): NoteEntry[] {
  return notes.flatMap(({ key, under, entries }) => {
    const tag = tagOf(under);
    return entries.flatMap(({ out, ...entry }, at): NoteEntry[] => (out ? [] : [{ ...entry, id: `${key}:${at}`, tags: tag && !noTags.includes(tag) ? [tag] : [] }]));
  });
}

// ---------------------------------------------------------------------------
// Names
// ---------------------------------------------------------------------------

/** A name that came up, and how often. */
export interface FoundName {
  kind: ThingKind;
  medium: WorkMedium | null;
  name: string;
  count: number;
}

const isIt = (link: ReadLink, name: Pick<FoundName, "kind" | "medium" | "name">) => link.kind === name.kind && link.medium === name.medium && norm(link.name) === norm(name.name);

/** Every person, place and title in the parts that come in, the most frequent first. */
export function namesIn(notes: readonly ReviewedNote[]): FoundName[] {
  const found: FoundName[] = [];
  for (const link of notes.flatMap(({ entries }) => entries.filter(({ out }) => !out).flatMap(({ links }) => links))) {
    if (link.kind === "dish") continue;
    const before = found.find((name) => isIt(link, name));
    if (before) before.count++;
    else found.push({ kind: link.kind, medium: link.medium, name: link.name, count: 1 });
  }
  return found.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/** Calls something by another name wherever it came up, or takes it out everywhere. The words of the notes stay as they are. */
export function renameAll(notes: readonly ReviewedNote[], name: FoundName, to: string | null): ReviewedNote[] {
  return notes.map((note) => ({
    ...note,
    entries: note.entries.map((entry) => {
      if (!entry.links.some((link) => isIt(link, name))) return entry;
      const links = entry.links.flatMap((link) => (isIt(link, name) ? (to === null ? [] : [{ ...link, name: to }]) : [link]));
      // Two names that are one now are in an entry once.
      return { ...entry, links: links.filter((link, at) => links.findIndex((other) => other.role === link.role && isIt(other, link)) === at) };
    }),
  }));
}

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

/** "From May 12, 2019 to June 2021". */
export function whenFrom(notes: readonly Pick<DatedNote, "date">[]): string {
  const dates = notes.map(({ date }) => date).sort();
  const [first, last] = [dates[0], dates.at(-1)];
  return !first || !last ? "" : first === last ? formatDate(first) : `from ${formatDate(first)} to ${formatDate(last)}`;
}

/** What the import is called where they are listed: "14 days". */
export const daysName = (notes: readonly ReviewedNote[]) => {
  const taken = notes.filter((note) => note.entries.length > 0 && !isOut(note)).length;
  return taken > 0 ? plural(taken, "day", "days") : null;
};
