import { belongsOn, type CheckedWish, type ExtractedWish, type ListSuggests, NOT_FOR_THE_LOG, type ThingKind, type WorkMedium } from "@forget-me-not/schema";
import { IS_TOLD, parted, POINTS_AT_IT, POINTS_BACK, WANTS } from "./besides.ts";
import { literally, norm, SMALL, words } from "./match.ts";
import type { DayMaterial } from "./prompt.ts";
import type { AssistantRequest } from "./provider.ts";
import { alike } from "./reply.ts";

/**
 * What someone says they want on one of their lists: "add Dune to my watch
 * list", "Sam says I should read Babel". A rule finds the sentences that sound
 * like it, a model says what they ask for, and rules check that against the
 * sentence. Most days have none, and then no model is asked.
 */

/** One of your lists, or one that most people start with and you do not have. */
export interface KnownList {
  name: string;
  ranked: boolean;
  ticksOff: boolean;
  suggests: ListSuggests | null;
}

const UNDER_WAY = /\b(now|current(ly)?|at the moment|in progress|under ?way)\b/i;
/** A list of what you are in the middle of, like "Reading now". Things are ticked off it, but nothing new is wanted on it. "My reading list" is not one. */
export const isUnderWay = ({ name }: Pick<KnownList, "name">) => UNDER_WAY.test(name) || /^(still )?(reading|watching|playing|listening)$/i.test(name.trim());
/** A list with things still to do. */
export const isToDo = (list: KnownList) => list.ticksOff && !isUnderWay(list);
/** A list of plain words: "Groceries", "Packing for Austin", "Gift ideas". What is on it is not in the log, even a book. */
export const isOfWords = ({ name, suggests }: Pick<KnownList, "name" | "suggests">) => !suggests && NOT_FOR_THE_LOG.test(name);
/** Lists that nobody keeps in here: "the waiting list at the daycare". */
export const NO_SUCH_LIST = /\b(?:wait(?:ing)?|set|price|mailing|short|hit|black|guest)[ -]?lists?\b/i;

const WISH_INSTRUCTIONS = `You help one person keep the lists in their private life log. They have lists of films to watch, books to read, restaurants to try and the like. From the lines they wrote, you pick out what they want to put on a list.

You are given their lists, each with what it is for, and a few numbered lines from their day.

For each thing they want on a list, fill in:

- line: the number of the line it is in.
- name: only its name, the way its cover or its sign has it: "Dune", not "dune" and not "the movie Dune".
- list: the name of the list it goes on, copied exactly from the lists you are given. When they say which list, take that one, whatever they call it: "my watch list" and "movies to see" both mean a list for films to watch. When they do not say, take the one it fits. Null when none fits.
- kind: "work" for a film, show, book, album, song, podcast or game. "place" for a restaurant, a bar, a park or a town. "dish" for something they want to eat out. "person" for someone. "other" for anything else, such as something to buy, to pack or to give. Its name is then all they say it is: "red scarf for Ana".
- workMedium: movie, tv, book, album, song, podcast or game for a work. Null for anything else.
- suggestedBy: the name of whoever recommended it or told them about it. Null when nobody did.

Several things in one line are several items. Leave out:

- what they already watched, read, or went to
- what they give no name for, like "a good book" or "that new ramen place"
- people to call or see, errands, appointments, and things they need to buy
- what somebody else wants for themselves

But when they say to put something on a list, it always counts, even if it is only bread or a pair of socks.

When nothing is left, the list of items is empty. That is often so.

Example, with the lists "Movie night" (films and shows still to see), "Books" (books still to read) and "Hardware store" (anything):

1. Tom says Heat is a classic, stick it on the movie night list
2. I have to pick up the dry cleaning and call my sister
3. add tape and a light bulb to the hardware list
{"items":[{"line":1,"name":"Heat","list":"Movie night","kind":"work","workMedium":"movie","suggestedBy":"Tom"},{"line":3,"name":"Tape","list":"Hardware store","kind":"other","workMedium":null,"suggestedBy":null},{"line":3,"name":"Light bulb","list":"Hardware store","kind":"other","workMedium":null,"suggestedBy":null}]}`;

// ---------------------------------------------------------------------------
// Finding the sentences
// ---------------------------------------------------------------------------

