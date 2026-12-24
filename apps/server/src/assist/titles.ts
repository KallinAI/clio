import type { WorkMedium } from "@forget-me-not/schema";
import { words } from "./match.ts";

/**
 * Whether a question names a book, a film or another work. Many are called
 * something people say every day ("Home", "One Day", "The Party"), and a log
 * with a library in it has hundreds of them. So a title counts only where it
 * stands like one: after "read" or "how was", in quotes, or with its capitals
 * where a person or a place would not be.
 */

/**
 * How much it stands like one: "sure" when nothing else can be meant, "likely"
 * when a place or a dish would fit as well, "maybe" when only its capitals say so.
 */
export type TitleFit = "maybe" | "likely" | "sure";
export interface TitleFound {
  fit: TitleFit;
  /** Where it stands in the question, with a "the" in front of it. */
  from: number;
  to: number;
  /** How many words it has. */
  length: number;
}

interface Token {
  word: string;
  text: string;
  from: number;
  to: number;
}

/** The words of a text as `words` has them, with where each stands. */
export const tokens = (text: string): Token[] =>
  [...text.matchAll(/[\p{L}\p{N}\p{M}]+(?:['’][\p{L}\p{N}\p{M}]+)*/gu)].flatMap((found) => words(found[0]).map((word) => ({ word, text: found[0], from: found.index, to: found.index + found[0].length })));

/** What is done with each sort of work. You do not see a book, so "when did I last see Emma" is about her. */
const DONE_WITH: [RegExp, TitleFit, readonly WorkMedium[]][] = [
  [/\b(?:re-?)?read(?:ing)?$/i, "sure", ["book"]],
  [/\b(?:re-?)?watch(?:ed|ing)?$/i, "sure", ["movie", "tv"]],
  [/\b(?:re-?)?listen(?:ed|ing)? to$/i, "sure", ["album", "song", "podcast", "book"]],
  [/\b(?:re-?)?play(?:ed|ing)?$/i, "sure", ["game", "album", "song"]],
  [/\b(?:see|saw|seen|seeing)$/i, "likely", ["movie", "tv"]],
];
/** Only a work is finished, given up on, or called a book. */
const ONLY_WORKS =
  /\b(?:finish(?:ed|ing)?|start(?:ed|ing)?|beg(?:in|an|un)|(?:give|gave|given|giving) up on|abandon(?:ed)?|quit|(?:book|novel|audiobook|movie|film|show|series|game|album|song|podcast)(?: called)?)$/i;
/** What is said about anything there is. */
const ANYTHING_AT_ALL =
  /\b(?:(?:dis)?liked?|loved?|enjoy(?:ed)?|hated?|(?:think|thought) (?:of|about)|how (?:is|was)|recommend(?:ed)?|suggest(?:ed)?|t(?:old|ell) (?:me|us) about|add(?:ed)?|put|tick(?:ed)? off|cross(?:ed)? off|check(?:ed)? off)$|^(?:is|was)$/i;
/** After one of these comes a person or a place, however it is written. */
const SOMEONE_OR_SOMEWHERE =
  /\b(?:to|in|into|at|on|near|from|around|outside|inside|with|without|and|or|for|by|via|through|towards?|past|been|left|reach(?:ed)?|visit(?:ed|ing)?|call(?:ed|ing)?|phoned?|text(?:ed|ing)?|messaged?|facetimed?|met|meet(?:ing)?|see|saw|seen|seeing|hug(?:ged)?|help(?:ed)?|tell|told|ask(?:ed)?)$/i;
/** They ask for the thing itself: in "what did I read on the beach" nothing after the verb is what was read. */
const ASKS_WHICH = /^(?:what|which|whose|how many (?!times))/i;

const capital = (text: string) => /^[\p{Lu}\p{N}]/u.test(text);

/** With its capitals, where the question does not start with it anyway. */
function inCapitals(own: readonly Token[], said: readonly Token[], at: number, question: string): boolean {
  if (question === question.toUpperCase()) return false;
  const telling = own.map((token, index) => ({ title: token.text, asked: said[at + index]?.text ?? "", first: at + index === 0 })).filter(({ title }) => /^\p{Lu}/u.test(title));
  return telling.some(({ first }) => !first) && telling.every(({ asked, first }) => first || capital(asked));
}

/** A title in a question. Null when it is not there, or only by its words. */
export function findTitle(question: string, said: readonly Token[], title: string, medium?: WorkMedium): TitleFound | null {
  const own = tokens(title);
  const [first] = own;
  if (!first) return null;
  let best: TitleFound | null = null;
  const better = (fit: TitleFit) => !best || FITS.indexOf(fit) > FITS.indexOf(best.fit);
  for (let at = 0; at + own.length <= said.length; at++) {
    if (!own.every((token, index) => said[at + index]?.word === token.word)) continue;
    const [start, end] = [said[at] as Token, said[at + own.length - 1] as Token];
    const fit = fitAt(question, said, own, at, start, end, medium);
    if (!fit || !better(fit)) continue;
    const the = /\bthe\s+$/i.exec(question.slice(0, start.from));
    best = { fit, from: the ? the.index : start.from, to: end.to, length: own.length };
  }
  return best;
}
const FITS: readonly TitleFit[] = ["maybe", "likely", "sure"];

function fitAt(question: string, said: readonly Token[], own: readonly Token[], at: number, start: Token, end: Token, medium?: WorkMedium): TitleFit | null {
  const before = question.slice(0, start.from).replace(/\bthe\s+$/i, "").trimEnd();
  const after = question.slice(end.to);
  if (/["“”‘']$/.test(before) && /^[?!.,]?["”’']/.test(after)) return "sure";
  // Nothing but the title.
  if (before === "" && /^\W*$/.test(after)) return "sure";
  // "Emma's birthday", "Emma and I".
  if ((/['’]s$/i.test(end.text) && !/['’]s$/i.test(own.at(-1)?.text ?? "")) || /^\s+and (?:i|me)\b/i.test(after)) return null;
  const capitals = inCapitals(own, said, at, question);
  if (!ASKS_WHICH.test(question) || /\b(?:think|thought) (?:of|about)$/i.test(before)) {
    const done = DONE_WITH.find(([verb]) => verb.test(before));
    if (done && (!medium || medium === "other" || done[2].includes(medium))) return done[1];
    if (!done && ONLY_WORKS.test(before)) return "sure";
    if (!done && ANYTHING_AT_ALL.test(before)) return "likely";
  }
  return capitals && !SOMEONE_OR_SOMEWHERE.test(before) ? "maybe" : null;
}
