import { z } from "zod";
import { type LinkDetail, type LinkRole, PROGRESS, REACTIONS } from "./links.ts";
import { MAX_JOURNAL_LENGTH, SAID_MEDIA } from "./sessions.ts";
import type { DetailKind } from "./tags.ts";
import { type ThingKind, WORK_MEDIA, type WorkMedium } from "./things.ts";

/**
 * Old notes that say what happened on a day. The app finds the parts of a note
 * and their dates (see datedNotes.ts), a model reads each part, and what it
 * makes of them is put right by hand before any of it is imported.
 */

/** One part of a note, with its date as exactly as the note says it. Without a year that is "05-12", or "05" for a month. */
export const oldNote = z.strictObject({
  date: z.string().regex(/^(?:\d{4}(?:-\d{2}(?:-\d{2})?)?|\d{2}(?:-\d{2})?)$/, "Expected a date"),
  text: z.string().trim().min(1).max(MAX_JOURNAL_LENGTH),
});
export type OldNote = z.infer<typeof oldNote>;

/** Numbers that differ for different texts, for telling them apart. No secret is kept with it (this is cyrb53). */
function hashOf(text: string): string {
  let [one, two] = [0xdeadbeef, 0x41c6ce57];
  for (const letter of text) {
    const code = letter.codePointAt(0) ?? 0;
    one = Math.imul(one ^ code, 2654435761);
    two = Math.imul(two ^ code, 1597334677);
  }
  one = Math.imul(one ^ (one >>> 16), 2246822507) ^ Math.imul(two ^ (two >>> 13), 3266489909);
  two = Math.imul(two ^ (two >>> 16), 2246822507) ^ Math.imul(one ^ (one >>> 13), 3266489909);
  return (4294967296 * (2097151 & two) + (one >>> 0)).toString(36);
}

/** What a part of a note is known by, made of its date and its own words, so that it is recognized when it is pasted again. Its entries are this with a number behind it. */
export const noteKey = ({ date, text }: OldNote) => `note:${date}:${hashOf(text.toLowerCase().replace(/\s+/g, " ").trim())}`;
/** Whether an entry of a file is what somebody wrote about a day, by its id. The others in such a file are lines of a list. */
export const isOfNote = (id: string) => id.startsWith("note:");

/** Asks which parts of a note came in before. */
export const knownNotesRequest = z.strictObject({ keys: z.array(z.string().min(1).max(100)).max(10_000) });
export interface KnownNotesDTO {
  known: string[];
}

const reaction = z.enum(REACTIONS).nullable();
const tasted = z.array(z.object({ name: z.string(), reaction }));

/** What a model fills in about one part of a note. A form with a place for everything is easier on a small one than a list of links, and done four times as fast. */
export const extractedNote = z.object({
  entries: z.array(
    z.object({
      title: z.string(),
      people: z.array(z.string()),
      how: z.enum(SAID_MEDIA).nullable(),
      place: z.object({ name: z.string(), reaction }).nullable(),
      ate: tasted,
      drank: tasted,
      works: z.array(z.object({ name: z.string(), what: z.enum(WORK_MEDIA), progress: z.enum(PROGRESS).nullable(), reaction })),
    }),
  ).min(1),
});
export type ExtractedNote = z.infer<typeof extractedNote>;

/** When each thing that was found in a note was, by its number, with the words of the note that say so. A note speaks of other days too. */
export const saidWhen = z.object({ statements: z.array(z.object({ number: z.number().int(), words: z.string(), when: z.enum(["today", "before", "later", "never"]) })) });
export type SaidWhen = z.infer<typeof saidWhen>["statements"][number];

