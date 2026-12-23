import { type DetailKind, type ReadDetail, saidDetails, TAG_STARTERS, type TagValueSave } from "@clio/schema";
import type { StoredExchange } from "../db/schema.ts";
import { sameNameThings } from "../things.ts";
import { type BuiltLink, type KnownThing, literally, nameKey, norm, resolveName, words } from "./match.ts";
import type { Assistant, AssistantProblem, AssistantRequest } from "./provider.ts";
import { asker } from "./read.ts";

/**
 * What a note says for the details of a tag it has: "Got Mom a blanket for
 * Christmas" is a gift, from me, to Mom. The model copies the words of the note
 * for each detail, and rules hold them against the note. No database, and
 * nothing here knows one tag from another, except by what is said of its details.
 */

export interface TagWithDetails {
  name: string;
  details: readonly { name: string; kind: DetailKind }[];
}

export const KIND_OF_ANSWER: Record<DetailKind, string> = { words: "in a few words", person: "who, by name", place: "the name of the place", dish: "what was eaten or drunk", work: "the title, as the note has it" };

const INSTRUCTIONS = `Someone writes short notes about their day and tags them. Each tag has a few details. Fill in what a note says for each detail of its tag.

- Copy the words from the note, and only the few that answer it.
- "me" is the one who wrote the note. When they gave, did or got it themselves, the answer is "me".
- When there are several, list each one by itself.
- Leave the list of a detail empty when the note does not say it. Never guess.

Example: a note with the tag "gift": "Got Tom a red scarf for his birthday, he wore it all evening. Lena laughed."
{"details":[{"detail":"What it is","said":["red scarf"]},{"detail":"From","said":["me"]},{"detail":"To","said":["Tom"]},{"detail":"Occasion","said":["birthday"]}]}

Example: a note with the tag "gift": "Tom's mother sent us two jars of honey."
{"details":[{"detail":"What it is","said":["two jars of honey"]},{"detail":"From","said":["Tom's mother"]},{"detail":"To","said":["me"]},{"detail":"Occasion","said":[]}]}

Example: a note with the tag "gift": "Xmas: Tom - red gloves, Lena - a ring"
{"details":[{"detail":"What it is","said":["red gloves","a ring"]},{"detail":"From","said":["me"]},{"detail":"To","said":["Tom","Lena"]},{"detail":"Occasion","said":["Xmas"]}]}

Example: a note with the tag "sailing": "Two hours out on the water with Lena, hardly any wind."
{"details":[{"detail":"Boat","said":[]},{"detail":"With","said":["Lena"]},{"detail":"How long","said":["Two hours"]}]}`;

const aboutOf = (tag: string, detail: string) => TAG_STARTERS.find(({ name }) => norm(name) === norm(tag))?.details?.find(({ name }) => norm(name) === norm(detail))?.about;

export const detailRequest = (text: string, { name, details }: TagWithDetails): AssistantRequest => ({
  shape: "details",
  instructions: INSTRUCTIONS,
  text: `<note tag="${name}">\n${text}\n</note>\n<details>\n${details.map((one) => `- ${one.name}: ${aboutOf(name, one.name) ?? KIND_OF_ANSWER[one.kind]}`).join("\n")}\n</details>`,
});

/** More than this for one detail is not an answer. */
const MOST_SAID = 8;

/** So few words are an answer. More of them are the note over again. */
const MOST_WORDS = 9;

