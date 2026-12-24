import { type AskedList, type CheckedWish, type ExtractedList, type LIST_HOLDS, type ListSuggests, NOT_FOR_THE_LOG, sortIn, TAG_STARTERS, useIn } from "@forget-me-not/schema";
import { parted } from "./besides.ts";
import { type LoggedThing, thingsIn } from "./filled.ts";
import { literally, norm, SMALL, words } from "./match.ts";
import type { AssistantRequest } from "./provider.ts";
import type { OwnTag } from "./tagging.ts";
import { bare, inPlainWords, isOfWords, isSaid, isSameWord, type KnownList, namesList, nameOf, NO_SUCH_LIST, PUTS, SAYS_LIST, sentencesOf } from "./wishes.ts";

/**
 * A new list, made because a note asks for one: "start a list of ramen places
 * to try: Kasama, Wasabi", "new list: packing for Austin". A rule finds the
 * sentence that asks, a model says what the list is called and what goes on it,
 * and rules check that against the words and say how the list behaves.
 */

// ---------------------------------------------------------------------------
// Finding the sentence
// ---------------------------------------------------------------------------

/** What may stand before "make a list" when it is said to the app, by the name it has or had. */
const TO_THE_APP = String.raw`(?:(?:ok(?:ay)?|hey|hi|so|and|also|then|oh|now|please|pls|just|clio|forget[ -]me[ -]not|note to self|(?:can|could|would|will) you(?: please)?|let['’]?s|help me(?: to)?|i(?: would|['’]d)? (?:want|like|love)(?: you)? to|i wanna)\b[\s,:]*)*`;
/** Where one can be asked for: at the start of a sentence, or in the middle, as in "dinner with Priya, then make a packing list". */
const START = String.raw`(?:^|(?<=[,;–—]\s*)|(?<=\s-\s+)|(?<=\s)(?=(?:and|then|also)\s))`;
/** A word between "a" and "list". After "to" it would be another list that something goes on: "add a kite to my gift list". */
const ITS = String.raw`(?:(?!(?:to(?![ -](?:do|read|watch|try|buy|see|eat|play|visit|go|listen|cook|bake|binge)\b)|on|onto|in|into|from|off|of)\b)[\p{L}\d'’&-]+\s+)`;
const LIST = String.raw`(?:check)?lists?\b`;
const MAKE = "(?:make|start|create|begin|open|build|set up|put together|write)";
const re = (pattern: string) => new RegExp(pattern, "iu");

const ASKS = [
  // "Start a list of …", "make me a packing list for …"
  re(`${START}${TO_THE_APP}${MAKE}(?: me| us)?(?: up)? (?:(?:a|an|another|the|my|our)\\s+)?${ITS}{0,4}${LIST}`),
  re(`${START}${TO_THE_APP}add (?:a|an|another)\\s+(?:new\\s+)?${LIST}`),
  // "New list: …", "a new list called …"
  re(`${START}${TO_THE_APP}(?:a |the |my )?new ${ITS}{0,3}${LIST}`),
  // "I'd like a list of …"
  re(`${START}${TO_THE_APP}(?:give me|i(?:['’]d| would)? (?:want|like|love|need)) (?:a|an|another)\\s+${ITS}{0,3}${LIST}(?= (?:of|for|called|named|with|to)\\b|:)`),
  // "Put Kasama and Wasabi on a new list …"
  re(`\\b(?:put|add|stick|throw|save)\\b.{1,300}\\b(?:on|onto|to|in|into) (?:a|an) (?:new|separate|fresh) ${ITS}{0,3}${LIST}`),
];
/** "Grocery list: eggs, milk", "List of people to thank: Dana, Sam". */
const HEADED = re(`^(?:-\\s*)?(?:(?:[\\p{L}'’&-]+\\s+){1,3}${LIST}(?: (?:for|to) [^:.!?\\n]{2,50})?|${LIST} (?:of|for) [^:.!?\\n]{2,70}):\\s*\\S`);
const MODAL = "(?:should|need|have|got|gotta|must|ought|could|might|will|would|like|love|want|going|gonna|plan|hope|try|to|really|probably|definitely|also|finally|just|maybe|totally|still)";
/** "We should make a list of …": they may want it, and have not asked for it. */
const MIGHT = re(`(?:^(?:(?:also|really|still) )?(?=(?:should|need|have|gotta|must|remember|don['’]?t forget)\\b)|\\b(?:i|we)(?:['’](?:ll|d|ve|re|m))? )(?:${MODAL} |remember |don['’]?t forget ){1,6}${MAKE.replace(")", "|keep)")}(?: up)?(?: (?:a|an|another|the|my|our))? ${ITS}{0,3}${LIST}`);