/** Who a long note names, or which places: a bare list. Nothing a small model does as thoroughly. Asked to say more about each, it stops after the first few, and in one list with everything else it leaves some out. */
export const listedNames = z.object({ names: z.array(z.string()) });
/** Everything else a long note names, in bare lists. */
export const namedInNote = z.object({
  food: z.array(z.string()),
  drinks: z.array(z.string()),
  films: z.array(z.string()),
  books: z.array(z.string()),
  music: z.array(z.string()),
  games: z.array(z.string()),
});
export type NamedInNote = z.infer<typeof namedInNote>;

/** How the writer and somebody a note names had to do with each other on its day. Not everything with a name of its own is somebody. */
export const COMPANY = ["together", "call", "video", "message", "apart", "another day", "only named", "a pet", "a business"] as const;
/** For each person a note names, by their number: the words that tell of them, what they did, and how the writer had to do with them. */
export const saidCompany = z.object({ people: z.array(z.object({ number: z.number().int(), words: z.string(), did: z.string(), how: z.enum(COMPANY) })) });
export type Company = (typeof COMPANY)[number];

/** Who or what a name in a note is. "famous" is somebody the writer knows of and has never met: an author, an actor. */
export const WHO_IT_IS = ["famous", "someone they know", "a character", "an animal", "no person"] as const;
/** For each name in a note, by its number: the words that tell of them, and who or what that is. */
export const saidWho = z.object({ people: z.array(z.object({ number: z.number().int(), words: z.string(), is: z.enum(WHO_IT_IS) })) });
export type WhoItIs = (typeof WHO_IT_IS)[number];

/** How the writer of a long note found something in it. */
export const FOUND = [...REACTIONS, "not said"] as const;
/** For each dish and title of a long note, by its number: the words that say how it was, and what they come to. */
export const saidFound = z.object({ things: z.array(z.object({ number: z.number().int(), words: z.string(), how: z.enum(FOUND) })) });

/** What a long note is about, in its order: the main things its writer did that day, each with the words it begins with in the note. */
export const mainThings = z.object({ things: z.array(z.object({ words: z.string(), title: z.string() })) });
export type MainThing = z.infer<typeof mainThings>["things"][number];

/** Which notes of a day are about the same thing: for each, what it is about and the number of an earlier one about that. */
export const notesTogether = z.object({ notes: z.array(z.object({ number: z.number().int(), about: z.string(), same: z.number().int().nullable() })) });

/** Who, where or what an entry is about, by name. */
export interface ReadLink {
  role: LinkRole;
  kind: ThingKind;
  name: string;
  /** Only for a film, a book and the like: which of those it is. */
  medium: WorkMedium | null;
  detail: LinkDetail;
  /** A place that is a whole town: "Flew to Denver". */
  isTown?: true;
  /** Somebody known to everybody, like the author of a book, and not to the writer. */
  isPublic?: true;
  /** Who somebody is to the writer, where the note says so: "my cousin Thaddeus". */
  relationship?: string;
}

/** What a note says for one detail of a tag: a few words, or a name. Who or what that is in the log is not known yet. */
export interface ReadDetail {
  tag: string;
  detail: string;
  kind: DetailKind;
  words: string;
  /** Which of several things with that tag it is said of, counted from 0. Left out for the first. */
  set?: number;
}

/** An entry as it was read. Its text is always the note's own words. */
export interface ReadEntry {
  title: string | null;
  body: string | null;
  links: ReadLink[];
  tags: string[];
  /** What it says for the details of those tags. */
  details: ReadDetail[];
}

/** A part of a note as it stands, for when nothing reads it or there is nothing to make of it. A short one is its own title. */
export function asWritten(text: string): ReadEntry {
  const isShort = text.length <= 80 && !text.includes("\n");
  return { title: isShort ? text.replace(/[.,;]+$/, "") : null, body: isShort ? null : text, links: [], tags: [], details: [] };
}

/** An entry out of a dated note, once it is put right. */
export interface NoteEntry extends ReadEntry {
  /** The key of its part of the note, and which of its entries it is. */
  id: string;
  date: string;
}

/** What was read out of one part of a note. */
export interface ReadNote {
  entries: ReadEntry[];
}
