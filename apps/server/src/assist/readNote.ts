import { type AskedList, type CheckedWish, extractedList, type ReadLink, wishExtraction } from "@clio/schema";
import type { ZodType } from "zod";
import type { StoredExchange } from "../db/schema.ts";
import { inOwnWords } from "../placing.ts";
import { readDetails, type SaidDetail, withDetails } from "./details.ts";
import { type FilledList, forTheLog, withoutLogged } from "./filled.ts";
import { norm } from "./match.ts";
import { asksForList, checkList, listOfTagged, listRequest, withoutList } from "./newLists.ts";
import { type LogNames, readParts, toldIn } from "./oldNote.ts";
import type { DayMaterial } from "./prompt.ts";
import type { Assistant, AssistantProblem, AssistantRequest } from "./provider.ts";
import { asker } from "./read.ts";
import { type OwnTag, partOfTag, whichTags } from "./tagging.ts";
import { checkWishes, type KnownList, linesThatAsk, oneListEach, wishRequest, withoutWishes } from "./wishes.ts";

/**
 * Has a model read a note of yours: first what it wants on your lists, by itself,
 * and then what happened, in the small form that old notes are read with. No
 * database. The words of an entry are always your own, and none of them get lost.
 */

/** One entry a note comes to. */
export interface NotePart {
  title: string | null;
  body: string | null;
  tags: string[];
  /** What it says for the details of those tags. */
  details: SaidDetail[];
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
  /** A new list it asks for. */
  list: AskedList | null;
  /** It says nothing but that there should be such a list, so once there is one it has been seen to. */
  onlyList: boolean;
}