/** Taking something off a list is done on the list. */
const TAKES_OFF = /\b(take|took|remove[ds]?|delete[ds]?|cross(ed)?|tick(ed)?|check(ed)?|scratch(ed)?)\b.*\b(off|from)\b|\boff (of )?(my|the|our|that|this) ([\w'’-]+ ){0,3}\w*lists?\b/i;
export const SAYS_LIST = /\b\w*lists?\b/i;

/** A sentence that sounds like something for a list. */
interface Line {
  /** The sentence, after the one it refers back to. */
  text: string;
  /** What the model is given of it, when that is less. */
  told?: string;
  sentences: string[];
  /** The number of the quick note it is in. Null in what they told of the day. */
  note: number | null;
}

export const sentencesOf = (text: string) => text.split(/(?<=[.!?])\s+(?=[\p{Lu}\d"“])|\n+/u).map((sentence) => sentence.trim()).filter(Boolean);

/** Whether a sentence sounds like something for a list. */
export function asks(sentence: string, lists: readonly KnownList[]): boolean {
  if (TAKES_OFF.test(sentence)) return false;
  return SAYS_LIST.test(sentence) || WANTS.test(sentence) || IS_TOLD.test(sentence) || listPhrase(sentence, lists) !== null;
}

/** Where half a sentence has "he recommended", or goes on with "and told me", whoever that was is in the other half. */
const SPOKE = String.raw`(?:(?:also|just|really|always|keeps?|kept|was|is)\s+)*(?:says?|said|told|tells?|recommend|suggest|swears?|swore|rav)`;
const SOMEONE = new RegExp(String.raw`^(?:(?:and|but|then|also|so)\s+)*(?:(?:he|she)\s+|(?=${SPOKE}))|(?<=\s)(?:he|she)\s+(?=${SPOKE})`, "i");
/** Whom something was done with: "with Dana", "ran into Theo", "Theo came over". */
const MET = [/\b(?:with|and|&|called|phoned|met|saw|visited|into|up|drove|from)\s+(\p{Lu}[\p{L}'’-]+)/gu, /^(\p{Lu}[\p{L}'’-]+)(?=\s+(?:came|called|phoned|texted|stopped|dropped|visited|joined|cooked)\b)/gu];

/** The one person some words name, as they have it. Null when it could be one of several. */
function onlyPerson(text: string, people: DayMaterial["people"]): string | null {
  const known = new Set(people.flatMap((person) => [person.name, ...person.aliases]).flatMap((name) => [norm(name), norm(name.split(/\s/)[0] ?? name)]));
  const named = [...[...text.matchAll(/[\p{L}'’-]+/gu)].map(([word]) => word).filter((word) => known.has(norm(word))), ...MET.flatMap((met) => [...text.matchAll(met)].flatMap(([, name = ""]) => name))];
  const [only, ...others] = [...new Map(named.map((name) => [norm(name), name])).values()];
  return others.length === 0 ? (only ?? null) : null;
}

/**
 * Only what was recommended, out of a sentence that tells of the day too. Given all of
 * "picked up Sam and we got pizza, he recommended The Bear", a model keeps to the pizza.
 */
function recommended(sentence: string, before: string | undefined, { lists, people }: DayMaterial): string | undefined {
  if (SAYS_LIST.test(sentence) || listPhrase(sentence, lists) !== null) return undefined;
  const day = parted(sentence, { names: [], phrase: null }).day.replace(/[.!?…]+$/, "");
  const half = sentence.startsWith(day) ? sentence.slice(day.length).replace(/^[\s,;:–—-]+/, "") : "";
  // "Watched Severance, Dana recommended it": what is meant is in the other half.
  if (!IS_TOLD.test(half) || POINTS_AT_IT.test(half)) return undefined;
  const who = SOMEONE.test(half) ? onlyPerson(day || (before ?? ""), people) : null;
  if (day === "" && !who) return undefined;
  return who ? half.replace(SOMEONE, `${who} `) : half;
}

/** The sentences of a day that may ask for something on a list. */
export function linesThatAsk(material: DayMaterial): Line[] {
  const told = [{ text: material.journal, note: null }, ...material.notes.map(({ words: text }, index) => ({ text, note: index + 1 }))];
  return told.flatMap(({ text, note }) => {
    const sentences = sentencesOf(text);
    return sentences.flatMap((sentence, index): Line[] => {
      if (!asks(sentence, material.lists)) return [];
      const before = POINTS_BACK.test(sentence) ? sentences[index - 1] : undefined;
      const its = before === undefined ? [sentence] : [before, sentence];
      const part = recommended(sentence, before, material);
      return [{ text: its.join(" "), ...(part ? { told: part } : {}), sentences: its, note }];
    });
  });
}

const FOR: Record<WorkMedium, string> = {
  movie: "films and shows", tv: "films and shows", book: "books", album: "music and podcasts", song: "music and podcasts", podcast: "music and podcasts", game: "games", other: "things",
};
const FOR_KIND: Record<ThingKind, string> = { person: "people", place: "places", dish: "food and drink", work: "films, shows and books" };
const STILL_TO: Partial<Record<WorkMedium | "place", string>> = { movie: "see", tv: "see", book: "read", album: "listen to", song: "listen to", podcast: "listen to", game: "play", place: "go to" };

function describeList(list: KnownList): string {
  const { name, ranked, suggests } = list;
  if (!suggests) return `- ${name} (${ranked ? "the best of " : ""}anything)`;
  const what = suggests.medium ? FOR[suggests.medium] : suggests.category === "restaurant" ? "restaurants" : FOR_KIND[suggests.kind];
  const verb = (suggests.medium && STILL_TO[suggests.medium]) ?? (suggests.kind === "place" ? STILL_TO.place : undefined) ?? "do";
  return `- ${name} (${ranked ? "the best " : ""}${what}${isToDo(list) ? ` still to ${verb}` : isUnderWay(list) ? " begun already" : ""})`;
}

export function wishRequest(lines: readonly Line[], lists: readonly KnownList[]): AssistantRequest {
  // Without the list they speak of among them, a model takes "add milk to the shopping list" for something to buy, and leaves it out.
  const called = [...new Set(lines.map((line) => listSaid(line, lists).called).filter((name) => name !== null))];
  const all = [...lists, ...called.map((name) => ({ name, ranked: false, ticksOff: true, suggests: null }))];
  return {
    shape: "lists",
    instructions: WISH_INSTRUCTIONS,
    text: `<lists>\n${all.map(describeList).join("\n")}\n</lists>\n\n<lines>\n${lines.map(({ text, told }, index) => `${index + 1}. ${told ?? text}`).join("\n")}\n</lines>`,
  };
}

// ---------------------------------------------------------------------------
// Two lists in one sentence
// ---------------------------------------------------------------------------

const NEXT = /\s*,\s+(?:(?:and|then|also)\s+)*|\s+(?:and|then|also)\s+(?:(?:then|also)\s+)*/gi;
/** What stands before "on my watch list". */
const WHAT_GOES = /^(.*?\S)\s+(?:on|to|onto|in|into)\s+(?:my|the|our)\s+\S/i;
/** Then it is a sentence of its own, and not one more thing for a list. A title has these in capitals. */
const SAYS_MORE = /\b(?:is|are|was|were|has|have|had|says?|said|goes|go|went|wants?|needs?|i|we|she|he|they|it|call|text|ask|then)\b|['’]s(?=\s\p{Ll})/u;

/** Whether some words speak of one of the lists, or of a list there is not yet. */
function speaksOfOne(piece: string, lists: readonly KnownList[]): boolean {
  const { phrase, among } = listSaid({ text: piece, sentences: [piece], note: null }, lists);
  if (phrase === null || NO_SUCH_LIST.test(piece)) return false;
  return SAYS_LIST.test(piece) || (among ?? []).some(({ name }) => words(phrase).every((word) => SMALL.has(word) || words(name).some((other) => isSameWord(other, word))));
}

/**
 * "Add milk to the grocery list and Dune to my watch list" as two sentences,
 * since everything in one sentence goes on the one list it names.
 */
export function oneListEach(text: string, lists: readonly KnownList[]): string {
  const apart = (sentence: string): string => {
    for (const { 0: between, index } of sentence.matchAll(NEXT)) {
      const [first, rest] = [sentence.slice(0, index), sentence.slice(index + between.length)];
      const hasVerb = new RegExp(`^${PUTS.source}`, "i").test(rest);
      const verb = [...first.matchAll(new RegExp(PUTS.source, "gi"))].at(-1)?.[0];
      const what = WHAT_GOES.exec(rest)?.[1];
      if (what === undefined || (!hasVerb && (!verb || SAYS_MORE.test(what)))) continue;
      const next = hasVerb ? capital(rest) : `${capital((verb ?? "").toLowerCase())} ${rest}`;
      if (speaksOfOne(first, lists) && speaksOfOne(next, lists)) return `${first}. ${apart(next)}`;
    }
    return sentence;
  };
  return sentencesOf(text).reduce((left, sentence) => left.replace(sentence, () => apart(sentence)), text);
}

// ---------------------------------------------------------------------------
// Checking what the model made of them
// ---------------------------------------------------------------------------

/** What a word says a list is for. */
const TOPICS: [RegExp, (list: KnownList) => boolean][] = [
  [/^(watch(ing|ed)?|see|seen|movies?|films?|shows?|tv|series)$/, ({ suggests }) => suggests?.medium === "movie" || suggests?.medium === "tv"],
  [/^(read(ing|s)?|books?|novels?)$/, ({ suggests }) => suggests?.medium === "book"],
  [/^(listen(ing|ed)?|music|albums?|songs?|podcasts?)$/, ({ suggests }) => suggests?.medium === "album" || suggests?.medium === "song" || suggests?.medium === "podcast"],
  [/^(play(ing|ed)?|games?)$/, ({ suggests }) => suggests?.medium === "game"],
  [/^(restaurants?|eater(y|ies)|eat|eaten|food|breakfast|brunch|lunch|dinner)$/, ({ suggests }) => suggests?.category === "restaurant"],
  [/^(places?|cit(y|ies)|towns?|countr(y|ies)|go|been|visit(ed)?|travel|trips?)$/, ({ suggests }) => suggests?.kind === "place" && suggests.category !== "restaurant"],
];
export const FAVORITE = /\b(favou?rites?|best|top)\b/i;
const NO_TOPIC = new Set([...SMALL, "list", "lists", "please", "want", "things", "stuff", "one", "new", "try", "add", "put", "idea", "ideas"]);

/** One or several of it, or doing it: "grocery" and "groceries", "pack" and "packing". */
const formsOf = (word: string) =>
  [word, ...[word.replace(/ies$/, "y"), word.replace(/es$/, ""), word.replace(/s$/, ""), word.replace(/ing$/, ""), word.replace(/ing$/, "e")].filter((form) => form.length > 2)];
export const isSameWord = (one: string, other: string) => formsOf(one).some((form) => formsOf(other).includes(form));

/** How well some words fit a list: by its own name first, then by what it is for. Zero when they do not. */
export function likeness(phrase: string, list: KnownList): number {
  const said = words(phrase.replace(/\b(watch|read|play)lists?\b/gi, "$1"));
  const its = words(list.name).filter((word) => !SMALL.has(word));
  const isItsName = said.join(" ") === words(list.name).join(" ");
  const own = said.filter((word) => !NO_TOPIC.has(word) && its.some((other) => isSameWord(other, word))).length;
  const topic = said.some((word) => TOPICS.some(([about, fits]) => about.test(word) && fits(list)));
  return (isItsName ? 3 : 0) + own * 2 + (topic ? 1 : 0);
}

/** How well some words name a list. Zero or less when they do not. */
export function namesList(phrase: string, list: KnownList): number {
  const like = likeness(phrase, list);
  if (like === 0) return 0;
  // "My restaurants list" is the one still to do. The favorites, and what is under way, are only meant when they are called that.
  if (FAVORITE.test(phrase) !== (list.ranked && !list.ticksOff) || UNDER_WAY.test(phrase) !== isUnderWay(list)) return like - 2;
  return list.ranked || list.ticksOff ? like : like - 0.5;
}

export const PUTS = /\b(?:add|put|stick|throw)\b/i;
/** Up to where the list itself is spoken of: "sunscreen for the" in "sunscreen for the packing list". */
const BEFORE_IT = /^.*\b(?:on|onto|in|into|for|my|the|our|a|an|this|that|to(?!\s+(?:do|read|watch|try|buy|see|eat|play|visit|go|listen|cook)\b))\s+/i;

/** The words of a sentence that say which list: "watch" in "add it to my watch list". Null when it does not speak of a list. */
function listPhrase(sentence: string, lists: readonly KnownList[]): string | null {
  const said =
    /\b(?:on|to|onto|in|into)\s+(?:my|the|our)\s+list\s+(?:of|for)\s+(?:(?:my|the|our)\s+)?([^.,;:!?]+?)(?=\s+(?:and|but|then|please|too)\b|\s*(?:[.,;:!?]|$))/i.exec(sentence)?.[1] ??
    /\b(?:on|to|onto|in|into)\s+(?:my|the|our)\s+([^.,;:!?]*?\s*\w*)\s*\blists?\b/i.exec(sentence)?.[1] ??
    /\b((?:[\w'’-]+\s+){0,3}(?:[\w'’-]+\s+|watch|read|play))lists?\b/i.exec(sentence)?.[1]?.replace(BEFORE_IT, "") ??
    (PUTS.test(sentence) ? /\b(?:on|to|onto|in|into)\s+(?:my|the|our)\s+([^.,;:!?]+)/i.exec(sentence)?.[1] : undefined);
  if (said !== undefined) return said;
  // "To read: Babel", "Kasama for restaurants to try", "add coffee to groceries".
  const heading = /^([^:]{2,40}):\s*\S/.exec(sentence)?.[1];
  if (heading !== undefined && lists.some((list) => namesList(heading, list) > 0)) return heading;
  const plain = words(sentence).join(" ");
  const isIn = ({ name }: KnownList) => {
    const its = words(name).join(" ");
    return words(name).filter((word) => !SMALL.has(word)).length > 1 ? plain.includes(its) : its !== "" && PUTS.test(sentence) && new RegExp(`\\b(?:on|to|onto|in|into) ${its}\\b`).test(plain);
  };
  return lists.find(isIn)?.name ?? null;
}

/** Words that say what sort of list it is, and not what it is about. */
const SORT_OF_LIST = /\b(?:shopping|packing|grocery|to[- ]?do|wish|guest|bucket|reading|watch|chore|check|price|waiting|invite)$/i;

/** What they call a list there is none of: "the shopping list" is "Shopping list", "my camping shopping list" is "Camping shopping list", and "my date night list" is "Date night". */
function calledBy(phrase: string): string | null {
  const its = phrase.replace(/^(?:new|whole|little)\s+/i, "").replace(/\s+/g, " ").trim();
  if (words(its).every((word) => NO_TOPIC.has(word))) return null;
  return capital(its.includes(" ") && !SORT_OF_LIST.test(its) ? its : `${its} list`).slice(0, 100);
}

/** What someone wants to do with a work, which says what it is when the model does not. */
const VERBS: [RegExp, WorkMedium][] = [
  [/\b(show|series|season)\b/i, "tv"],
  [/\b(watch|see|movie|film)\b/i, "movie"],
  [/\b(read|book|novel)\b/i, "book"],
];

/** Whether something wanted belongs on a list by what it is. Only on one with things still to do: nobody has favorites they have not tried. */
function fits(list: KnownList, wish: ExtractedWish, medium: WorkMedium | null): boolean {
  if (!isToDo(list) || !list.suggests || wish.kind === "other") return false;
  return belongsOn(list.suggests, { kind: wish.kind, name: wish.name, data: medium ? { medium } : {}, tags: [] });
}

interface Said {
  /** The words for it. */
  phrase: string | null;
  /** They spoke of a list, so not finding it is worth asking about. */
  named: boolean;
  /** The lists that may be meant. Null when they do not say which. */
  among: KnownList[] | null;
  /** What they call it, when there is none like it. */
  called: string | null;
}

/** Which list a line speaks of. */
export function listSaid({ sentences }: Line, lists: readonly KnownList[]): Said {
  const asking = sentences.at(-1) ?? "";
  const phrase = listPhrase(asking, lists);
  if (phrase === null) return { phrase, named: false, among: null, called: null };
  const topical = words(phrase).filter((word) => !NO_TOPIC.has(word));
  if (topical.length === 0 && !lists.some((list) => norm(list.name) === norm(phrase))) return { phrase, named: true, among: null, called: null };
  // "The camping packing list" is not the one for Austin: what a list for anything is about, nobody can tell but by its name.
  const mayBe = (list: KnownList) => list.suggests !== null || topical.every((word) => words(list.name).some((other) => isSameWord(other, word)));
  const scored = lists.map((list) => ({ list, score: mayBe(list) ? namesList(phrase, list) : 0 })).filter(({ score }) => score > 0);
  const best = Math.max(...scored.map(({ score }) => score));
  const among = scored.filter(({ score }) => score === best).map(({ list }) => list);
  // "Put it on the shelf" speaks of no list.
  const isList = SAYS_LIST.test(asking);
  return { phrase, named: among.length > 0 || isList, among, called: among.length > 0 || !isList || NO_SUCH_LIST.test(asking) ? null : calledBy(phrase) };
}

/** The list a wish goes on, if there is one for it. */
function listFor(wish: ExtractedWish, { named, among }: Said, medium: WorkMedium | null, lists: readonly KnownList[]): KnownList | null {
  // Small models copy the list with what it is for behind it: "To watch (films and shows still to see)".
  const given = norm(wish.list ?? "").replace(/\s*\(.*$/, "");
  const picked = lists.find(({ name }) => norm(name) === norm(wish.list ?? "") || norm(name) === given) ?? null;
  if (among) return among.find((list) => list === picked) ?? among[0] ?? null;
  const takesIt = picked !== null && isToDo(picked) && !picked.suggests && (named || (wish.kind !== "other" && !isOfWords(picked)));
  if (picked && (takesIt || fits(picked, wish, medium))) return picked;
  return lists.find((list) => fits(list, wish, medium)) ?? null;
}

const NOT_NAMES = new Set([
  ...SMALL, "i", "you", "movie", "film", "show", "book", "novel", "album", "song", "podcast", "game", "restaurant", "place", "bar", "cafe", "one", "ones", "new", "good", "great", "some",
  "something", "somewhere", "someone", "more", "less", "that", "these", "those", "list",
]);

/** Its name alone: "the movie Dune" is "Dune", and "Martyr! by Kaveh Akbar" is "Martyr!". */
export function nameOf(given: string, text: string): string | null {
  let name = given
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^["“'‘]|["”'’]$/g, "")
    .replace(/^(?:the |a |an )?(?:new |old )?(?:movie|film|tv show|show|series|book|novel|podcast|album|song|game|restaurant)s? (?:called |named )?(?=\S)/i, "");
  // An author has two names or more. "Death by Water" is a title.
  const by = / by \p{Lu}[\p{L}.'’-]*(?:\s\p{Lu}[\p{L}.'’-]*)+$/u.exec(name);
  if (by && by.index > 0) name = name.slice(0, by.index);
  const own = words(name);
  const said = words(text);
  if (own.length === 0 || own.every((word) => NOT_NAMES.has(word))) return null;
  return own.every((word) => said.some((other) => other === word || alike(word, other))) ? name.slice(0, 200) : null;
}

const capital = (text: string) => text.replace(/^\p{Ll}/u, (letter) => letter.toUpperCase());
/** Without the marks around it. */
export const bare = (text: string) =>
  text
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^["“'‘]|["”'’]$|[.,;:!]+$/g, "")
    .trim();
export const isSaid = (text: string, said: readonly string[]) => words(text).length > 0 && words(text).every((word) => said.some((other) => other === word || alike(word, other)));

/** Whom it is for, right behind it. */
const FOR_SOMEONE = /^ for (?:(?:my|our) \p{L}+|\p{Lu}[\p{L}'’]+|mom|mum|dad|grandma|grandpa)(?!\p{L})/u;

/** Plain words for a list, with "a wool blanket for Mom" as "Wool blanket for Mom". Null when nobody said them. */
export function inPlainWords(given: string, text: string): string | null {
  const its = bare(given.replace(/^\s*[-*•]\s*/, "")).replace(/^(?:a|an|the|some|and) (?=\S)/i, "");
  if (!isSaid(its, words(text))) return null;
  const at = text.toLowerCase().indexOf(its.toLowerCase());
  const whom = at < 0 ? "" : (FOR_SOMEONE.exec(text.slice(at + its.length))?.[0] ?? "");
  return capital(its + whom).slice(0, 200);
}

/** "We finished The Bear, want to see Slow Horses next": only the second is still wanted. */
const isDone = (name: string, text: string) =>
  new RegExp(`\\b(watched|finished|saw|seen|tried|visited|went to|been to|ate at|started|loved)\\s+(the |a |an )?${literally(name)}`, "i").test(text);

const SAYS = /(?:^|[\s,;(])(\p{Lu}[\p{L}'’-]+(?:\s\p{Lu}[\p{L}'’-]+)?)(?:\s(?:and|&)\s\p{Lu}[\p{L}'’-]+)?\s(?:(?:also|just|both|really|always|keeps?)\s)*(?:recommend(?:s|ed)|suggest(?:s|ed)|says?|said|told|telling|swears?|swore|raves?|raved)\b/u;
const NOBODY = new Set(["i", "me", "myself", "we", "she", "he", "they", "it", "everyone", "everybody", "someone", "somebody", "people", "my", "our", "who"]);

/** Who told them about it, by the name in the sentence. Someone without a name, like "my brother", is left out. */
function whoSaid(given: string | null, { text, told }: Line, people: DayMaterial["people"]): string | null {
  const known = new Set(people.flatMap((person) => [person.name, ...person.aliases]).flatMap(words));
  const isNamed = (name: string) => {
    const own = words(name);
    if (own.length === 0 || own.some((word) => NOBODY.has(word)) || !own.every((word) => words(text).includes(word))) return false;
    return own.some((word) => known.has(word)) || new RegExp(`(^|[^\\p{L}])${literally(name.trim())}($|[^\\p{L}])`, "u").test(text) && /^\p{Lu}/u.test(name.trim());
  };
  // Of several people the first is kept: a list has room for one.
  const candidates = [given, ...(given?.split(/\s*(?:,|&|\band\b)\s*/) ?? []), SAYS.exec(told ?? text)?.[1]];
  return candidates.find((name): name is string => Boolean(name) && !/,|&|\band\b/.test(name as string) && isNamed(name as string))?.trim().slice(0, 200) ?? null;
}

/** What something wanted is for the log. A list for something says so. On one for anything only what has a title or a sign is more than words. */
function kindOn(list: KnownList | null, { called }: Said, wish: ExtractedWish): CheckedWish["kind"] {
  if (list?.suggests) return list.suggests.kind === "place" && wish.kind === "dish" ? "dish" : list.suggests.kind;
  const isWords = list ? isOfWords(list) : called !== null && NOT_FOR_THE_LOG.test(called);
  return !isWords && (wish.kind === "work" || wish.kind === "place") ? wish.kind : "other";
}

/** What may lead up to it: "also remind me to". */
export const PLEASE = String.raw`(?:(?:oh|and|but|so|also|then|now|just|please|pls|ok(?:ay)?|hey|clio|forget[ -]me[ -]not|(?:can|could|would) you|let['’]?s|(?:(?:i|we) )?(?:should|need to|have to|must|want to|gotta)|remember to|remind me to|don['’]?t forget to|(?:she|he|they|\p{L}+) (?:said|says|told me|asked me|reminded me|wants me) to)\b[\s,]*)*`;
/** At the start of a sentence, or after what it says about the day: "long day at work, add bread to the grocery list". */
const PART = String.raw`(?:^|[,;:–—]\s+|\s-\s+|\s(?=(?:and|then|also)\s))`;
const NOTHING_NAMED = /^(?:it|that|them|this|those|these|both|one|some|more|all|everything|something|stuff|things)$/i;

/** What they ask to have put on a list of plain words: "add milk and eggs to the grocery list". A model takes some of it for shopping, and leaves it out. */
function toldToPut({ sentences }: Line, { phrase, among, called }: Said): string[] {
  const isWords = among?.[0] ? isOfWords(among[0]) : called !== null && NOT_FOR_THE_LOG.test(called);
  if (!phrase || !isWords) return [];
  const asking = sentences.at(-1) ?? "";
  const list = literally(phrase.trim()).replace(/\s+/g, "\\s+");
  const put = new RegExp(`${PART}${PLEASE}(?:add|put|stick|throw)\\s+((?:(?!\\b(?:add|put|stick|throw)\\b).)+?)\\s+(?:on|to|onto|in|into)\\s+(?:(?:my|the|our)\\s+)?${list}\\b`, "iu").exec(asking)?.[1];
  const under = new RegExp(`^(?:(?:my|the|our)\\s+)?${list}(?:\\s*lists?)?\\s*:\\s*(.+)$`, "i").exec(asking)?.[1];
  return (put ?? under ?? "")
    .replace(/[\s,]+please[.!]*$/i, "")
    .split(/\s*(?:[,;&]|\band\b)\s*/i)
    .filter((item) => item !== "" && !NOTHING_NAMED.test(item))
    .slice(0, 40);
}

/** Keeps what the sentences bear out, on a list there is or one they call by a name. */
export function checkWishes(found: readonly ExtractedWish[], lines: readonly Line[], material: DayMaterial): CheckedWish[] {
  const kept: CheckedWish[] = [];
  const people = new Set(material.people.flatMap((person) => [person.name, ...person.aliases]).map(norm));
  const missed = lines.flatMap((line, at): ExtractedWish[] =>
    found.some((wish) => wish.line === at + 1) ? [] : toldToPut(line, listSaid(line, material.lists)).map((name) => ({ line: at + 1, name, list: null, kind: "other", workMedium: null, suggestedBy: null })),
  );
  const asked = [...found.slice(0, 40), ...missed];
  for (const wish of asked) {
    const line = [lines[wish.line - 1], ...lines].find((one) => one !== undefined && (nameOf(wish.name, one.text) ?? inPlainWords(wish.name, one.text)) !== null);
    if (!line) continue;
    const own = line.sentences.at(-1) ?? "";
    // "Add socks to the packing list, then drinks at Joe's": Joe's is where the drinks were. "Walked past Joe's, need to try it" does want Joe's.
    const { day, list: aboutIt } = parted(own, { names: asked.map(({ name }) => name), phrase: listPhrase(own, material.lists) });
    if (aboutIt !== "" && !POINTS_AT_IT.test(aboutIt) && isSaid(wish.name, words(day)) && !isSaid(wish.name, words(aboutIt))) continue;
    const medium = wish.kind === "work" ? (wish.workMedium ?? VERBS.find(([verb]) => verb.test(own))?.[1] ?? null) : null;
    const said = listSaid(line, material.lists);
    const { named, called } = said;
    const list = listFor(wish, said, medium, material.lists);
    const kind = kindOn(list, said, wish);
    const name = kind === "other" ? inPlainWords(wish.name, line.text) : nameOf(wish.name, line.text);
    if (!name || isDone(name, line.text)) continue;
    const forPeople = list?.suggests?.kind === "person";
    if (kind === "person" && !forPeople) continue;
    if (people.has(norm(name)) && !forPeople && !(kind === "other" && list)) continue;
    // Without a list, plain words need to have been meant for one that could hold them.
    if (!list && (!named || (kind === "other" && !called && material.lists.every(({ suggests }) => suggests)))) continue;
    const already = kept.find((other) => norm(other.name) === norm(name) && other.list === (list?.name ?? null));
    const suggestedBy = whoSaid(kind === "other" ? null : wish.suggestedBy, line, material.people);
    if (already) {
      already.suggestedBy ??= suggestedBy;
      if (line.note !== null && !already.notes.includes(line.note)) already.notes.push(line.note);
      continue;
    }
    kept.push({
      name,
      list: list?.name ?? null,
      kind,
      workMedium: kind === "work" ? (medium ?? list?.suggests?.medium ?? null) : null,
      suggestedBy: suggestedBy && norm(suggestedBy) !== norm(name) ? suggestedBy : null,
      notes: line.note === null ? [] : [line.note],
      ...(called ? { called } : {}),
    });
  }
  return kept;
}

/**
 * The day without what is only about a list. Told of that, a model makes an
 * entry of "add Dune to my watch list", or has you watch it. `numbers` says
 * which quick note each one that is left was.
 */
export function withoutWishes(material: DayMaterial, lines: readonly Line[], wishes: readonly CheckedWish[]): { rest: DayMaterial; numbers: number[] } {
  const about = (text: string) => wishes.some(({ kind, name }) => (kind === "other" ? inPlainWords(name, text) : nameOf(name, text)) !== null);
  const names = wishes.map(({ name }) => name);
  const asking = (note: number | null) => [
    ...new Set(lines.filter((line) => line.note === note && about(line.text)).flatMap(({ sentences }) => sentences.filter((sentence, index) => index === sentences.length - 1 || about(sentence)))),
  ];
  const cut = (text: string, note: number | null) =>
    asking(note)
      .reduce((left, sentence) => left.replace(sentence, () => parted(sentence, { names, phrase: listPhrase(sentence, material.lists) }).day), text)
      .replace(/[ \t]{2,}/g, " ")
      .trim();
  const notes = material.notes.map((note, index) => ({ number: index + 1, note: { ...note, words: cut(note.words, index + 1) } })).filter(({ note }) => note.words !== "");
  return { rest: { ...material, journal: cut(material.journal, null), notes: notes.map(({ note }) => note) }, numbers: notes.map(({ number }) => number) };
}