const ME = /^(?:i|me|my|mine|myself|the writer|writer)$/i;
const WE = /^(?:we|us|our|ours|ourselves)$/i;
/** What says nothing by itself. */
const NOTHING =
  /^(?:none|nobody|no one|nothing|n\/a|unknown|not (?:said|mentioned|given|stated)|he|she|they|him|her|them|it|his|hers|theirs|this|that|these|those|someone|somebody|one|ones|package|(?:something|everything|stuff|things?|presents?|gifts?)(?: for .+)?|\p{L}+['’]s)$/iu;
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

/** "Last fall" says when it was, and that is no answer to anything else. */
const ONLY_WHEN = /^(?:(?:last|this|next) (?:night|week|weekend|month|year|spring|summer|fall|autumn|winter|\p{L}+day|january|february|march|april|may|june|july|august|september|october|november|december)|yesterday|today|tonight|tomorrow)$/iu;
const ASKS_WHEN = /\b(?:when|date|day|time|year|season|month|since|until|by|back|due|start(?:ed)?|end(?:ed)?)\b/i;
/** Nor does "at the lake house", unless a place is asked for. */
const ONLY_WHERE = /^at (?:the|my|our|his|her|their|\p{Lu}\p{L}*['’]s)(?!\p{L})/iu;
const ASKS_WHERE = /\b(?:where|seats?|spot|place|location|room|table|section|side|position|area)\b/i;
const ASKS_SOURCE = /\b(?:where|from|shop|store|source|origin|brand|maker|seller|bought|got)\b/i;
/** Whether the note has these words only right after such others. */
function onlyAfter(before: string, said: string, text: string): boolean {
  const count = (pattern: string) => [...text.matchAll(new RegExp(`(?<!\\p{L})${pattern}(?!\\p{L})`, "giu"))].length;
  return count(literally(said)) > 0 && count(literally(said)) === count(`${before}${literally(said)}`);
}
/** Whether it answers something else than what is asked. "From the village fair" says where it came from. */
const isBeside = (said: string, detail: string, text: string) =>
  (ONLY_WHEN.test(said) && !ASKS_WHEN.test(detail)) || (ONLY_WHERE.test(said) && !ASKS_WHERE.test(detail)) || (!ASKS_SOURCE.test(detail) && onlyAfter("from (?:the |an? )", said, text));
/** Next to another answer, "with Tessa" is who came along, and "the one with the gold lid" says which one it is. */
const isWithIt = (said: string, text: string) => (/^\p{Lu}/u.test(said) && onlyAfter("with ", said, text)) || onlyAfter("one with (?:the |an? )?", said, text);

/** "Something for everybody except Dad" is not for him, and "everybody" is nobody once there are names. */
const EVERYBODY = /^(?:everybody|everyone|all)$/i;
const isLeftOut = (name: string, text: string) => new RegExp(`\\b(?:except|but not|besides|apart from|other than)(?: for)? (?:my )?${literally(name)}(?!\\p{L})`, "iu").test(text);

/** "Two wine glasses and a corkscrew" are two things, "mac and cheese" is one. */
const apart = (said: string) => said.split(/,?\s+and\s+(?=(?:a|an|the|some|two|three|four|five|six|my|his|her|their)\s)/i);

/** "Got her a kettle, the red one" tells of one thing. In small letters: Air Force Ones are shoes. */
const POINTS_BACK = /^ones?(?!\p{L})|(?<!\p{L})ones?$/u;

/** "Aunt Carol's birthday" is a birthday, once it is said that the gift is for her. */
function withoutWhose(said: string, named: readonly string[]): string {
  const [whole = "", whose = ""] = /^(.{1,60}?)['’]s\s+(?=\S)/u.exec(said) ?? [];
  return whose !== "" && named.some((name) => words(name).length > 0 && words(name).every((word) => words(whose).includes(word))) ? said.slice(whole.length) : said;
}

/** Whether the note has these words, one after the other. */
function isIn(said: string, text: string): boolean {
  const [inner, outer] = [words(said), words(text)];
  return inner.length > 0 && outer.some((_, at) => inner.every((word, index) => outer[at + index] === word));
}

/** Each thing said once, the way that says the most: "wool blanket", and not "blanket" as well. */
export const fullest = (all: readonly string[]): string[] =>
  all.filter((said, at) => !all.some((other, index) => (norm(other) === norm(said) ? index < at : words(other).length > words(said).length && isIn(said, other))));

/** "The book, the one with the blue cover" is easily copied as "the book with the blue cover". The book is what the note has. */
const MORE_OF_IT = /\s+(?:with|that|which|who|from|in|on|at|for|by|called)\s.*$/i;

/** One answer of a model for a detail, the way it is kept, or null when the text does not say it. */
export function heldAgainst(said: string, kind: DetailKind, text: string): string | null {
  const own = kind === "words" ? withoutWho(bare(said, kind), text) : bare(said, kind);
  if (ME.test(own) || ME.test(said.trim())) return kind === "person" ? "me" : null;
  if (WE.test(own)) return kind === "person" ? "us" : null;
  if (own === "" || NOTHING.test(own) || IS_SENTENCE.test(own) || words(own).length > MOST_WORDS) return null;
  if (isIn(own, text)) return own.slice(0, 300);
  const start = own.replace(MORE_OF_IT, "");
  return start !== own && isIn(start, text) && !NOTHING.test(start) ? start : null;
}

const GIVES = /^(?:give[ns]?|gave|giving|brings?|brought|buys?|bought|makes?|made|sends?|sent|knit(?:ted)?|hand(?:ed)?)$/;
const GETS = /^(?:gets?|got|gotten|getting|receive[ds]?|unwrap(?:ped)?)$/;
const BETWEEN = /^(?:ever|already|actually|really|usually|even|also|just|last|first|always|recently|both|once)$/;
const SOMEBODY = /^(?:me|us|him|her|them|my|our|his|their|you|everybody|everyone)$/;
const token = (word: string) => words(word)[0] ?? word.toLowerCase();

/**
 * Which end of giving and getting somebody is at, going by the words around the
 * name: "gave Theo", "for Omar", "did Mom get". Null when they do not say.
 */
export function endOf(text: string, name: string, people: readonly string[]): "from" | "to" | null {
  const said = (text.match(/[\p{L}\p{N}'’]+/gu) ?? []).map(token);
  const own = (name.match(/[\p{L}\p{N}'’]+/gu) ?? []).map(token);
  const names = new Set(people.flatMap((one) => (one.match(/[\p{L}\p{N}'’]+/gu) ?? []).map(token)));
  for (let at = 0; at + own.length <= said.length; at++) {
    if (!own.every((word, step) => said[at + step] === word)) continue;
    let next = at + own.length;
    while (BETWEEN.test(said[next] ?? "")) next++;
    const verb = said[next] ?? "";
    if (GIVES.test(verb)) return "from";
    // "What did Sam get me" is from Sam, and "what did Mom get for her birthday" is not from Mom.
    if (GETS.test(verb)) return SOMEBODY.test(said[next + 1] ?? "") || names.has(said[next + 1] ?? "") ? "from" : "to";
    const before = said.slice(0, at).filter((word) => !/^(?:my|our|the)$/.test(word)).at(-1) ?? "";
    if (/^(?:from|by)$/.test(before)) return "from";
    if (/^(?:for|to)$/.test(before) || GIVES.test(before) || GETS.test(before)) return "to";
  }
  return null;
}

const THEIR_DAY = "(?:\\d+\\p{L}* )?(?:birthday|b-?day|anniversary|graduation|wedding|(?:baby |bridal )?shower|retirement|housewarming|\\d+(?:st|nd|rd|th))";
/** "She gave me a candle too": then it went the other way after all. */
const GAVE_BACK = /\b(?:gave|got|gotten|brought|sent|made|handed|bought|from) (?:me|us|her|him|them)\b/i;

/** "Aunt Carol's birthday, a ceramic bird" is for her. A small model has it from her. */
function whoseDay(said: ReadDetail[], text: string, { details }: TagWithDetails): ReadDetail[] {
  const [from, to] = ["From", "To"].map((name) => details.find((one) => one.kind === "person" && norm(one.name) === norm(name))?.name);
  const at = (detail: string | undefined) => said.filter((one) => one.detail === detail);
  if (!from || !to || GAVE_BACK.test(text) || at(to).some((one) => one.words !== "me" && one.words !== "us")) return said;
  const isTheirs = ({ words: name }: ReadDetail) => new RegExp(`(?<!\\p{L})${literally(name)}['’]s ${THEIR_DAY}(?!\\p{L})`, "iu").test(text) && endOf(text, name, []) !== "from";
  if (at(from).length === 0 || !at(from).every(isTheirs)) return said;
  const turned = said.map((one) => (one.detail === from ? { ...one, detail: to } : one.detail === to ? { ...one, detail: from } : one));
  return details.flatMap(({ name }) => turned.filter(({ detail }) => detail === name));
}

/** Holds what a model says against the note. */
export function checkDetails(found: readonly { detail: string; said: readonly string[] }[], text: string, tag: TagWithDetails): ReadDetail[] {
  const people = tag.details.filter(({ kind }) => kind === "person");
  const named = found.filter(({ detail }) => people.some(({ name }) => norm(name) === norm(detail))).flatMap(({ said }) => said);
  const all = tag.details.flatMap(({ name, kind }) => {
    const its = found.filter(({ detail }) => norm(detail) === norm(name)).flatMap(({ said }) => said);
    const held = its.flatMap(apart).flatMap((said) => heldAgainst(said, kind, text) ?? []);
    const isNamed = held.some((said) => !EVERYBODY.test(said) && said !== "me" && said !== "us");
    const kept = fullest(kind === "words" ? held.map((said) => withoutWhose(said, named)).filter((said) => !isBeside(said, name, text)) : held.filter((said) => kind !== "person" || !(isLeftOut(said, text) || (isNamed && EVERYBODY.test(said)))));
    const itself = kept.filter((said) => !(POINTS_BACK.test(said) || (kind === "words" && isWithIt(said, text))));
    return (itself.length > 0 ? itself : kept).slice(0, MOST_SAID).map((said) => ({ tag: tag.name, detail: name, kind, words: said }));
  });
  // Nobody is at both ends: "the necklace for our anniversary" is from me, and to somebody it does not name.
  const isOnlyMe = (name: string) => all.some(({ detail }) => detail === name) && all.every(({ detail, words: said }) => detail !== name || said === "me");
  const onlyMe = tag.details.filter(({ name }) => isOnlyMe(name)).map(({ name }) => name);
  return whoseDay(all.filter(({ detail }) => !onlyMe.slice(1).includes(detail)), text, tag);
}

/** The details to fill in for a tag: the ones it has in this log, or those it will come with once it is there. */
export function withDetails(name: string, own: readonly { name: string; details?: TagWithDetails["details"] }[]): TagWithDetails | null {
  const called = (one: { name: string }) => norm(one.name) === norm(name);
  const details = own.find(called)?.details ?? TAG_STARTERS.find(called)?.details ?? [];
  return details.length > 0 ? { name, details } : null;
}

/** "Tessa's baby" is not Tessa. */
const IS_SOMEBODYS = /['’]s\s+\S/;

/**
 * What an entry is to say for the details of its tags. A name stands for
 * whoever goes by it among the links of that entry, or else in the log. One that
 * could be several, or nobody the log knows, stays a word: nobody is made for a detail.
 */
export function tieDetails(said: readonly ReadDetail[], linked: readonly BuiltLink[], mine: readonly KnownThing[], decided: Record<string, string>): TagValueSave[] {
  return said.map(({ tag, detail, kind, words: name }) => {
    const asWords = { tag, detail, words: name };
    if (kind === "words" || name === "me" || name === "us") return asWords;
    const want = { kind, name, placeId: null };
    const on = linked.find(({ link, key }) => key.startsWith(nameKey(want)) || (link.thing.kind === kind && norm(link.thing.name) === norm(name)));
    if (on) return { tag, detail, thingId: on.link.thing.id };
    // A dish belongs to its place, which is not known here.
    if (kind === "dish" || (kind === "person" && IS_SOMEBODYS.test(name))) return asWords;
    const found = resolveName(mine, want, decided[nameKey(want)]);
    // "Paddington 2" is not "Paddington".
    if (found.type !== "known" || (kind === "work" && sameNameThings([found.thing], want).length === 0)) return asWords;
    return { tag, detail, thingId: found.thing.id };
  });
}

/** What a note says for the details of one of its tags. Nothing, when nothing can be made of the answer. */
export async function readDetails(assistant: Assistant, text: string, tag: TagWithDetails, transcript: StoredExchange[] = []): Promise<ReadDetail[]> {
  if (tag.details.length === 0) return [];
  const answer = await asker(assistant, transcript)
    .ask(detailRequest(text, tag), saidDetails)
    .catch((problem: AssistantProblem) => {
      if (!problem.invalid) throw problem;
      return null;
    });
  return answer ? checkDetails(answer.reply.details, text, tag) : [];
}