/** The tags you wrote yourself, spelled the way you spell them elsewhere. */
const tagsIn = (words: string, inUse: readonly string[]) => [
  ...new Set([...words.matchAll(/(?<![\p{L}\p{N}&#/])#(\p{L}[\p{L}\p{N}_-]{0,59})/gu)].map(([, tag = ""]) => inUse.find((other) => norm(other) === norm(tag)) ?? tag)),
];

export async function readNote(
  assistant: Assistant,
  { date, text }: { date: string; text: string },
  log: LogNames & { lists: KnownList[]; filled?: FilledList[]; inUse: OwnTag[] },
  transcript: StoredExchange[] = [],
): Promise<NoteReading> {
  // When nothing can be made of an answer about lists, the note is read with everything in it, as if nobody had asked.
  const askAbout = async <T>(request: AssistantRequest, form: ZodType<T>): Promise<T | null> => {
    try {
      return (await asker(assistant, transcript).ask(request, form)).reply;
    } catch (problem) {
      if (!(problem as AssistantProblem).invalid) throw problem;
      return null;
    }
  };
  // What goes on a list that fills itself is something of that day with a tag on it, and becomes an entry.
  const { filled = [] } = log;
  const asOrdinary = filled.map(({ name }) => ({ name, ranked: false, ticksOff: false, suggests: null }));
  const apart = oneListEach(text, [...log.lists, ...asOrdinary]);
  const logged = forTheLog(apart, log.lists, filled);
  let rest = withoutLogged(apart, logged);
  /** The words that the entries of the day share among them. What is put on another list stays in there, since it is no entry. */
  let own = logged.length > 0 ? rest : text;

  const asks = asksForList(rest, [...log.lists, ...asOrdinary]);
  const tagged = asks && listOfTagged(asks, log.inUse);
  const wanted = asks && !tagged && (await askAbout(listRequest(asks), extractedList));
  const list = tagged?.list ?? (asks && wanted ? checkList(wanted, asks) : null);
  const things = [...(tagged ? tagged.things.map((thing) => ({ ...thing, tag: tagged.list.tag ?? "" })) : []), ...logged.flatMap(({ things: its, tag }) => its.map((thing) => ({ ...thing, tag })))];
  for (const sentence of tagged?.after ?? []) rest = rest.replace(sentence, "").trim();
  const onlyList = things.length === 0 && asks !== null && list !== null && withoutList({ ...asks, outright: true }, rest, list) === "";
  if (asks && list) rest = withoutList(asks, rest, list);
  if (tagged) own = rest;

  let wishes: CheckedWish[] = [];
  const whole: DayMaterial = { date, journal: rest, notes: [], photos: [], events: [], saved: [], turnedDown: [], asked: [], ...log };
  // What still speaks of the new list, like "we should make a list of films", wants nothing on another one.
  const lines = linesThatAsk(whole).filter(({ sentences }) => !list || !sentences.includes(asks?.sentences[asks.at] ?? ""));
  const picked = lines.length > 0 ? await askAbout(wishRequest(lines, log.lists), wishExtraction) : null;
  if (picked) {
    wishes = checkWishes(picked.items, lines, whole);
    rest = withoutWishes(whole, lines, wishes).rest.journal;
  }
  const whatIs = (words: string, title: string | null, { links = [], where = null, setAside = [] }: Partial<Pick<NotePart, "links" | "where" | "setAside">> = {}): NotePart => {
    const its = inOwnWords(words);
    return { title: its.title ?? (title || null), body: its.body, tags: tagsIn(words, log.tags), details: [], links, words, where, setAside };
  };
  /** What they want on a list that fills itself, each an entry with its tag. Who is named in one was not there because of that. */
  const inLog = async (): Promise<NotePart[]> => {
    const its: NotePart[] = [];
    for (const { words, said, tag } of things) {
      const details = withDetails(tag, log.inUse);
      const part = whatIs(words, null);
      its.push({ ...part, tags: [...new Set([tag, ...part.tags])], details: details ? await readDetails(assistant, said, details, transcript) : [] });
    }
    return its;
  };
  if (rest === "" && (list || wishes.length > 0 || things.length > 0)) return { parts: await inLog(), wishes, list, onlyList };

  const told = toldIn(rest);
  const { title, parts: found } = told === "" ? { title: null, parts: [] } : await readParts(assistant, { date, text: own }, log, { told, transcript });
  // "Lunch with Dana, then a film with Sam" is one sentence for two entries. Then each needs a title that is only about itself.
  const isShared = found.length > 1 && found.some(({ words }) => words === "");
  const parts = found.map(({ title: its, words, ...more }): NotePart => (isShared ? { title: its, body: words || null, tags: tagsIn(words, log.tags), details: [], words, links: more.links, where: more.where, setAside: more.setAside } : whatIs(words, its, more)));
  if (parts.length === 0) parts.push(whatIs(own, title));

  const about = parts.map((part) => ({ title: part.title, words: part.words, names: part.links.map(({ name }) => name) }));
  const isUsual = (tag: string) => !log.inUse.some((one) => norm(one.name) === norm(tag) && one.about);
  for (const tagged of await whichTags(assistant, rest, log.inUse, transcript, isShared ? [] : parts.map(({ words }) => words))) {
    const part = parts[partOfTag(tagged, about)];
    // "Saw Megalopolis at the Music Box": the reading has it as a film, so it was no concert.
    const isFilm = norm(tagged.tag) === "concert" && isUsual(tagged.tag) && part?.links.some(({ role, name }) => role === "watched" && norm(tagged.words).includes(norm(name)));
    if (part && !isFilm && !part.tags.some((tag) => norm(tag) === norm(tagged.tag))) part.tags.push(tagged.tag);
  }
  // "Dana gave me a scarf. Put it on my gifts list."
  for (const { before, tag } of logged) {
    const part = before === null ? undefined : (parts[partOfTag({ tag, words: before }, about)] ?? parts.at(-1));
    if (part && !part.tags.some((one) => norm(one) === norm(tag))) part.tags.push(tag);
  }
  for (const part of parts) {
    for (const tag of part.tags) {
      const its = withDetails(tag, log.inUse);
      // Two herons in one note were seen in two places.
      const isTwice = part.words !== "" && parts.some((one) => one !== part && one.words !== "" && one.tags.includes(tag));
      if (its) part.details.push(...(await readDetails(assistant, isTwice ? part.words : rest, its, transcript)));
    }
  }
  return { parts: [...parts, ...(await inLog())], wishes, list, onlyList };
}
