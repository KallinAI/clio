import { asWritten, type DatedNote, noteKey, type NoteEntry, type ReadDetail, type ReadEntry, type TagDetailDTO, type ThingKind, type WorkMedium } from "@forget-me-not/schema";
import { norm } from "./draftThing";
import { formatDate, plural } from "./format";

/** The dated parts of a pasted note, as you look them over before they come in. */

export interface ReviewedEntry extends ReadEntry {
  /** The date of its part of the note, unless you said otherwise. */
  date: string;
  out: boolean;
  /** Which of its tags you took off everywhere. They keep their place, for when you want them back. */
  off: string[];
}

export interface ReviewedNote extends DatedNote {
  /** What the server knows it by. */
  key: string;
  /** Came in before, still to be read, read, or going in the way it is written. */
  state: "known" | "waiting" | "read" | "plain";
  entries: ReviewedEntry[];
}

export const hasYear = ({ date }: Pick<DatedNote, "date">) => /^\d{4}/.test(date);

export function withEntries(note: ReviewedNote, entries: readonly ReadEntry[], state: "read" | "plain"): ReviewedNote {
  const title = tagOf(note.under);
  return { ...note, state, entries: entries.map((entry) => ({ ...entry, tags: title && !hasTag(entry.tags, title) ? [title, ...entry.tags] : entry.tags, date: note.date, out: false, off: [] })) };
}
/** Goes in the way it is written, without a model having read it. */
export const plainly = (note: ReviewedNote): ReviewedNote => withEntries(note, [asWritten(note.text)], "plain");

/** The parts of a note to begin with. A part that is there twice is taken once. */
export function toReview(dated: readonly DatedNote[], known: readonly string[]): ReviewedNote[] {
  const there = new Set(known);
  const notes = new Map(dated.map((note) => [noteKey(note), note]));
  return [...notes].map(([key, note]) => ({ ...note, key, state: there.has(key) ? "known" : "waiting", entries: [] }));
}

export const isOut = ({ entries }: ReviewedNote) => entries.length > 0 && entries.every(({ out }) => out);

// ---------------------------------------------------------------------------
// Tags
// ---------------------------------------------------------------------------

export const hasTag = (tags: readonly string[], tag: string) => tags.some((one) => norm(one) === norm(tag));

