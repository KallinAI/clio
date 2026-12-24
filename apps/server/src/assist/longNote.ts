import { type Company, type ExtractedLink, type ExtractedNote, judgedIn, type LinkRole, listedNames, type MainThing, mainThings, type NamedInNote, namedInNote, type Reaction, saidCompany, saidFound, type WorkMedium } from "@forget-me-not/schema";
import type { ZodType } from "zod";
import type { StoredExchange } from "../db/schema.ts";
import { literally, norm, words } from "./match.ts";
import { isCrowd } from "./oldNoteRules.ts";
import { placesOf } from "./pieces.ts";
import type { Assistant, AssistantProblem, AssistantRequest } from "./provider.ts";
import { judgesIt } from "./reaction.ts";
import { asker } from "./read.ts";

/**
 * A long note has a whole day in it, and drifts off. Read in one go, a small
 * model keeps to what has a name in the first place, and overlooks whoever is
 * named in passing and whatever nobody was at: a shift, an exam, a door hung.
 * Each thing by itself it does well. So a long note is asked about in small
 * steps, and each has a request here:
 *
 * - bare lists of everybody and everything it names, one kind at a time,
 * - the main things of the day, which are what its entries become,
 * - how you and each of the people had to do with each other that day,
 * - how you liked each thing you ate, read or saw.
 *
 * What comes of it is held against the note once more (thatDay.ts), and rules
 * from the note's own words have the last say. `readLong` in oldNote.ts puts it
 * all together, and pieces.ts says which words go with what.
 */

/** Up to so many words a note is read well in one go. */
export const READ_WELL = 40;
export const isLong = (told: string) => told.trim().split(/\s+/).length > READ_WELL;

const PEOPLE = `Someone wrote a note about their day. List the name of every person in it, as the note writes it, in the order they come up. Family without a name counts too: "mom", "my brother". Go through the note from the first word to the last, so that nobody is left out. Leave out places, titles, and groups like "the kids".`;

const PLACES = `Someone wrote a note about their day. List the name of every place in it, as the note writes it, in the order they come up: every restaurant, bar, shop, cinema, park, museum, building, street and town. Go through the note from the first word to the last, so that nothing is left out. Leave out people, titles, and places without a name like "the kitchen" or "the store".`;

const NAMED = `Someone wrote a note about their day. List everything in it that has a name, as the note writes it, in the order it comes up. Go through the note from the first word to the last, so that nothing is left out.

- food: every dish and everything else to eat.
- drinks: everything to drink.
- films: every film and show.
- books: every book.
- music: every album, song, concert and podcast.
- games: every game that is played, on a table, with cards or on a screen.`;

const THINGS = `Someone wrote a note about their day, and it drifts off: into wishes, plans, memories, and what other people did. Say what the writer themselves did that day. List the main things, one to four, in the order of the note. For each:

- words: the first few words of the note that tell of it, copied.
- title: what they did, in three to six plain words, like a heading in a diary: "Dinner at Joe's with Ben", "Painted the bathroom", "Long day at work".

Leave out what is only wished for, planned or remembered, what somebody else did, and small things said in passing.`;

const companyOf = (named: string) => `Someone wrote a note about their day. After it come the people it names, numbered. Say for each one how the writer had to do with them on that very day.

- words: the words of the note that tell of this person, copied.
- did: what this person did that day according to them, and whether the writer was with them, in a few plain words.
- how:
  - together: the writer and this person were in the same place that day. They met, ate, worked, traveled or did something together, or this person did something for the writer there.
  - call: they talked on the phone that day.
  - video: they had a video call that day.
  - message: they wrote to each other that day.
  - apart: that day this person was somewhere else, or did something without the writer.
  - another day: it is a memory, a plan, a wish or an invitation.
${named}`;
const COMPANY = companyOf("  - only named: the writer only spoke of them, thought of them, or something is called after them.");
/** A short note was asked for its people and nothing else, so its cats and restaurants are among them. */
const COMPANY_IF_ANY = companyOf(`  - only named: the writer only spoke of them or thought of them.
  - a pet: this is a dog, a cat or another animal, and nobody to talk to.
  - a business: this is only what a restaurant, a shop or a bar is called. Whoever has the writer over at their home is together with them.`);

