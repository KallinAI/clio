import { parted, POINTS_BACK } from "./besides.ts";
import { literally, SMALL, words } from "./match.ts";
import { asks, bare, isSameWord, type KnownList, listSaid, PLEASE, PUTS, SAYS_LIST, sentencesOf } from "./wishes.ts";

/**
 * Lists that fill themselves from a tag. Nothing is put on one, so "add a blanket
 * for Mom to my gifts list" is something for the log: an entry in those words with
 * that tag, which is on the list by itself. Rules find it, and no model is asked.
 */

export interface FilledList {
  name: string;
  tag: string;
}

/** Something that becomes an entry of its own. */
export interface LoggedThing {
  /** What it is, in their words: "A blanket for Mom". */
  words: string;
  /** What its details are read from. "The scarf she gave me" needs what was told before it. */
  said: string;
}

/** What a sentence wants on such a list. */
export interface ForTheLog {
  sentence: string;
  /** What else the sentence tells of the day. */
  day: string;
  tag: string;
  things: LoggedThing[];
  /** What was told just before, when that is what goes there: "Dana gave me a scarf. Put it on my gifts list." */
  before: string | null;
}

/** It goes by a word for what was just said, or is the evening they tell of. */
const IT = /^(?:it|that|this|them|these|those|(?:that|this) one|both|all of (?:it|that|them)|today|tonight|this (?:morning|afternoon|evening))$/i;
/** "That one goes on the wine list" says the same as "put that one on the wine list". */
const GOES_ON = /(^|[,;:–—]\s+|\s-\s+|\s(?:and|so|then)\s+(?=(?:it|that|this|those|these|they)\b))(?:(?:and|so|then)\s+)?((?:(?![,;:–—]\s|\s-\s).)+?)\s+(?:goes|go|belongs?|should (?:go|be))\s+(?=(?:on|onto|in|into)\s+(?:my|the|our)\b)/i;

const capital = (text: string) => text.replace(/^\p{Ll}/u, (letter) => letter.toUpperCase());
const asSentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);

/** "A blanket for Mom and a book for Dad" are two: each says whom it is for. A hat and a scarf for one person stay together. */
function eachOf(what: string): string[] {
  const parts = what.split(/\s*[,;]\s+(?:and\s+)?|\s+(?:and|&)\s+/i).filter(Boolean);
  const isEach = parts.length > 1 && ["for", "from", "at", "with", "by"].some((word) => parts.every((part) => new RegExp(`\\S\\s+${word}\\s+\\S`, "i").test(part)));
  return (isEach ? parts : [what]).map(bare).filter(Boolean);
}

/** The things they name, each with what it takes to understand it. What they say about it right after stays with the last one. */
export const thingsIn = (what: string, before: readonly string[], remark = ""): LoggedThing[] =>
  eachOf(what).map((one, at, all) => {
    const its = capital(at === all.length - 1 ? `${one}${remark}` : one);
    return { words: its, said: POINTS_BACK.test(one) ? [...before.filter(Boolean), its].map(asSentence).join(" ") : its };
  });

/** After the list something new begins: "then drinks with Dana". Anything else is about what was just put there, unless it tells of more. */
const THEN = /^[\s,;]*(?:and\s+)?(?:then|after|afterwards|later)\b/i;
const AND = /^[\s,;]*(?:and|also)\b/i;
/** What stood between it and the rest. */
const JOINT = /^[\s,;:–—-]+(?:(?:and|then|also)\s+)*/i;
const LEADS_UP = new RegExp(`[\\s,;:–—-]*(?<![\\p{L}\\p{N}])${PLEASE}$`, "iu");