/** Said before the asking, in the same sentence: then it may only be something they mean to do, or do every week. */
const MEANS_TO = /\b(?:(?:need|have|has|got|want|wants|going|plan|hope|try|trying|like|likes|love|used) to|should|must|gotta|gonna|wanna|might|will|always|usually|every|whenever)\b|['’]ll\b/i;

/** Where in a note a new list is asked for. */
export interface ListAsked {
  sentences: string[];
  /** Which of them asks. What goes on the list is in there, or in the ones after it. */
  at: number;
  /** What the same sentence says before that: "Dinner with Priya". It is not in `sentences`. */
  before: string;
  outright: boolean;
}

export function asksForList(text: string, lists: readonly KnownList[]): ListAsked | null {
  const sentences = sentencesOf(text);
  // One you have already is not made again: what is said goes on it.
  const isHeaded = (sentence: string) => HEADED.test(sentence) && !lists.some((list) => namesList(sentence.slice(0, sentence.indexOf(":")), list) > 0);
  /** Where in the sentence it is asked for. */
  const from = (sentence: string) => (NO_SUCH_LIST.test(sentence) ? -1 : isHeaded(sentence) ? 0 : Math.min(...ASKS.map((pattern) => pattern.exec(sentence)?.index ?? Number.POSITIVE_INFINITY)));
  for (const [at, sentence] of sentences.entries()) {
    const start = from(sentence);
    if (start < 0 || !Number.isFinite(start)) continue;
    const before = sentence.slice(0, start).replace(/[\s,;–—-]+$/, "");
    if (MEANS_TO.test(before)) continue;
    return { sentences: sentences.with(at, sentence.slice(start)), at, before, outright: true };
  }
  const might = sentences.findIndex((sentence) => !NO_SUCH_LIST.test(sentence) && MIGHT.test(sentence));
  return might >= 0 ? { sentences, at: might, before: "", outright: false } : null;
}

// ---------------------------------------------------------------------------
// Reading it
// ---------------------------------------------------------------------------

const INSTRUCTIONS = `You help one person keep the lists in their private life log. In what they wrote they speak of a new list. You say what that list is.

- name: what it is called, in their own words and no longer than they say it: "Beaches to visit", "Garage sale". Leave out "a list of", "called", "my", and what goes on it.
- items: what they say to put on it, each by itself, the way they say it: "hinge for the gate". Leave out "a" and "the" in front, unless that is part of a title. Empty when they name nothing that goes on it.
- holds: what those things are, or what the list is for when nothing is on it yet. "films_and_shows", "books", "music", "podcasts", "games". "restaurants" for anywhere to eat or drink. "places" for anywhere else to go. "food_and_drink", "people". "something_else" for anything to pack, buy, give, do, ask, fix or remember.

What they tell of their day does not go on the list.

Examples:

Saw Tom. Start a list of things to fix in the garage: the door, that wobbly shelf and the light
{"name":"Things to fix in the garage","items":["door","that wobbly shelf","light"],"holds":"something_else"}

new list weekend reads circe the road and hamnet
{"name":"Weekend reads","items":["Circe","The Road","Hamnet"],"holds":"books"}

I want a list of the best beaches
{"name":"Best beaches","items":[],"holds":"places"}`;

/** Long enough for any list somebody says in one go. */
const MOST_TEXT = 4000;
const MOST_ITEMS = 60;

export const listRequest = ({ sentences, at }: ListAsked): AssistantRequest => ({
  shape: "newList",
  instructions: INSTRUCTIONS,
  text: sentences.slice(at).join("\n").slice(0, MOST_TEXT),
});

// ---------------------------------------------------------------------------
// Checking what the model made of it
// ---------------------------------------------------------------------------

const HOLDS: Record<(typeof LIST_HOLDS)[number], ListSuggests | null> = {
  films_and_shows: { kind: "work", medium: "movie" },
  books: { kind: "work", medium: "book" },
  music: { kind: "work", medium: "album" },
  podcasts: { kind: "work", medium: "podcast" },
  games: { kind: "work", medium: "game" },
  restaurants: { kind: "place", category: "restaurant" },
  places: { kind: "place" },
  // What is eaten belongs to a place, and people to thank are not people you were with. Both are only words here.
  food_and_drink: null,
  people: null,
  something_else: null,
};

/** What a list is for: by its name, as long as what goes on it is that. "Camping: tent, stove" is no list of campsites. */
function whatFor(name: string, holds: ExtractedList["holds"], isEmpty: boolean): ListSuggests | null {
  if (NOT_FOR_THE_LOG.test(name)) return null;
  const byName = sortIn(name);
  const byItems = HOLDS[holds];
  if (byName?.kind === "person") return byItems;
  if (byName?.kind === "dish") return holds === "food_and_drink" || isEmpty ? byName : byItems;
  if (byName && (byName.kind === byItems?.kind || isEmpty)) return byName;
  return byItems;
}

const capital = (text: string) => text.replace(/^\p{Ll}/u, (letter) => letter.toUpperCase());

/** From where they say what the list is: "a list for books Sam recommended" is not called "Sam recommended". */
function fromItsStart(name: string, sentence: string): string {
  const [, before = "", its = ""] = /^(.*?\blists? (?:of|for|called|named|titled)[:,]? )(.*)$/is.exec(sentence) ?? [];
  const at = its.toLowerCase().indexOf(name.toLowerCase());
  return before && at > 0 && words(its.slice(0, at)).length <= 3 && !/[.,;:]/.test(its.slice(0, at)) ? its.slice(0, at + name.length) : name;
}

const FOR_WHAT = /^ for (?!(?:me|us|you|now|later|today|tonight|tomorrow)\b)[^:,.;!?\n]{2,40}(?=\s*(?:[:.!?\n]|$))/i;
/** With what they say it is for: "wine list for the wedding", and not only "wine list". */
function withItsEnd(name: string, sentence: string, items: readonly string[]): string {
  const at = sentence.toLowerCase().indexOf(name.toLowerCase());
  const its = name === "" || at < 0 ? undefined : FOR_WHAT.exec(sentence.slice(at + name.length))?.[0];
  return its && !items.some((item) => its.toLowerCase().includes(item.trim().toLowerCase())) ? `${name}${its.trimEnd()}` : name;
}

/** What the list is called, without "a list of" and "my" in front. Null when that leaves nothing. */
function calledIn(given: string, sentence: string, said: readonly string[], items: readonly string[]): string | null {
  const name = withItsEnd(fromItsStart(bare(given.replace(/[:\n].*$/s, "")), sentence), sentence, items)
    .replace(/^(?:(?:a|an|the|my|our) )?(?:new )?(?:list (?:of|for|called|named|titled|with) )/i, "")
    .replace(/^(?:my|our|the|a|an|some) (?=\S)/i, "");
  const own = words(name).filter((word) => !SMALL.has(word) && !/^(?:new|list|lists)$/.test(word));
  return own.length > 0 && isSaid(name, said) ? capital(name).slice(0, 100) : null;
}

/** Written like a name: "Green Mill", and not "the arcade" or "pottery class". A note without any capitals does not tell. */
function isNamed(item: string, text: string): boolean {
  const its = item.replace(/^(?:the|a|an) /i, "");
  const at = text.toLowerCase().indexOf(its.toLowerCase());
  return /^(?:\d+ )?\p{Lu}/u.test(at < 0 ? its : text.slice(at)) || !/\p{Ll}[^.:!?\n]* \p{Lu}/u.test(text);
}

/** Keeps what the words bear out. Null when no name for the list is in them. */
export function checkList(found: ExtractedList, { sentences, at, outright }: ListAsked): AskedList | null {
  const text = sentences.slice(at).join("\n");
  const said = words(text);
  const name = calledIn(found.name, sentences[at] ?? "", said, found.items);
  if (!name) return null;
  const holds = whatFor(name, found.holds, found.items.length === 0);
  // A list called "Date night ideas" may have a restaurant on it and an evening of pottery. Only what goes by a name is a place.
  const mayBeWords = holds?.kind === "place" && sortIn(name)?.kind !== "place";
  const items: AskedList["items"] = [];
  for (const given of found.items.slice(0, MOST_ITEMS)) {
    const asWords = !holds || (mayBeWords && !isNamed(bare(given), text));
    const item = asWords ? inPlainWords(given, text) : nameOf(bare(given.replace(/^\s*[-*•]\s*/, "")), text);
    if (item && norm(item) !== norm(name) && !items.some((other) => norm(other.name) === norm(item))) items.push({ name: capital(item).slice(0, 200), asWords });
  }
  const suggests = items.length > 0 && items.every(({ asWords }) => asWords) ? null : holds;
  const use = useIn(name, suggests);
  // Plain words are mostly things to pack, buy or do, and ticking them off is the point.
  return { name, ranked: use === "best", ticksOff: use === "todo" || (suggests === null && use !== "best"), suggests, items, outright };
}

/** The list somebody speaks of as if there was one: "add milk to the shopping list". What they want on it says what it holds. */
export function listCalled(name: string, wishes: readonly CheckedWish[]): AskedList {
  const sort = sortIn(name);
  const [first] = wishes;
  const suggests = !first || first.kind === "other" || isOfWords({ name, suggests: null }) ? null : sort?.kind === first.kind ? sort : { kind: first.kind, ...(first.workMedium ? { medium: first.workMedium } : {}) };
  const ranked = useIn(name, suggests) === "best";
  return { name, ranked, ticksOff: !ranked, suggests, items: [], outright: true };
}

/** Whether two names are of one list: "Packing for Austin" and "Austin packing list". */
export function isSameList(one: string, other: string): boolean {
  const topicOf = (name: string) => words(name).filter((word) => !/^(?:a|an|the|my|our|of|for|to|on|in|at|and|with|new|lists?)$/.test(word));
  const [a, b] = [topicOf(one), topicOf(other)];
  if (norm(one) === norm(other)) return true;
  return a.length > 0 && a.length === b.length && a.every((word) => b.some((its) => isSameWord(word, its)));
}

/** Words that only ask for the list and say where on it something goes. */
const ASKING = new Set(
  "make start create begin open build set together write add put stick throw save give new list lists checklist called named titled please pls can could would will you want like love wanna let's lets hey okay ok clio note self just also top first last start end there with following things".split(" "),
);

// ---------------------------------------------------------------------------
// A list of what is in the log already
// ---------------------------------------------------------------------------

/** What an entry with one of the usual tags is called. "Car" is only what one is about, so there is no list of cars. */
const ONE_WITH: Record<string, readonly string[]> = { gift: ["gift", "present"], concert: ["concert", "gig"], exercise: ["workout"], travel: ["trip"], party: ["party"] };
/** Before the word for it: "make me a list of every single". */
const ASKS_FOR_ALL = new Set([...SMALL, ...ASKING, "all", "every", "each", "single", "any", "our", "should", "really", "need", "we", "ve", "d"]);
/** After it, only that it happened: "I've been to so far". Whatever else is there narrows it down, or is still to come. */
const THAT_HAPPENED = new Set("i we ve have had been to gave given got gotten received went gone did done made seen saw heard and or ever so far please in the my our log".split(" "));

/** And what goes on it right away: "and add the blanket I gave Mom", "Put the scarf on it too." */
const PUT_THERE = new RegExp(`(?:^|[,;]\\s*|\\s+(?=(?:and|then|also)\\s))(?:(?:and|then|also|please)\\s+)*${PUTS.source}\\s+(.+?)(?:\\s+(?:on|to|onto|in|into)\\s+(?:it|there|that|(?:the|this|that)\\s+(?:new\\s+)?(?:one|list)))?(?:\\s+(?:too|please|as well))?\\s*[.!?]*$`, "iu");

const severalOf = (one: string) => (/[^aeiou]y$/i.test(one) ? `${one.slice(0, -1)}ies` : /(?:s|x|z|ch|sh)$/i.test(one) ? `${one}es` : `${one}s`);

/**
 * "Make a list of all my gifts" asks for what the log has already: such a list
 * fills itself from the tag. "Gift ideas", "gifts for Theo" and "concerts to go
 * to" do not. What they put on it in the same breath is something for the log.
 */
export function listOfTagged({ sentences, at, outright }: ListAsked, own: readonly OwnTag[]): { list: AskedList; things: LoggedThing[]; /** The sentences after it that say what goes there. */ after: string[] } | null {
  const asking = sentences[at] ?? "";
  const starters = TAG_STARTERS.flatMap(({ name }) => (ONE_WITH[name] ?? []).map((one) => ({ one, tag: own.find((tag) => norm(tag.name) === norm(name))?.name ?? name })));
  for (const { one, tag } of [...own.map(({ name }) => ({ one: name, tag: name })), ...starters]) {
    const several = /s$/i.test(one) ? one : severalOf(one);
    const found = new RegExp(`(?<![\\p{L}\\p{N}])(?:${literally(several)}|(?<=\\b(?:every|each)\\s+(?:single\\s+)?)${literally(one)})(?![\\p{L}\\p{N}])`, "iu").exec(asking);
    if (!found) continue;
    const rest = asking.slice(found.index + found[0].length);
    const put = PUT_THERE.exec(rest);
    const about = put ? rest.slice(0, put.index) : rest;
    const isOnly = words(asking.slice(0, found.index)).every((word) => ASKS_FOR_ALL.has(word)) && words(about).every((word) => THAT_HAPPENED.has(word));
    // "To" at the end is where they have been, and before anything else what they mean to do.
    if (!isOnly || /\bto\s+(?!so\b)\p{L}/iu.test(about)) continue;
    const list = { name: capital(several), ranked: false, ticksOff: false, suggests: null, items: [], outright, tag };
    if (!outright) return { list, things: [], after: [] };
    const next = sentences.slice(at + 1);
    const over = next.findIndex((sentence) => SAYS_LIST.test(sentence.replace(/\b(?:the|this|that)\s+(?:new\s+)?list\b/i, "")) || PUT_THERE.exec(sentence)?.index !== 0);
    const after = over < 0 ? next : next.slice(0, over);
    const things = [put?.[1], ...after.map((sentence) => PUT_THERE.exec(sentence)?.[1])].flatMap((what) => (what ? thingsIn(what, sentences.slice(0, at)) : []));
    return { list, things, after };
  }
  return null;
}

/** The note without what is only about the list, for the day. */
export function withoutList({ sentences, at, before, outright }: ListAsked, text: string, { name, items, tag }: AskedList): string {
  if (!outright) return text;
  const names = [name, ...items.map((item) => item.name)];
  const used = new Set(names.flatMap(words));
  const isOver = (sentence: string) => words(sentence).every((word) => used.has(word) || SMALL.has(word) || ASKING.has(word));
  const asking = sentences[at] ?? "";
  // "Every concert I went to" tells of no day.
  const day = [parted(before, { names: [], phrase: null }).day, tag === undefined ? parted(asking, { names, phrase: null }).day : ""].filter(Boolean).join(", ");
  const start = text.indexOf(before === "" ? asking : before);
  const whole = text.slice(start, text.indexOf(asking, start) + asking.length);
  return [[whole, day] as const, ...sentences.slice(at + 1).filter(isOver).map((sentence) => [sentence, ""] as const)]
    .reduce((rest, [said, left]) => rest.replace(said, () => left), text).replace(/[ \t]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}
