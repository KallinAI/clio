import { type CheckedWish, type ReadLink, wishExtraction } from "@clio/schema";
import type { StoredExchange } from "../db/schema.ts";
import { inOwnWords } from "../placing.ts";
import { norm } from "./match.ts";
import { type LogNames, readParts, toldIn } from "./oldNote.ts";
import type { DayMaterial } from "./prompt.ts";
import type { Assistant, AssistantProblem } from "./provider.ts";
import { asker } from "./read.ts";
import { type OwnTag, partOfTag, whichTags } from "./tagging.ts";
import { checkWishes, type KnownList, linesThatAsk, wishRequest, withoutWishes } from "./wishes.ts";

/**
 * Has a model read a note of yours: first what it wants on a list, by itself,
 * and then what happened, in the small form that old notes are read with. No
 * database. The words of an entry are always your own, and none of them get lost.
 */

/** One entry a note comes to. */
export interface NotePart {
  title: string | null;
  body: string | null;
  tags: string[];
  links: ReadLink[];
  /** Its share of your words, which the title or the text has. */
  words: string;
  /** What a meal out left open: "Where was the dinner?" */
  where: string | null;
  /** Who comes up in it, but from another day as it seems. */
  setAside: string[];
}

export interface NoteReading {
  /** None when the note says nothing apart from what goes on a list. */
  parts: NotePart[];
  wishes: CheckedWish[];
}

/** The tags you wrote yourself, spelled the way you spell them elsewhere. */
const tagsIn = (words: string, inUse: readonly string[]) => [
  ...new Set([...words.matchAll(/(?<![\p{L}\p{N}&#/])#(\p{L}[\p{L}\p{N}_-]{0,59})/gu)].map(([, tag = ""]) => inUse.find((other) => norm(other) === norm(tag)) ?? tag)),
];

export async function readNote(
  assistant: Assistant,
  { date, text }: { date: string; text: string },
  log: LogNames & { lists: KnownList[]; inUse: OwnTag[] },
  transcript: StoredExchange[] = [],
): Promise<NoteReading> {
  const whole: DayMaterial = { date, journal: text, notes: [], photos: [], events: [], saved: [], turnedDown: [], asked: [], ...log };
  let wishes: CheckedWish[] = [];
  let rest = text;
  const lines = linesThatAsk(whole);
  if (lines.length > 0) {
    // When nothing can be made of the answer, the note is read with everything in it, as if nobody had asked about lists.
    const picked = await asker(assistant, transcript)
      .ask(wishRequest(lines, log.lists), wishExtraction)
      .catch((problem: AssistantProblem) => {
        if (!problem.invalid) throw problem;
        return null;
      });
    if (picked) {
      wishes = checkWishes(picked.reply.items, lines, whole);
      rest = withoutWishes(whole, lines, wishes).rest.journal;
      if (rest === "" && wishes.length > 0) return { parts: [], wishes };
    }
  }

  const whatIs = (words: string, title: string | null, { links = [], where = null, setAside = [] }: Partial<Pick<NotePart, "links" | "where" | "setAside">> = {}): NotePart => {
    const own = inOwnWords(words);
    return { title: own.title ?? (title || null), body: own.body, tags: tagsIn(words, log.tags), links, words, where, setAside };
  };
  const told = toldIn(rest);
  const { title, parts: found } = told === "" ? { title: null, parts: [] } : await readParts(assistant, { date, text }, log, { told, transcript });
  // "Lunch with Dana, then a film with Sam" is one sentence for two entries. Then each needs a title that is only about itself.
  const isShared = found.length > 1 && found.some(({ words }) => words === "");
  const parts = found.map(({ title: its, words, ...more }): NotePart => (isShared ? { title: its, body: words || null, tags: tagsIn(words, log.tags), words, links: more.links, where: more.where, setAside: more.setAside } : whatIs(words, its, more)));
  if (parts.length === 0) parts.push(whatIs(text, title));

  const about = parts.map((part) => ({ title: part.title, words: part.words, names: part.links.map(({ name }) => name) }));
  for (const tagged of await whichTags(assistant, rest, log.inUse, transcript)) {
    const part = parts[partOfTag(tagged, about)];
    // "Saw Megalopolis at the Music Box": the reading has it as a film, so it was no concert.
    const isFilm = norm(tagged.tag) === "concert" && part?.links.some(({ role, name }) => role === "watched" && norm(tagged.words).includes(norm(name)));
    if (part && !isFilm && !part.tags.some((tag) => norm(tag) === norm(tagged.tag))) part.tags.push(tagged.tag);
  }
  return { parts, wishes };
}
