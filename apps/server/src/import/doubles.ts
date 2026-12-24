import { type ImportEntry, isOfNote, type LinkRole, PASTED_SOURCE, PHOTOS_SOURCE, TIMELINE_SOURCE } from "@forget-me-not/schema";

/**
 * Telling an entry of a file from the ones there are. What it is about does not
 * say it all: breakfast with Pat and dancing with Pat are both "with Pat" that
 * day. So what somebody wrote counts as well, and whatever is in no entry word
 * for word is brought in or asked about, never left out without a word.
 */

/** What is done once, or again. That somebody was there, or where it was, goes for several things in one day. */
const DEEDS: readonly LinkRole[] = ["ate", "drank", "watched", "read", "listened", "played"];
export const isDeed = (links: readonly { role: string }[]) => links.some(({ role }) => (DEEDS as readonly string[]).includes(role));

/** Entries of these are put together from facts, and nobody wrote what they say. */
const FROM_FACTS: readonly string[] = [PHOTOS_SOURCE, TIMELINE_SOURCE, "goodreads"];

/** What somebody wrote in an entry of a file. */
export function ownWords(source: string | null, { id, title, body }: Pick<ImportEntry, "id" | "title" | "body">): string[] {
  if (source !== null && FROM_FACTS.includes(source)) return [];
  // The title of a note is somebody else's as soon as there is more to it, and a line of a list is called "Read" and the book.
  const its = source !== PASTED_SOURCE ? [title, body] : [isOfNote(id) ? (body ?? title) : body];
  return its.flatMap((words) => (words?.trim() ? [words] : []));
}

const MARKS = /^[.,;:!?"“”'()[\]…–—-]+|[.,;:!?"“”'()[\]…–—-]+$/g;
/** Only the words of a text, with a space around each. Capitals, line breaks and the marks around a word tell no two apart. */
const plainly = (text: string) => ` ${text.toLowerCase().replace(/[‘’]/g, "'").split(/\s+/).map((word) => word.replace(MARKS, "")).filter(Boolean).join(" ")} `;

/** Whether an entry has all of these words in it already, one after the other. */
export function hasWords({ title, body }: { title: string | null; body: string | null }, words: readonly string[]): boolean {
  const its = plainly(title ?? "") + plainly(body ?? "");
  return words.every((one) => its.includes(plainly(one)));
}