const GENERAL = /^(?:(?:my|the|daily|personal|old|life|food|a) )*(?:journal|diary|log|logs|notes?|days?|entries|memories|misc|stuff|calendar|timeline|things? (?:i|we) did|what (?:i|we) did)\b[^\p{L}]*$/iu;
/** What the days under a title are tagged with: "Japan trip 2018" says something about them, "Journal 2018" does not. */
export function tagOf(title: string | null): string | null {
  const tag = (title ?? "").replace(/[:#]/g, " ").replace(/\s+/g, " ").trim().toLowerCase().slice(0, 50).trim();
  return tag === "" || GENERAL.test(tag) || !/\p{L}{3,}/u.test(tag) ? null : tag;
}

/** The tags an entry comes in with. */
export const tagsOn = ({ tags, off }: Pick<ReviewedEntry, "tags" | "off">) => tags.filter((tag) => !hasTag(off, tag));
/** What it says for their details. */
export const detailsOn = (entry: Pick<ReviewedEntry, "tags" | "off" | "details">) => entry.details.filter(({ tag }) => hasTag(tagsOn(entry), tag));

/** Every tag in the parts that come in, and on how many entries it is, the most frequent first. None, for one that is off everywhere. */
export function allTags(notes: readonly ReviewedNote[]): { tag: string; count: number }[] {
  const found = new Map<string, { tag: string; count: number }>();
  for (const { tags, off } of notes.flatMap(({ entries }) => entries.filter(({ out }) => !out))) {
    for (const tag of tags) {
      const its = found.get(norm(tag)) ?? { tag, count: 0 };
      found.set(norm(tag), { ...its, count: its.count + (hasTag(off, tag) ? 0 : 1) });
    }
  }
  return [...found.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

/** Takes a tag off every entry, or puts it back on those it was on. */
export const switchTag = (notes: readonly ReviewedNote[], tag: string, isOn: boolean): ReviewedNote[] =>
  notes.map((note) => ({
    ...note,
    entries: note.entries.map((entry) => (hasTag(entry.tags, tag) ? { ...entry, off: [...entry.off.filter((one) => norm(one) !== norm(tag)), ...(isOn ? [] : [tag])] } : entry)),
  }));

/** Gives an entry the tags that were typed. Those that are off everywhere stay with it, unless they are typed again. */
export const withTags = ({ tags, off }: Pick<ReviewedEntry, "tags" | "off">, typed: readonly string[]) => {
  const stillOff = off.filter((tag) => !hasTag(typed, tag));
  return { tags: [...typed, ...tags.filter((tag) => hasTag(stillOff, tag))], off: stillOff };
};

const isMe = (name: string) => /^(?:i|me|my ?self)$/i.test(name);

const setOf = ({ set }: ReadDetail) => set ?? 0;
const isOf = (tag: string, set: number) => (one: ReadDetail) => norm(one.tag) === norm(tag) && setOf(one) === set;

/** Of how many things with a tag something is said, as their numbers: the scarf, and the record. There is always one to fill in. */
export function setsIn(details: readonly ReadDetail[], tag: string): number[] {
  const sets = [...new Set(details.filter((one) => norm(one.tag) === norm(tag)).map(setOf))].sort((a, b) => a - b);
  return sets.length > 0 ? sets : [0];
}

/** What is said for one detail of one of the things with a tag. */
export const saidFor = (details: readonly ReadDetail[], tag: string, set: number, name: string) => details.filter((one) => isOf(tag, set)(one) && norm(one.detail) === norm(name));

/** Puts what was typed for a detail in place of what was said there. People have commas between them, and anything else is one text. */
export function withDetail(details: readonly ReadDetail[], tag: string, set: number, its: readonly Pick<TagDetailDTO, "name" | "kind">[], name: string, typed: string): ReadDetail[] {
  const others = details.filter((one) => !isOf(tag, set)(one));
  const said = its.flatMap((detail) => {
    if (detail.name !== name) return saidFor(details, tag, set, detail.name);
    const words = (detail.kind === "person" ? typed.split(",") : [typed]).map((one) => one.trim()).filter(Boolean);
    return words.map((one): ReadDetail => ({ tag, detail: name, kind: detail.kind, words: detail.kind === "person" && isMe(one) ? "me" : one, set }));
  });
  return [...others, ...said];
}

/** The entries of everything that is to come in, ready for the file. */
export const entriesOf = (notes: readonly ReviewedNote[]): NoteEntry[] =>
  notes.flatMap(({ key, entries }) =>
    entries.flatMap((entry, at): NoteEntry[] => {
      const { out, off: _, ...its } = entry;
      return out ? [] : [{ ...its, tags: tagsOn(entry), details: detailsOn(entry), id: `${key}:${at}` }];
    }),
  );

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

type Name = Pick<FoundName, "kind" | "medium" | "name">;
const isIt = (one: Name, name: Name) => one.kind === name.kind && one.medium === name.medium && norm(one.name) === norm(name.name);
/** Whoever a detail of a tag names, and where. A gift for Mom has her name in it, whether she was there or not. */
const nameOf = ({ kind, words }: ReadDetail): Name[] => ((kind === "person" || kind === "place") && !isMe(words) && norm(words) !== "us" ? [{ kind, medium: null, name: words }] : []);

/** Every person, place and title in the parts that come in, and in how many entries, the most frequent first. */
export function namesIn(notes: readonly ReviewedNote[]): FoundName[] {
  const found: FoundName[] = [];
  for (const entry of notes.flatMap(({ entries }) => entries.filter(({ out }) => !out))) {
    const names: Name[] = [...entry.links, ...detailsOn(entry).flatMap(nameOf)].filter(({ kind }) => kind !== "dish");
    for (const { kind, medium, name } of names.filter((one, at) => names.findIndex((other) => isIt(other, one)) === at)) {
      const before = found.find((one) => isIt(one, { kind, medium, name }));
      if (before) before.count++;
      else found.push({ kind, medium, name, count: 1 });
    }
  }
  return found.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/** Calls something by another name wherever it came up, or takes it out everywhere. The words of the notes stay as they are. */
export function renameAll(notes: readonly ReviewedNote[], name: FoundName, to: string | null): ReviewedNote[] {
  const isNamed = (said: ReadDetail) => nameOf(said).some((one) => isIt(one, name));
  return notes.map((note) => ({
    ...note,
    entries: note.entries.map((entry) => {
      const links = entry.links.flatMap((link) => (isIt(link, name) ? (to === null ? [] : [{ ...link, name: to }]) : [link]));
      const details = entry.details.flatMap((said) => (isNamed(said) ? (to === null ? [] : [{ ...said, words: to }]) : [said]));
      return {
        ...entry,
        // Two names that are one now are in an entry once, and once in each detail. Whoever was there is not mentioned as well.
        links: links.filter((link, at) => links.findIndex((other) => other.role === link.role && isIt(other, link)) === at && (link.role !== "mentioned" || !links.some((other) => other.role !== "mentioned" && isIt(other, link)))),
        details: details.filter((said, at) => details.findIndex((other) => other.tag === said.tag && setOf(other) === setOf(said) && other.detail === said.detail && norm(other.words) === norm(said.words)) === at),
      };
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
