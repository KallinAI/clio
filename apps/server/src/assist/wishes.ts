import { belongsOn, type CheckedWish, type ExtractedWish, type ListSuggests, type ThingKind, type WorkMedium } from "@clio/schema";
import { norm, SMALL, words } from "./match.ts";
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

const WISH_INSTRUCTIONS = `You help one person keep their lists in Clio, their private life log. They have lists of films to watch, books to read, restaurants to try and the like. From the lines they wrote, you pick out what they want to put on a list. The app asks them before anything goes on one.

You are given their lists, each with what it is for, and a few numbered lines from their day.

For each thing they want on a list, fill in:

- line: the number of the line it is in.
- name: only its name, the way its cover or its sign has it: "Dune", not "dune" and not "the movie Dune".
- list: the name of the list it goes on, copied exactly from the lists you are given. When they say which list, take that one, whatever they call it: "my watch list" and "movies to see" both mean a list for films to watch. When they do not say, take the one it fits. Null when none fits.
- kind: "work" for a film, show, book, album, song, podcast or game. "place" for a restaurant, a bar, a park or a town. "dish" for something to eat or drink. "person" for someone.
- workMedium: movie, tv, book, album, song, podcast or game for a work. Null for anything else.
- suggestedBy: the name of whoever recommended it or told them about it. Null when nobody did.

Several things in one line are several items. Leave out:

- what they already watched, read, or went to
- what they give no name for, like "a good book" or "that new ramen place"
- people to call or see, errands, appointments and things to buy
- what somebody else wants for themselves

When nothing is left, the list of items is empty. That is often so.

Example, with the lists "Movie night" (films and shows still to see) and "Books" (books still to read):

1. Tom says Heat is a classic, stick it on the movie night list
2. I have to pick up the dry cleaning and call my sister
{"items":[{"line":1,"name":"Heat","list":"Movie night","kind":"work","workMedium":"movie","suggestedBy":"Tom"}]}`;

// ---------------------------------------------------------------------------
// Finding the sentences
// ---------------------------------------------------------------------------

/** Taking something off a list is done on the list. */
const TAKES_OFF = /\b(take|took|remove[ds]?|delete[ds]?|cross(ed)?|tick(ed)?|check(ed)?|scratch(ed)?)\b.*\b(off|from)\b/i;
const WANTS =
  /\b(want(ed)?|wanna|need|have|has|['’]ve|got|gotta|should|must|love|like|dying|hop(e|ing)|plan(ning)?|remind me|remember|don['’]?t forget|excited|looking forward|can['’]?t wait)\b(?:\s+[\w'’]+){0,3}?\s+(watch|see|read|try|check(ing)? out|visit|go|get|listen to|play|eat at)\b/i;
const IS_TOLD =
  /\b(recommend(s|ed|ing)?|suggest(s|ed|ing)?|(told|tells?|telling) (me|us) (about|to|that)|sa(ys?|id) (that )?(i|we)\b|sw(ears?|ore) by|rav(e|es|ed|ing) about)\b/i;
/** It, she: what is meant is in the sentence before. */
const POINTS_BACK = /\b(it|that|them|those|both|this|there|she|he|they)\b/i;
/** Says of a sentence, apart from the wish itself, that something happened. Then it stays part of the day. */
const HAPPENED =
  /\b(had|went|saw|seen|met|ate|drank|watched|finished|called|talked|spoke|visited|came|was|were|did|made|cooked|played|listened|walked|drove|took|spent|celebrated|breakfast|brunch|lunch|dinner|supper|coffee|drinks|party|today|tonight|yesterday|(this|in the) (morning|afternoon|evening))\b/i;

/** A sentence that sounds like something for a list. */
interface Line {
  /** What the model is given: the sentence, after the one it refers back to. */
  text: string;
  sentences: string[];
  /** The number of the quick note it is in. Null in what they told of the day. */
  note: number | null;
}