const FOUND = `Someone wrote a note about their day. After it come things from it, numbered: what they ate and drank, and what they watched, read, listened to or played. Say for each one how the writer found it.

- words: the few words of the note in which the writer says how it was, copied. Leave this empty when the note does not say how it was.
- how:
  - loved: they were delighted: "amazing", "the best I ever had", "so good".
  - liked: it was good.
  - fine: it was all right and no more than that: "okay", "meh", "nothing special".
  - disliked: it was bad, or a letdown.
  - not said: the note only says that they had it or saw it, or only somebody else says how it was.`;

export const peopleRequest = (told: string): AssistantRequest => ({ shape: "names", instructions: PEOPLE, text: `<note>\n${told}\n</note>` });
export const placesRequest = (told: string): AssistantRequest => ({ shape: "names", instructions: PLACES, text: `<note>\n${told}\n</note>` });
export const namedRequest = (told: string): AssistantRequest => ({ shape: "named", instructions: NAMED, text: `<note>\n${told}\n</note>` });
export const thingsRequest = (told: string): AssistantRequest => ({ shape: "things", instructions: THINGS, text: `<note>\n${told}\n</note>` });

export const companyRequest = (told: string, names: readonly string[], isShort = false): AssistantRequest => ({
  shape: "company",
  instructions: isShort ? COMPANY_IF_ANY : COMPANY,
  text: `<note>\n${told}\n</note>\n<people>\n${names.map((name, at) => `${at + 1}. ${name}`).join("\n")}\n</people>`,
});

export const foundRequest = (told: string, names: readonly string[]): AssistantRequest => ({
  shape: "found",
  instructions: FOUND,
  text: `<note>\n${told}\n</note>\n<things>\n${names.map((name, at) => `${at + 1}. ${name}`).join("\n")}\n</things>`,
});

/** A list of things from a note, each asked about by its number. None, when nothing can be made of the answer. Fails with an AssistantProblem. */
export async function eachOf<T extends { number: number }>(names: readonly string[], ask: () => Promise<readonly T[]>): Promise<[name: string, said: T][]> {
  if (names.length === 0) return [];
  const answers = await ask().catch((problem: AssistantProblem) => {
    if (!problem.invalid) throw problem;
    return [];
  });
  return answers.flatMap((said): [string, T][] => {
    const name = names[said.number - 1];
    return name === undefined ? [] : [[name, said]];
  });
}

/**
 * How the writer and everybody a note names had to do with each other that day,
 * by their names. Asked only when it was, "Neil was out on the ice with his
 * brother" is of that day, and Neil was there. Fails with an AssistantProblem.
 */
export async function howTogether(assistant: Assistant, told: string, names: readonly string[], transcript: StoredExchange[], isShort = false): Promise<ReadonlyMap<string, Company>> {
  const said = await eachOf(names, async () => (await asker(assistant, transcript).ask(companyRequest(told, names, isShort), saidCompany)).reply.people);
  return new Map(said.map(([name, { how }]) => [name, how]));
}

/**
 * How the writer found what they had, read and saw. "Honestly the best thing
 * that happened to me all week" is about the congee of the sentence before, and
 * no rule knows that. The model does, and also finds that somebody loved what
 * only made them cry, so the words it goes by have to judge something. What
 * plain words like "they were good" come to is known without it. Fails with an
 * AssistantProblem.
 */
