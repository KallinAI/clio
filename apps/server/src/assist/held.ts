import { type DetailKind, TAG_STARTERS } from "@forget-me-not/schema";
import { literally, norm, words } from "./match.ts";

/**
 * Holds single answers of a model for the details of a tag against the note:
 * whether it has these words, whom they mean, and who gave and who got. Used
 * for notes and for questions alike.
 */

export interface TagWithDetails {
  name: string;
  details: readonly { name: string; kind: DetailKind }[];
}

export const KIND_OF_ANSWER: Record<DetailKind, string> = { words: "in a few words", person: "who, by name", place: "the name of the place", dish: "what was eaten or drunk", work: "the title, as the note has it" };

export const aboutOf = (tag: string, detail: string) => TAG_STARTERS.find(({ name }) => norm(name) === norm(tag))?.details?.find(({ name }) => norm(name) === norm(detail))?.about;

/** So few words are an answer. More of them are the note over again. */
const MOST_WORDS = 9;

export const ME = /^(?:i|me|my|mine|myself|the writer|writer)$/i;
export const WE = /^(?:we|us|our|ours|ourselves|(?:all|each|both|every (?:single )?one|everyone|(?:the )?(?:two|three|four|lot)) of us|(?:us|we) (?:all|both|two|three|four))$/i;
/** What says nothing by itself. */
export const NOTHING =
  /^(?:none|nobody|no one|nothing|n\/a|unknown|not (?:said|mentioned|given|stated)|he|she|they|him|her|them|it|his|hers|theirs|this|that|these|those|someone|somebody|who(?:ever)?(?: (?:from|knows))?|no idea(?: .+)?|one|ones|packages?|parcels?|envelopes?|box(?:es)?|bags?|(?:something|everything|stuff|things?|presents?|gifts?)(?: for .+)?|\p{L}+['’]s)$/iu;
const ARTICLE = "(?:(?:a|an|the|some|my|our|his|her|their|that|those|these)\\s+)?(?=\\S)";
/** What only leads up to it: "for Christmas", "needed a new starter", "from my parents", "along the lake". */
const BEFORE = {
  words: new RegExp(`^(?:for\\s+|(?:just\\s+|finally\\s+)?(?:got|needed|needs)\\s+(?=(?:an?|the|some|new|two|my|our)\\s))?${ARTICLE}`, "i"),
  someone: new RegExp(`^(?:(?:for|to|from|by|with|of)\\s+)?${ARTICLE}`, "i"),
  somewhere: new RegExp(`^(?:(?:at|in|along|near|around|by|on|to|from|inside|outside|behind)\\s+)?${ARTICLE}`, "i"),
};
/** Where it was is no part of what it was: "Secret Santa at the office". */
const AT = /\s+at (?:the office|work|home|school|church|the \p{L}+|\p{Lu}\p{L}*['’]s)$/u;

/** What the note says for a detail, without what is around it. */
const bare = (said: string, kind: DetailKind) => {
  const own = said
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^["“'‘]+|["”'’.,;:!?]+$/g, "")
    .replace(kind === "words" ? BEFORE.words : kind === "place" ? BEFORE.somewhere : BEFORE.someone, "")
    .trim();
  return kind === "words" ? own.replace(AT, "") : own;
};

/** "She's always cold" says something about it, and is no answer. "They Might Be Giants" is a name. */
const IS_SENTENCE = /^(?:[Ii]|[Yy]ou|[Hh]e|[Ss]he|[Ii]t|[Ww]e|[Tt]hey)(?:['’]\p{Ll}+)?\s+\p{Ll}/u;
/** Who brought it is no part of what it was: "the Barolo Eric brought". */
const WHO = /\s+(?:\p{Lu}[\p{L}'’-]*|he|she|we|they)$/u;
const BROUGHT_IT =
  /^\s+(?:had\s+)?(?:gave|got|brought|bought|made|sent|found|chose|picked|baked|knit(?:ted)?|sewed|wrote|drew|built|ordered|recommended)(?:\s+(?:me|us|him|her|them|over|along|back|home|for|from|to|at|last|yesterday|today|tonight|was|is|were|are|goes)(?!\p{L})|\s*[.,;:!?)]|\s*$)/iu;
/** "Big Thief brought the house down" is not that: there it is what they brought that comes after. */
function withoutWho(said: string, text: string): string {
  const its = said.replace(WHO, "");
  const at = text.toLowerCase().indexOf(said.toLowerCase());
  return its !== said && at > 0 && /\b(?:the|an?|that|some)\s+$/i.test(text.slice(0, at)) && BROUGHT_IT.test(text.slice(at + said.length)) ? its : said;
}

/** Whether the note has these words only right after such others. */
export function onlyAfter(before: string, said: string, text: string): boolean {
  const count = (pattern: string) => [...text.matchAll(new RegExp(`(?<!\\p{L})${pattern}(?!\\p{L})`, "giu"))].length;
  return count(literally(said)) > 0 && count(literally(said)) === count(`${before}${literally(said)}`);
}

/** "Something for everybody except Dad" is not for him, and "everybody" is nobody once there are names. */
export const EVERYBODY = /^(?:everybody|everyone|all)$/i;
export const isLeftOut = (name: string, text: string) => new RegExp(`\\b(?:except|but not|besides|apart from|other than)(?: for)? (?:my )?${literally(name)}(?!\\p{L})`, "iu").test(text);

/** "Tessa's baby" is not Tessa. */
export const IS_SOMEBODYS = /['’]s\s+\S/;

/** Names that end that way by themselves, and words for several people. */
const ENDS_IN_S = new Set(
  (
    "adams agnes alexis amos andreas andres andrews angus atticus banks barnes boris brooks burns carlos charles chris collins curtis cyrus dallas daniels darius davis demetrius denis dennis dolores doris douglas edwards elias ellis elvis evans fergus flores frances francis gates giles gladys gonzales graves hans harris hawkins hayes haynes hicks higgins holmes hopkins hughes ines iris jacobs jacques james janis jarvis jenkins jesus johannes jonas jones jules julius klaus kris " +
    "lars lewis linus lois lourdes louis lucas luis lukas lyons magnus marcos marcus marius markus mathias mats matthews matthias mavis mercedes meyers miles mills milos morales morris moses myers nicholas nichols nicolas niels niklas nikos nils norris otis owens parsons peters phillips phyllis ramos reeves reyes reynolds rhodes rhys richards rios rivers roberts rogers rojas rufus salas sanders santos saunders silas simmons spyros stavros stephens stevens summers " +
    "thaddeus thomas titus tobias tomas torres travis vargas venus walters waters watkins wells williams willis woods yanis yates " +
    "boys brothers colleagues cousins coworkers dads fathers folks friends girls grandkids grandparents guys kids ladies moms mothers mums neighbors neighbours nephews nieces parents sisters students teachers teens triplets twins"
  ).split(" "),
);
/** What is somebody's, or where they live: "zeyneps last shift", "dinner at nans". */
const IS_THEIRS = "(?=\\s+(?:\\d+(?:st|nd|rd|th)?|first|last|new|old|birthday|b-?day|wedding|party|shower|anniversary|graduation|retirement|leaving|house|place|flat|name|size)(?!\\p{L}))";
/** "Omars bday": whoever leaves out apostrophes speaks of Omar. In capitals, only where the note has no apostrophe at all. */
export function withoutTheirS(name: string, text: string): string {
  const [last = ""] = /\p{L}+$/u.exec(name) ?? [];
  if (last.length < 4 || !/[^s]s$/iu.test(last) || ENDS_IN_S.has(last.toLowerCase())) return name;
  const its = literally(name);
  if (new RegExp(`(?<!\\p{L})(?:the|my|our|his|her|their|two|three|both|all)\\s+${its}(?!\\p{L})`, "iu").test(text) || (/['’]/.test(text) && !new RegExp(`(?<!\\p{L})${its.toLowerCase()}(?!\\p{L})`, "u").test(text))) return name;
  return new RegExp(`(?<!\\p{L})(?:${its}${IS_THEIRS}|at ${its}(?=\\s*(?:[.,;!?\\n]|$)))`, "iu").test(text) ? name.slice(0, -1) : name;
}

/** Whether the note has these words, one after the other. */
export function isIn(said: string, text: string): boolean {
  const [inner, outer] = [words(said), words(text)];
  return inner.length > 0 && outer.some((_, at) => inner.every((word, index) => outer[at + index] === word));
}

/** Each thing said once, the way that says the most: "wool blanket", and not "blanket" as well. */
export const fullest = (all: readonly string[]): string[] =>
  all.filter((said, at) => !all.some((other, index) => (norm(other) === norm(said) ? index < at : words(other).length > words(said).length && isIn(said, other))));

/** "The book, the one with the blue cover" is easily copied as "the book with the blue cover". The book is what the note has. */
const MORE_OF_IT = /\s+(?:with|that|which|who|from|in|on|at|for|by|called)\s.*$/i;

/** The sum a note has as "$200" is told as "200 dollars", or as "200". */
function withSign(said: string, text: string): string {
  const [, sum = ""] = /^(\d[\d.,]*)(?:\s+(?:dollars?|bucks|usd|euros?|pounds?|quid))?(?=\s|$)/i.exec(said) ?? [];
  const sign = sum === "" ? null : new RegExp(`([$£€])${literally(sum)}(?![\\d.,]*\\d)`, "u").exec(text)?.[1];
  return sign ? `${sign}${sum}${said.slice((/^\d[\d.,]*(?:\s+(?:dollars?|bucks|usd|euros?|pounds?|quid))?(?=\s|$)/i.exec(said)?.[0] ?? "").length)}` : said;
}

/** One answer of a model for a detail, the way it is kept, or null when the text does not say it. */
export function heldAgainst(said: string, kind: DetailKind, text: string): string | null {
  const own = kind === "words" ? withSign(withoutWho(bare(said, kind), text), text) : bare(said, kind);
  if (ME.test(own) || ME.test(said.trim())) return kind === "person" ? "me" : null;
  if (WE.test(own)) return kind === "person" ? "us" : null;
  if (own === "" || NOTHING.test(own) || IS_SENTENCE.test(own) || words(own).length > MOST_WORDS) return null;
  if (isIn(own, text)) return (kind === "person" ? withoutTheirS(own, text) : own).slice(0, 300);
  // The note has "cousin lizas wedding", and a model puts right what it copies.
  if (kind === "person" && /[^s]$/iu.test(own) && isIn(`${own}s`, text)) return own.slice(0, 300);
  const plain = own.replace(/(?<=\p{L})['’](?=s(?!\p{L}))/gu, "");
  if (kind === "words" && plain !== own && isIn(plain, text)) return plain.slice(0, 300);
  const start = own.replace(MORE_OF_IT, "");
  return start !== own && isIn(start, text) && !NOTHING.test(start) ? start : null;
}

export const GIVES = /^(?:give[ns]?|gave|giving|brings?|brought|buys?|bought|makes?|made|sends?|sent|knit(?:ted)?|hand(?:ed)?)$/;
export const GETS = /^(?:gets?|got|gotten|getting|receive[ds]?|unwrap(?:ped)?)$/;
const BETWEEN = /^(?:ever|already|actually|really|usually|even|also|just|last|first|always|recently|both|once)$/;
const SOMEBODY = /^(?:me|us|him|her|them|my|our|his|their|you|everybody|everyone)$/;
export const token = (word: string) => words(word)[0] ?? word.toLowerCase();
/** The dot in "Dr. Chen gave me" ends nothing. */
const DOT_IN_NAME = /(?<!\p{L})(\p{L}|[dms]r|mrs|ms|st|jr|prof)\.(?=\s)/giu;
/** The words of a text, with a comma wherever it goes on to something else: "Rob had me, gave me a mug" does not say that I gave. */
const inClauses = (text: string) => (text.replace(DOT_IN_NAME, "$1").match(/[\p{L}\p{N}'’]+|[,.;:!?()\n]+/gu) ?? []).map((one) => (/[\p{L}\p{N}]/u.test(one) ? token(one) : ","));
/** Whoever drew a name has a present for them. */
export const DREW = /\b(?:secret santa|yankee swap|kris kringle|(?:drew|drawn|draw|pulled|picked) (?:names|\p{L}+['’]?s? name)|names? out of (?:a|the) hat)\b/iu;

/**
 * Which end of giving and getting somebody is at, going by the words around the
 * name: "gave Theo", "for Omar", "did Mom get". Null when they do not say. Where
 * names were drawn (`isDrawn`), "Tim had me" says it as well.
 */
export function endOf(text: string, name: string, people: readonly string[], isDrawn = false): "from" | "to" | null {
  const said = inClauses(text);
  const own = (name.match(/[\p{L}\p{N}'’]+/gu) ?? []).map(token);
  const names = new Set(people.flatMap((one) => (one.match(/[\p{L}\p{N}'’]+/gu) ?? []).map(token)));
  for (let at = 0; at + own.length <= said.length; at++) {
    if (!own.every((word, step) => said[at + step] === word)) continue;
    let next = at + own.length;
    while (BETWEEN.test(said[next] ?? "")) next++;
    const verb = said[next] ?? "";
    if (GIVES.test(verb)) return "from";
    const isSomebody = SOMEBODY.test(said[next + 1] ?? "") || names.has(said[next + 1] ?? "");
    if (isDrawn && verb === "had" && isSomebody) return "from";
    // "What did Sam get me" is from Sam, and "what did Mom get for her birthday" is not from Mom.
    if (GETS.test(verb)) return isSomebody ? "from" : "to";
    const before = said.slice(0, at).filter((word) => !/^(?:my|our|the)$/.test(word)).at(-1) ?? "";
    if (/^(?:from|by)$/.test(before)) return "from";
    if (/^(?:for|to)$/.test(before) || GIVES.test(before) || GETS.test(before) || (isDrawn && before === "had")) return "to";
  }
  return null;
}

/** "I got a desk fan and nobody will say who from". "I got the necklace for our anniversary" is one to somebody else. */
export const I_WAS_GIVEN = /^(?!.*\bfor (?!me\b|us\b|my\b)).*\b(?:i|we) (?:got|unwrapped|opened|received)\b/isu;