const sentencesOf = (text: string) => text.split(/(?<=[.!?])\s+(?=[\p{Lu}\d"“])|\n+/u).map((sentence) => sentence.trim()).filter(Boolean);

function asks(sentence: string, lists: readonly KnownList[]): boolean {
  if (TAKES_OFF.test(sentence)) return false;
  return /\b\w*lists?\b/i.test(sentence) || WANTS.test(sentence) || IS_TOLD.test(sentence) || listPhrase(sentence, lists) !== null;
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
      return [{ text: its.join(" "), sentences: its, note }];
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
  const what = !suggests ? "anything" : suggests.medium ? FOR[suggests.medium] : suggests.category === "restaurant" ? "restaurants" : FOR_KIND[suggests.kind];
  const verb = (suggests?.medium && STILL_TO[suggests.medium]) ?? (suggests?.kind === "place" ? STILL_TO.place : undefined) ?? "do";
  return `- ${name} (${ranked ? "the best " : ""}${what}${isToDo(list) ? ` still to ${verb}` : isUnderWay(list) ? " begun already" : ""})`;
}

export function wishRequest(lines: readonly Line[], lists: readonly KnownList[]): AssistantRequest {
  return {
    shape: "lists",
    instructions: WISH_INSTRUCTIONS,
    text: `<lists>\n${lists.map(describeList).join("\n")}\n</lists>\n\n<lines>\n${lines.map(({ text }, index) => `${index + 1}. ${text}`).join("\n")}\n</lines>`,
  };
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
const NO_TOPIC = new Set([...SMALL, "list", "lists", "please", "want", "things", "stuff", "one", "new", "try", "add", "put"]);

const stem = (word: string) => word.replace(/(ing|es|s)$/, "");

/** How well some words fit a list: by its own name first, then by what it is for. Zero when they do not. */
export function likeness(phrase: string, list: KnownList): number {
  const said = words(phrase.replace(/\b(watch|read|play)lists?\b/gi, "$1"));
  const its = words(list.name).filter((word) => !SMALL.has(word));
  const own = said.filter((word) => !NO_TOPIC.has(word) && its.some((other) => stem(other) === stem(word))).length;
  const topic = said.some((word) => TOPICS.some(([about, fits]) => about.test(word) && fits(list)));
  return own * 2 + (topic ? 1 : 0);
}

/** How well some words name a list. Zero or less when they do not. */
export function namesList(phrase: string, list: KnownList): number {
  const like = likeness(phrase, list);
  if (like === 0) return 0;
  // "My restaurants list" is the one still to do. The favorites, and what is under way, are only meant when they are called that.
  if (FAVORITE.test(phrase) !== (list.ranked && !list.ticksOff) || UNDER_WAY.test(phrase) !== isUnderWay(list)) return like - 2;
  return list.ranked || list.ticksOff ? like : like - 0.5;
}

/** The words of a sentence that say which list: "watch" in "add it to my watch list". Null when it does not speak of a list. */
function listPhrase(sentence: string, lists: readonly KnownList[]): string | null {
  const said =
    /\b(?:on|to|onto|in|into)\s+(?:my|the|our)\s+([^.,;:!?]*?\s*\w*)\s*\blists?\b/i.exec(sentence)?.[1] ??
    /\b((?:[\w'’-]+\s+){0,3}(?:[\w'’-]+\s+|watch|read|play))lists?\b/i.exec(sentence)?.[1] ??
    (/\b(?:add|put|stick|throw)\b/i.test(sentence) ? /\b(?:on|to|onto|in|into)\s+(?:my|the|our)\s+([^.,;:!?]+)/i.exec(sentence)?.[1] : undefined);
  if (said !== undefined) return said;
  // "To read: Babel", "Kasama for restaurants to try".
  const heading = /^([^:]{2,40}):\s*\S/.exec(sentence)?.[1];
  if (heading !== undefined && lists.some((list) => namesList(heading, list) > 0)) return heading;
  const plain = words(sentence).join(" ");
  return lists.find(({ name }) => words(name).filter((word) => !SMALL.has(word)).length > 1 && plain.includes(words(name).join(" ")))?.name ?? null;
}

/** What someone wants to do with a work, which says what it is when the model does not. */
const VERBS: [RegExp, WorkMedium][] = [
  [/\b(show|series|season)\b/i, "tv"],
  [/\b(watch|see|movie|film)\b/i, "movie"],
  [/\b(read|book|novel)\b/i, "book"],
];

/** Whether something wanted belongs on a list by what it is. Only on one with things still to do: nobody has favorites they have not tried. */
function fits(list: KnownList, wish: ExtractedWish, medium: WorkMedium | null): boolean {
  if (!isToDo(list) || !list.suggests) return false;
  return belongsOn(list.suggests, { kind: wish.kind, name: wish.name, data: medium ? { medium } : {}, tags: [] });
}

/** The list a wish goes on. `named` says that they spoke of one, so that not finding it is worth asking about. */
function listFor(wish: ExtractedWish, line: Line, medium: WorkMedium | null, lists: readonly KnownList[]): { list: KnownList | null; named: boolean } {
  // Small models copy the list with what it is for behind it: "To watch (films and shows still to see)".
  const given = norm(wish.list ?? "").replace(/\s*\(.*$/, "");
  const picked = lists.find(({ name }) => norm(name) === norm(wish.list ?? "") || norm(name) === given) ?? null;
  const phrase = listPhrase(line.sentences.at(-1) ?? "", lists);
  const topical = phrase === null ? [] : words(phrase).filter((word) => !NO_TOPIC.has(word));
  if (phrase !== null && topical.length > 0) {
    const scored = lists.map((list) => ({ list, score: namesList(phrase, list) })).filter(({ score }) => score > 0);
    const best = Math.max(...scored.map(({ score }) => score));
    const tied = scored.filter(({ score }) => score === best).map(({ list }) => list);
    return { list: tied.find((list) => list === picked) ?? tied[0] ?? null, named: true };
  }
  if (picked && (fits(picked, wish, medium) || (isToDo(picked) && !picked.suggests))) return { list: picked, named: phrase !== null };
  return { list: lists.find((list) => fits(list, wish, medium)) ?? null, named: phrase !== null };
}

const NOT_NAMES = new Set([
  ...SMALL, "i", "you", "movie", "film", "show", "book", "novel", "album", "song", "podcast", "game", "restaurant", "place", "bar", "cafe", "one", "ones", "new", "good", "great", "some",
  "something", "somewhere", "someone", "more", "less", "that", "these", "those", "list",
]);

/** Its name alone: "the movie Dune" is "Dune", and "Martyr! by Kaveh Akbar" is "Martyr!". */
function nameOf(given: string, text: string): string | null {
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

export const literally = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** "We finished The Bear, want to see Slow Horses next": only the second is still wanted. */
const isDone = (name: string, text: string) =>
  new RegExp(`\\b(watched|finished|saw|seen|tried|visited|went to|been to|ate at|started|loved)\\s+(the |a |an )?${literally(name)}`, "i").test(text);

const SAYS = /(?:^|[\s,;(])(\p{Lu}[\p{L}'’-]+(?:\s\p{Lu}[\p{L}'’-]+)?)(?:\s(?:and|&)\s\p{Lu}[\p{L}'’-]+)?\s(?:(?:also|just|both|really|always|keeps?)\s)*(?:recommend(?:s|ed)|suggest(?:s|ed)|says?|said|told|telling|swears?|swore|raves?|raved)\b/u;
const NOBODY = new Set(["i", "me", "myself", "we", "she", "he", "they", "it", "everyone", "everybody", "someone", "somebody", "people", "my", "our", "who"]);

/** Who told them about it, by the name in the sentence. Someone without a name, like "my brother", is left out. */
function whoSaid(given: string | null, { text }: Line, people: DayMaterial["people"]): string | null {
  const known = new Set(people.flatMap((person) => [person.name, ...person.aliases]).flatMap(words));
  const isNamed = (name: string) => {
    const own = words(name);
    if (own.length === 0 || own.some((word) => NOBODY.has(word)) || !own.every((word) => words(text).includes(word))) return false;
    return own.some((word) => known.has(word)) || new RegExp(`(^|[^\\p{L}])${literally(name.trim())}($|[^\\p{L}])`, "u").test(text) && /^\p{Lu}/u.test(name.trim());
  };
  // Of several people the first is kept: a list has room for one.
  const candidates = [given, ...(given?.split(/\s*(?:,|&|\band\b)\s*/) ?? []), SAYS.exec(text)?.[1]];
  return candidates.find((name): name is string => Boolean(name) && !/,|&|\band\b/.test(name as string) && isNamed(name as string))?.trim().slice(0, 200) ?? null;
}

/** Keeps what the sentences bear out, on a list there is. */
export function checkWishes(found: readonly ExtractedWish[], lines: readonly Line[], material: DayMaterial): CheckedWish[] {
  const kept: CheckedWish[] = [];
  const people = new Set(material.people.flatMap((person) => [person.name, ...person.aliases]).map(norm));
  for (const wish of found.slice(0, 40)) {
    const line = [lines[wish.line - 1], ...lines].find((one) => one !== undefined && nameOf(wish.name, one.text) !== null);
    const name = line ? nameOf(wish.name, line.text) : null;
    if (!line || !name || isDone(name, line.text)) continue;
    const own = line.sentences.at(-1) ?? "";
    const medium = wish.kind === "work" ? (wish.workMedium ?? VERBS.find(([said]) => said.test(own))?.[1] ?? null) : null;
    const { list, named } = listFor(wish, line, medium, material.lists);
    const forPeople = list?.suggests?.kind === "person";
    if (people.has(norm(name)) && !forPeople) continue;
    // A list for something says what is on it. Without a list, only what has a title or a sign is worth asking about.
    const kind = list?.suggests && !(list.suggests.kind === "place" && wish.kind === "dish") ? list.suggests.kind : wish.kind;
    if (!list && (!named || kind === "dish" || kind === "person")) continue;
    if (kind === "person" && !forPeople) continue;
    const already = kept.find((other) => norm(other.name) === norm(name) && other.list === (list?.name ?? null));
    const suggestedBy = whoSaid(wish.suggestedBy, line, material.people);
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
    });
  }
  return kept;
}

/** Whether a sentence says nothing apart from what they want on a list. */
const onlyAsks = (sentence: string) => !HAPPENED.test(sentence.replace(WANTS, " ").replace(IS_TOLD, " "));

/**
 * The day without the sentences that are only about a list. Told of them, a
 * model makes an entry of "add Dune to my watch list", or has you watch it.
 * `numbers` says which quick note each one that is left was.
 */
export function withoutWishes(material: DayMaterial, lines: readonly Line[], wishes: readonly CheckedWish[]): { rest: DayMaterial; numbers: number[] } {
  const about = (text: string) => wishes.some((wish) => nameOf(wish.name, text) !== null);
  const gone = (note: number | null) =>
    lines.filter((line) => line.note === note && about(line.text)).flatMap(({ sentences }) => sentences.filter((sentence, index) => onlyAsks(sentence) && (index === sentences.length - 1 || about(sentence))));
  const cut = (text: string, note: number | null) => gone(note).reduce((left, sentence) => left.replace(sentence, () => ""), text).replace(/[ \t]{2,}/g, " ").trim();
  const notes = material.notes.map((note, index) => ({ number: index + 1, note: { ...note, words: cut(note.words, index + 1) } })).filter(({ note }) => note.words !== "");
  return { rest: { ...material, journal: cut(material.journal, null), notes: notes.map(({ note }) => note) }, numbers: notes.map(({ number }) => number) };
}