export async function howFound(assistant: Assistant, told: string, names: readonly string[], transcript: StoredExchange[]): Promise<ReadonlyMap<string, Reaction>> {
  const said = await eachOf(names, async () => (await asker(assistant, transcript).ask(foundRequest(told, names), saidFound)).reply.things);
  return new Map(
    said.flatMap(([name, { how, words: copied }]): [string, Reaction][] => {
      if (how === "not said" || !judgesIt(copied, name, told)) return [];
      const plainly = judgedIn(copied);
      return [[name, plainly === null || plainly === "unclear" ? how : plainly]];
    }),
  );
}

/** "One of those videos", "Isla's orchestra", "his trombone solo": what it was, and not what it is called. */
const NO_TITLE = /^(?:(?:an?|the|some|one of|those|these|old|new)\s+)*(?:podcasts?|videos?|movies?|films?|shows?|books?|songs?|music|albums?|games?|episodes?)$|\b(?:orchestra|band|choir|recital|solo)$/i;

/** What a long note names, and what it is about. */
export interface AskedAbout {
  people: string[];
  places: string[];
  /** Null when nothing could be made of the answer, and then it says nothing about what the note does not name. */
  named: NamedInNote | null;
  things: MainThing[];
}

/** The answer to one of these, or null when nothing can be made of it. Fails with an AssistantProblem. */
export const answerTo = <T>(assistant: Assistant, request: AssistantRequest, form: ZodType<T>, transcript: StoredExchange[]): Promise<T | null> =>
  asker(assistant, transcript)
    .ask(request, form)
    .then(({ reply }) => reply)
    .catch((problem: AssistantProblem) => {
      if (!problem.invalid) throw problem;
      return null;
    });

/** Everybody a note names, whether they were there or not. Fails with an AssistantProblem. */
export const peopleIn = async (assistant: Assistant, told: string, transcript: StoredExchange[]): Promise<string[]> => (await answerTo(assistant, peopleRequest(told), listedNames, transcript))?.names ?? [];

/** What a long note names and what it is about. Where nothing can be made of an answer, it is read without. Fails with an AssistantProblem. */
export async function askAbout(assistant: Assistant, told: string, transcript: StoredExchange[]): Promise<AskedAbout> {
  const ask = <T>(request: AssistantRequest, form: ZodType<T>) => answerTo(assistant, request, form, transcript);
  const people = await peopleIn(assistant, told, transcript);
  const places = await ask(placesRequest(told), listedNames);
  const named = await ask(namedRequest(told), namedInNote);
  const things = await ask(thingsRequest(told), mainThings);
  const titled = (names: readonly string[]) => names.filter((name) => !NO_TITLE.test(name.trim()));
  return {
    people,
    places: places?.names ?? [],
    named: named && { ...named, films: titled(named.films), books: titled(named.books), music: titled(named.music), games: titled(named.games) },
    things: (things?.things ?? []).filter(({ title }) => title.trim() !== ""),
  };
}

/** "Went to King Soopers", "Movie at the Savoy with Nish": where a heading says you were. */
const WHERE_TO = /\b(?:to|at)\s+((?:the\s+)?\p{Lu}[\p{L}\d'’&.-]*(?:\s+(?:(?:of|the|and|&)\s+)?\p{Lu}[\p{L}\d'’&.-]*)*)(?=$|\s+(?:with|for|and|after|before)\b)/u;
/** The places that headings name and that are on no list, as long as the note has them too. */
export function placesIn(headings: readonly string[], { people, places }: Pick<AskedAbout, "people" | "places">, told: string): string[] {
  const known = [...people, ...places].map((name) => words(name).join(" "));
  const found = headings.flatMap((heading) => WHERE_TO.exec(heading)?.[1] ?? []).filter((name) => {
    const its = words(name).join(" ");
    return its !== "" && !known.some((other) => other === its || other.includes(its) || its.includes(other)) && new RegExp(`\\b(?:to|at)\\s+(?:the\\s+)?${literally(name.replace(/^the\s+/i, ""))}(?![\\p{L}\\p{N}])`, "iu").test(told);
  });
  return [...new Set(found)];
}

