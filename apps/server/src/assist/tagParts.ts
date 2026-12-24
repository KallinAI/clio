import { calledBy, type NotedTag, type ReadDetail, type ReadLink } from "@forget-me-not/schema";
import type { StoredExchange } from "../db/schema.ts";
import { readDetails, withDetails } from "./details.ts";
import { onlyGetsSomething } from "./given.ts";
import { norm } from "./match.ts";
import type { Assistant } from "./provider.ts";
import { type OwnTag, partOfTag, theirOwn, whichFit, whichTags } from "./tagging.ts";

/**
 * Puts tags on the entries that a note comes to, and fills in what it says for
 * the details of those. Notes of today and old ones that are pasted get theirs
 * the same way.
 */

/** An entry that a note comes to, as far as its tags go. */
export interface PartToTag {
  title: string | null;
  /** Its share of the words of the note. None, when it shares a sentence with another. */
  words: string;
  links: readonly ReadLink[];
  tags: string[];
  details: ReadDetail[];
}

/** The tags somebody wrote themselves, spelled the way they spell them elsewhere. */
export const tagsIn = (words: string, known: readonly string[]) => [
  ...new Set([...words.matchAll(/(?<![\p{L}\p{N}&#/])#(\p{L}[\p{L}\p{N}_-]{0,59})/gu)].map(([, tag = ""]) => known.find((other) => norm(other) === norm(tag)) ?? tag)),
];

/** The entry that a tag is about, going by the words that say so. */
export const partFor = <T extends PartToTag>(tagged: NotedTag, parts: readonly T[]): T | undefined =>
  parts[partOfTag(tagged, parts.map(({ title, words, links }) => ({ title, words, names: links.map(({ name }) => name) })))];

export function putTag(part: PartToTag, tag: string): void {
  if (!part.tags.some((one) => norm(one) === norm(tag))) part.tags.push(tag);
}

/** Works out what the note is tagged with, and puts each tag on the entry it is about. `isOwnOnly` leaves out the usual tags. */
export async function tagParts(
  assistant: Assistant,
  text: string,
  parts: readonly PartToTag[],
  inUse: readonly OwnTag[],
  transcript: StoredExchange[] = [],
  { aboutPhotos = false, isOwnOnly = false }: { aboutPhotos?: boolean; isOwnOnly?: boolean } = {},
): Promise<void> {
  const isShared = parts.length > 1 && parts.some(({ words }) => words === "");
  const isUsual = (tag: string) => !inUse.some((one) => norm(one.name) === norm(tag) && one.about);
  const isTitled = parts.some(({ links }) => links.some(({ kind }) => kind === "work"));
  const found = isOwnOnly
    ? (await whichFit(assistant, text, theirOwn(inUse), inUse, {}, transcript)).map((tag) => ({ words: text, tag }))
    : await whichTags(assistant, text, inUse, transcript, { parts: isShared ? [] : parts.map(({ words }) => words), aboutPhotos, isTitled });
  for (const tagged of found) {
    const part = partFor(tagged, parts);
    // "Saw Megalopolis at the Music Box": the reading has it as a film, so it was no concert. "Saw the Swift concert" was one.
    const isFilm = norm(tagged.tag) === "concert" && isUsual(tagged.tag) && !/\b(?:concert|gig|recital|live|band|encore)\b/i.test(tagged.words) && part?.links.some(({ role, name }) => role === "watched" && norm(tagged.words).includes(norm(name)));
    if (part && !isFilm) putTag(part, tagged.tag);
  }
}

/** Fills in what the note says for the details of the tags that its entries have. */
export async function detailParts(assistant: Assistant, text: string, parts: readonly PartToTag[], inUse: readonly OwnTag[], transcript: StoredExchange[] = [], people: readonly { name: string; aliases: readonly string[] }[] = []): Promise<void> {
  /** Whatever a note may call them: "Dana Whitfield" is Dana, and "Grandma Jo" most often just grandma. */
  const namesOf = (name: string) => [name, ...people.filter((one) => norm(one.name) === norm(name)).flatMap(({ aliases }) => aliases)].flatMap((one) => [...calledBy(one), ...(/^(?:grand(?:ma|pa)|granny)(?= )/i.exec(one) ?? [])]);
  for (const part of parts) {
    for (const tag of part.tags) {
      const its = withDetails(tag, inUse);
      // Two herons in one note were seen in two places.
      const isTwice = part.words !== "" && parts.some((one) => one !== part && one.words !== "" && one.tags.includes(tag));
      if (its) part.details.push(...(await readDetails(assistant, isTwice ? part.words : text, its, transcript)));
    }
    // "Shopping done: Mom - slippers, Dad - a drill" was no meeting with them. Whoever was called or written to was.
    const isAboutPresents = part.details.some(({ kind, detail }) => kind === "person" && /^(?:from|to)$/i.test(detail.trim()));
    if (isAboutPresents) part.links = part.links.filter(({ role, name, detail }) => role !== "with" || !(detail.medium === undefined || detail.medium === "in_person") || !onlyGetsSomething(namesOf(name), text));
  }
}