/** What a note wants on the lists that fill themselves. */
export function forTheLog(text: string, lists: readonly KnownList[], filled: readonly FilledList[]): ForTheLog[] {
  if (filled.length === 0) return [];
  const own = filled.map((list) => ({ ...list, ranked: false, ticksOff: false, suggests: null }));
  const all = [...own, ...lists];
  const sentences = sentencesOf(text);
  const found: ForTheLog[] = [];
  for (const [at, sentence] of sentences.entries()) {
    if (!asks(sentence, all)) continue;
    const { phrase, among } = listSaid({ text: sentence, sentences: [sentence], note: null }, all);
    // One that things are put on comes first when either may be meant: "the gift list" is the one for ideas.
    const on = among?.length === 1 ? own.find((list) => list === among[0]) : undefined;
    // "My gift ideas" are no gifts yet.
    if (!phrase || !on || !words(phrase).every((word) => SMALL.has(word) || words(on.name).some((other) => isSameWord(other, word)))) continue;
    const list = literally(phrase.trim()).replace(/\s+/g, "\\s+");
    const before = sentences.slice(0, at);

    const under = new RegExp(`^(?:(?:my|the|our)\\s+)?${list}(?:\\s*lists?)?\\s*:\\s*(.+)$`, "iu").exec(sentence)?.[1];
    if (under !== undefined) {
      const things = thingsIn(under, before);
      if (things.length > 0) found.push({ sentence, day: "", tag: on.tag, things, before: null });
      continue;
    }
    const asking = sentence.replace(GOES_ON, (_, lead: string, what: string) => `${lead}put ${what} `);
    const put = new RegExp(
      `${PUTS.source}\\s+((?:(?!${PUTS.source}).)+?)\\s+(?:on|to|onto|in|into)\\s+(?:(?:my|the|our)\\s+)?(?:list\\s+(?:of|for)\\s+)?${list}(?![\\p{L}\\p{N}])(?:\\s*lists?\\b)?(?:\\s+(?:too|please|pls|as well)\\b)?`,
      "iu",
    ).exec(asking);
    const what = bare(put?.[1] ?? "");
    // "Put the gifts in the car" and "add oil to the car" speak of no list, even when one is called that.
    if (!put || what === "" || !(SAYS_LIST.test(sentence) || (/\badd\b/i.test(sentence) && /s$/i.test(phrase.trim())))) continue;

    const [lead, tail] = [asking.slice(0, put.index), asking.slice(put.index + put[0].length)];
    const tells = (piece: string) => parted(piece, { names: [what], phrase }).day !== "";
    // All of what comes before it or nothing, so that no word of theirs gets lost.
    const told = tells(lead + put[0]) ? lead.replace(LEADS_UP, "").trim() : "";
    const after = /[\p{L}\p{N}]/u.test(tail) ? tail : "";
    const end = /[.!?…]+$/.exec(sentence)?.[0] ?? "";
    const dayOf = (...pieces: string[]) => {
      const day = pieces.filter(Boolean).join(", ");
      return day === "" || /[.!?…]$/.test(day) ? day : `${day}${end}`;
    };
    if (IT.test(what)) {
      const day = dayOf(told, after.replace(JOINT, ""));
      const last = found.at(-1);
      const earlier = last && last.day === "" && last.sentence === before.at(-1) ? "" : (before.at(-1) ?? "");
      // "Put tonight on the date nights list: dinner at Luna Rossa."
      const meant = told || (/^\s*:/.test(after) ? day : "") || earlier || day;
      if (meant !== "") found.push({ sentence, day, tag: on.tag, things: [], before: meant });
      continue;
    }
    const isNext = THEN.test(after) || (AND.test(after) && tells(put[0] + after));
    const day = dayOf(told, isNext ? after.replace(JOINT, "") : "");
    found.push({ sentence, day, tag: on.tag, things: thingsIn(what, [...before, dayOf(told)], isNext ? "" : after), before: null });
  }
  return found;
}

/** The note without what is an entry of its own, or only says that something goes on such a list. */
export const withoutLogged = (text: string, logged: readonly ForTheLog[]): string =>
  logged.length === 0
    ? text
    : logged
        .reduce((left, { sentence, day }) => left.replace(sentence, () => day), text)
        .replace(/[ \t]{2,}/g, " ")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