/** "Pastor Jim read it out": a small model says only Jim. */
export const withTitle = (name: string, told: string) => {
  const its = name.trim();
  const titles = [...told.matchAll(new RegExp(`(?<!\\p{L})(?:(\\p{Lu}\\p{L}+\\.?)\\s+)?${literally(its)}(?!\\p{L})`, "gu"))].map(([, title]) => title ?? "");
  const title = titles[0] ?? "";
  return /^(?:Pastor|Father|Reverend|Rabbi|Imam|Coach|Sister|Brother|Deacon|Professor|Prof\.?|Officer|Captain|Judge|Dr\.?|Doctor|Mrs?\.?|Ms\.?|Miss|Aunt|Auntie|Uncle)$/.test(title) && titles.every((one) => one === title) ? `${title} ${its}` : its;
};

/** Names that end that way by themselves. */
const ENDS_IN_S = new Set("hans lars jens niels nils mats brooks collins adams williams roberts rogers wells".split(" "));
/** What only somebody does, and nothing of theirs: "mags chewed me out" is about Mags. */
const DOES = "\\s+(?:and|n|or|also|just|says?|said|told|came|went|was|is|has|had|made|gave|took|left|sent|ran|ate|drove|won|lost|paid|brought|bought|called|chewed|stuck|yelled|cried|asked|wanted|showed|picked|dropped|cooked|helped|fell|kept|got)(?!\\p{L})";
/** "Callums knee went again", where nobody uses apostrophes, is Callum's. So is "ollies 4th bday" Ollie's, where `titles` say so: what the reading calls it. */
const ownerOf = (name: string, told: string, titles: string) => {
  const its = name.trim();
  if (/^\p{L}{3,}s$/iu.test(its) && new RegExp(`(?<!\\p{L})${its.slice(0, -1)}['’]s(?!\\p{L})`, "iu").test(titles) && !/['’]s\b/.test(told)) return its.slice(0, -1);
  return !isCrowd(its) && !isCrowd(its.slice(0, -1)) && /^\p{L}{2,}[bcdfgklmnprtvw]s$/iu.test(its) && !ENDS_IN_S.has(its.toLowerCase()) && !/['’]s\b/.test(told) && new RegExp(`(?<!\\p{L})${its.toLowerCase()}(?!\\p{L})(?!${DOES})`, "u").test(told) ? its.slice(0, -1) : its;
};

const NOTHING: NamedInNote = { food: [], drinks: [], films: [], books: [], music: [], games: [] };
const BLANK_ENTRY: ExtractedNote["entries"][number] = { title: "", people: [], how: null, place: null, ate: [], drank: [], works: [] };
/** "Got falafel after n talked": a letter for somebody named already, or for "and". */
const IS_A_LETTER = /^\p{Ll}\.?$/u;

/** Which kind of film or music it is, by the words around its name. */
function kindOf(name: string, told: string, among: readonly [RegExp, WorkMedium][], otherwise: WorkMedium): WorkMedium {
  const near = placesOf(told, name).map((at) => told.slice(Math.max(0, at - 60), at + name.length + 60));
  return among.find(([words]) => near.some((one) => words.test(one)))?.[1] ?? otherwise;
}
const FILMS: readonly [RegExp, WorkMedium][] = [[/\b(?:movie|film|cinema|theater)\b/i, "movie"], [/\b(?:episodes?|eps?|seasons?|series|show|finale|binged?|s\d+)\b/i, "tv"]];
const MUSIC: readonly [RegExp, WorkMedium][] = [[/\b(?:podcast|episodes?|audio)\b/i, "podcast"], [/\bsongs?\b/i, "song"]];

/** "Drank it four times", "a cup of": what is on both lists is something to drink then. */
const isDrunk = (name: string, told: string) =>
  placesOf(told, name).some((at) => /\b(?:drank|drink(?:s|ing)?|sipp(?:ed|ing)|(?:cups?|mugs?|glass(?:es)?|pints?|cans?|bottles?|shots?) of)\s+(?:(?!and\b)\p{L}+\s+){0,3}$/iu.test(told.slice(0, at)) || /^[^.;!?]*\b(?:drank|drinking|sipped) (?:it|that|mine|all of it)\b/iu.test(told.slice(at)));

/** A Scotch egg among the drinks, or haldi doodh both eaten and drunk: a list of its own for each knows better, and you had it once. */
export function onOnePlate(links: readonly ExtractedLink[], named: NamedInNote | null, told: string): ExtractedLink[] {
  const isOf = (link: ExtractedLink, names: readonly string[]) => names.some((name) => words(name).length > 0 && (words(name).every((word) => words(link.name).includes(word)) || words(link.name).every((word) => words(name).includes(word))));
  const isServed = ({ role }: ExtractedLink) => role === "ate" || role === "drank";
  for (const link of links.filter(isServed)) {
    const [isFood, isDrink] = [isOf(link, named?.food ?? []), isOf(link, named?.drinks ?? [])];
    const isTwice = links.some((other) => other !== link && isServed(other) && norm(other.name) === norm(link.name));
    if (isFood !== isDrink) link.role = isFood ? "ate" : "drank";
    else if (isTwice) link.role = isDrunk(link.name, told) ? "drank" : "ate";
  }
  return links.filter((link, at) => !isServed(link) || links.findIndex((other) => other.role === link.role && norm(other.name) === norm(link.name)) === at);
}

const SHELVES: readonly [keyof NamedInNote, LinkRole, readonly WorkMedium[], (name: string, told: string) => WorkMedium][] = [
  ["films", "watched", ["movie", "tv"], (name, told) => kindOf(name, told, FILMS, "movie")],
  ["books", "read", ["book"], () => "book"],
  ["music", "listened", ["album", "song", "podcast"], (name, told) => kindOf(name, told, MUSIC, "album")],
  ["games", "played", ["game"], () => "game"],
];
/** "Then he beat me at", "two rounds of". */
const PLAYED_AT = /\b(?:play(?:ed|ing|s)?|(?:beat|beats|beating) (?:me|us|him|her|them|everyone)(?: \p{L}+)? (?:at|in)|(?:won|lost|losing|winning)(?: \p{L}+){0,2} (?:at|in)|(?:rounds?|games?|hands?) of)\s+(?:the |some |a bit of |more )*$/iu;
/** "He beat me at Mario Kart" is no film: which of the lists has a title says what it is, or the words before it when several do. */
export function onItsShelf(links: readonly ExtractedLink[], named: NamedInNote | null, told: string): ExtractedLink[] {
  const put = links.map((link) => {
    const all = link.workMedium === null ? [] : SHELVES.filter(([list]) => (named?.[list] ?? []).some((title) => norm(title) === norm(link.name)));
    const on = all.length > 1 && placesOf(told, link.name).some((at) => PLAYED_AT.test(told.slice(0, at))) ? all.filter(([list]) => list === "games") : all;
    const [shelf] = on;
    // A musical is most often on the list of music, and was watched all the same.
    if (!shelf || on.length > 1 || shelf[2].some((kind) => kind === link.workMedium) || (shelf[0] === "music" && link.role === "watched")) return link;
    return Object.assign(link, { role: shelf[1], workMedium: shelf[3](link.name, told) });
  });
  return put.filter((link, at) => link.workMedium === null || put.findIndex((other) => other.workMedium !== null && other.role === link.role && norm(other.name) === norm(link.name)) === at);
}

/**
 * What the lists have and the reading does not, in the reading's own form, so
 * that the same rules go over it. Whoever only stands in the name of a
 * restaurant or in front of their album is nobody the note tells of. With
 * `withHosts`, "Percy" of "at Percy's" is among them, to be asked about.
 */
export function leftOut({ people: persons, places: spots, named }: Omit<AskedAbout, "things">, { entries }: ExtractedNote, told: string, withHosts = false): ExtractedNote["entries"] {
  const isIn = (name: string, others: readonly string[]) => {
    // "Mias" of "mias bday" is Mia.
    const its = words(name).map((word) => (others.some((other) => words(other).includes(word.replace(/s$/, ""))) ? word.replace(/s$/, "") : word));
    return others.map(words).some((theirs) => its.every((word) => theirs.includes(word)) || (theirs.length > 0 && theirs.every((word) => its.includes(word))));
  };
  const fresh = (names: readonly string[], known: readonly string[]) => [...new Set(names.map((name) => name.trim()))].filter((name) => words(name).length > 0 && !isIn(name, known));
  const { food, drinks, films, books, music, games } = named ?? NOTHING;
  const isAmong = (name: string, others: readonly string[]) => others.some((other) => words(other).join(" ") === words(name).join(" "));
  // "The Goldfinch" is a book also when it is among the people, and Priya no music.
  const isTitle = (name: string) => /^(?:the|an?)\s/i.test(name) || !isAmong(name, persons);
  const titles = [...films, ...books, ...music, ...games].filter(isTitle);
  const works = entries.flatMap((entry) => entry.works.map(({ name }) => name));
  const places = entries.flatMap(({ place }) => (place ? [place.name] : []));
  // "The Goldfinch" is not somebody, "Percy" of "Percy's" was not there, and neither was the singer of an album or whoever's biryani it was ("priyas").
  const owners = persons.filter((name) => words(name).length > 0).map((name) => (/s$/i.test(name.trim()) ? literally(name.trim()) : `${literally(name.trim())}s`));
  const whose = [`(?:\\p{Lu}[\\p{L}'’-]*\\s+){0,2}[\\p{L}-]+['’]s?`, ...owners].join("|");
  const others = [...(withHosts ? [] : [...spots, ...places]), ...titles, ...works, ...food, ...drinks].filter((name) => words(name).length > 0);
  const without = others.sort((a, b) => b.length - a.length).reduce((text, name) => text.replace(new RegExp(`(?<![\\p{L}\\p{N}])(?:${whose})\\s+${literally(name)}(?![\\p{L}\\p{N}])|(?<![\\p{L}\\p{N}])${literally(name)}(?![\\p{L}\\p{N}])`, "giu"), " · "), told);
  const people = fresh(persons.map((name) => ownerOf(name, told, entries.map(({ title }) => title).join("\n"))), entries.flatMap((entry) => entry.people)).filter((name) => !IS_A_LETTER.test(name) && placesOf(without, name.toLowerCase()).length + placesOf(without, `${name}s`).length > 0);
  // A book is one also when it is among the dishes.
  const more = (names: readonly string[], known: readonly string[]) => fresh(names, known).filter((name) => !isAmong(name, [...titles, ...works])).map((name) => ({ name, reaction: null }));
  const had = entries.flatMap(({ ate, drank }) => [...ate, ...drank].map(({ name }) => name));
  const work = (names: readonly string[], what: (name: string) => WorkMedium) => fresh(names, works).filter(isTitle).map((name) => ({ name, what: what(name), progress: null, reaction: null }));
  return [
    { ...BLANK_ENTRY, people },
    {
      ...BLANK_ENTRY,
      // Caldo is on both lists, and you had it once.
      ate: more(food.filter((name) => !isAmong(name, drinks) || !isDrunk(name, told)), had),
      drank: more(drinks.filter((name) => !isAmong(name, food) || isDrunk(name, told)), had),
      works: [
        ...work(films, (name) => kindOf(name, told, FILMS, "movie")),
        ...work(books, () => "book"),
        ...work(music, (name) => kindOf(name, told, MUSIC, "album")),
        ...work(games, () => "game"),
      ],
    },
    // "Kevin is the mayor in The Music Man": what was on, and not where.
    ...fresh(spots, [...places, ...titles, ...works]).map((name) => ({ ...BLANK_ENTRY, place: { name, reaction: null } })),
  ];
}
