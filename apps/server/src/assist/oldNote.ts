import { asWritten, type Company, extractedNote, type ExtractedEntry, type ExtractedLink, type ExtractedNote, type LinkRole, type OldNote, type ReadDetail, type ReadLink, type ReadNote, type ThingKind } from "@clio/schema";
import { plainTown } from "../connect/towns.ts";
import type { StoredExchange } from "../db/schema.ts";
import { besidesBirthdays } from "./birthdaysSaid.ts";
import { BLANK, meant, type Named, namesOf } from "./fromPhotos.ts";
import { askAbout, howFound, howTogether, isLong, leftOut, onItsShelf, onOnePlate, peopleIn, placesIn, withTitle } from "./longNote.ts";
import { literally, norm, SMALL, words } from "./match.ts";
import { isSameName, mentionParts } from "./mentioned.ts";
import { didWithMe, entriesOf, homeOf, howWith, isCrowd, isInIt, isOnShow, isSomewhere, isWhatSortOfPlace, mayBeOnScreen, type Medium, onlyPassed, overlookedIn, ratedIn, sentencesOf, wideAwake } from "./oldNoteRules.ts";
import { arrange, headingOf, isSameHeading, joinPieces, type Piece, placesOf, whereSaid } from "./pieces.ts";
import type { DayMaterial } from "./prompt.ts";
import type { Assistant, AssistantRequest } from "./provider.ts";
import { asker } from "./read.ts";
import { isOfTheFood } from "./reaction.ts";
import { addsTo, alike, tidyReply } from "./reply.ts";
import type { OwnTag } from "./tagging.ts";
import { detailParts, tagParts, tagsIn } from "./tagParts.ts";
import { notThatDay } from "./thatDay.ts";
import { partsTogether } from "./together.ts";
import { isTheirStory, isWhereTheyAre, townsOfOthers, townsSaid } from "./townsSaid.ts";

/**
 * Has a model read one part of an old note: a few words about a day, often in
 * shorthand. There are many of them and nobody answers questions about each, so
 * the model fills in a small form, and the rest is up to rules: what was still
 * to come is kept from it, a name nobody would look for is left out, and the
 * text of an entry is always the note's own words, all of them.
 */

/** What the log knows already, as far as names go. */
export type LogNames = Pick<DayMaterial, "people" | "places" | "tags">;

const INSTRUCTIONS = `You move one person's old notes into Clio, their private life log. A note is a few words they jotted down about a day, often in shorthand and without whole sentences. You fill in what happened: whom they were with, where it was, what they ate and drank, and what they watched, read, listened to or played.

Write one entry for each thing that happened. An evening out is one entry with the people, the place and the food in it. A call, a film, a book or a concert that has nothing to do with the rest is an entry of its own. Every note has at least one entry.

For each entry:

- title: a few plain words, like "Dinner at Joe's with Ben".
- people: the names of everyone who was there or whom they talked to. Whoever's birthday, party or visit it was counts too. Leave out the writer, people who were only talked about, actors, authors and bands, and groups without a name like "family" or "friends".
- how: in_person, call, video or message. Null when there are no people.
- place: the name of the restaurant, bar, cinema, park, shop or town it was at. Null when the note gives no name, like "a Thai place downtown" or "home".
- ate, drank: each dish and each drink, one by one, the way a menu names them.
- works: each film, show, book, album, song, podcast or game they watched, read, listened to or played. Leave out one that they only talked about, saw a trailer of, or that somebody else read. progress is started, continued, finished or abandoned, when the note says so.
- reaction: loved, liked, fine or disliked, only when the note says how they found that very thing. Otherwise null.

Use the names as the note writes them. Add nothing that is not in the note.

Example: "Lunch with Tessa at Blue Fern, gnocchi (so good) & a lager. Omar was there too, he's reading Ulysses. Phoned Dad on the way home."
{"entries":[{"title":"Lunch at Blue Fern with Tessa and Omar","people":["Tessa","Omar"],"how":"in_person","place":{"name":"Blue Fern","reaction":null},"ate":[{"name":"Gnocchi","reaction":"loved"}],"drank":[{"name":"Lager","reaction":null}],"works":[]},{"title":"Call with Dad","people":["Dad"],"how":"call","place":null,"ate":[],"drank":[],"works":[]}]}

Example: "Nina's bday. Tapas place downtown, too loud."
{"entries":[{"title":"Nina's birthday","people":["Nina"],"how":"in_person","place":null,"ate":[{"name":"Tapas","reaction":null}],"drank":[],"works":[]}]}

Example: "finished Beloved, devastating. Fleabag s1 - meh"
{"entries":[{"title":"Finished Beloved","people":[],"how":null,"place":null,"ate":[],"drank":[],"works":[{"name":"Beloved","what":"book","progress":"finished","reaction":"loved"}]},{"title":"Watched Fleabag","people":[],"how":null,"place":null,"ate":[],"drank":[],"works":[{"name":"Fleabag","what":"tv","progress":null,"reaction":"fine"}]}]}`;

/** Whoever is in an old photo was there, however little the words about it say of them, and all of it is one day. */
const ABOUT_PHOTOS = `You help one person write down what they remember about old photos, for Clio, their private life log. They looked at photos of one day, taken years ago, and wrote a few words about that day. You fill in what happened: whom they were with, where it was, what they ate and drank, and what they watched, read, listened to or played.

It is all one day, so write one entry for it:

- title: a few plain words, like "Dinner at Joe's with Ben".
- people: the name of everyone who was there that day. Go through the words name by name, so that nobody is forgotten: everyone who is in the photos, whoever took them, everyone who did or said something that day, and whoever's birthday, wedding, party or first day it was. Leave out the writer, actors, authors and bands, groups without a name like "family" or "friends", and whoever only comes up in something from another day.
- how: in_person, call, video or message. Null when there are no people.
- place: the name of the restaurant, bar, cinema, park, shop or town it was at. Null when the words give no name, like "that place with the good soup" or "home".
- ate, drank: each dish and each drink, one by one, the way a menu names them.
- works: each film, show, book, album, song, podcast or game they watched, read, listened to or played that day. progress is started, continued, finished or abandoned, when the words say so.
- reaction: loved, liked, fine or disliked, only when the words say how they found that very thing. Otherwise null.

Use the names as the words have them. Add nothing that is not in them.

Example: "That's Omar pretending to hold up the tower. Mom pretends not to know him. We had gelato twice, once for lunch."
{"entries":[{"title":"At the tower with Omar and Mom","people":["Omar","Mom"],"how":"in_person","place":null,"ate":[{"name":"Gelato","reaction":null}],"drank":[],"works":[]}]}

Example: "Liam's housewarming! He had no chairs yet. Warm beer and Catan until two, and I still can't believe that Nina won."
{"entries":[{"title":"Liam's housewarming","people":["Liam","Nina"],"how":"in_person","place":null,"ate":[],"drank":[{"name":"Beer","reaction":null}],"works":[{"name":"Catan","what":"game","progress":null,"reaction":null}]}]}

Example: "Sick on the couch under the quilt that Nina had made me years before. I watched all of Fleabag and it was perfect."
{"entries":[{"title":"Sick on the couch with Fleabag","people":[],"how":null,"place":null,"ate":[],"drank":[],"works":[{"name":"Fleabag","what":"tv","progress":"finished","reaction":"loved"}]}]}`;

const requestFor = (told: string, aboutPhotos: boolean): AssistantRequest => ({ shape: "note", instructions: aboutPhotos ? ABOUT_PHOTOS : INSTRUCTIONS, text: `<note>\n${told}\n</note>` });

// ---------------------------------------------------------------------------
// What the model is given
// ---------------------------------------------------------------------------

const TO_COME =
  /^(?:(?:i|we)\s+)?(?:(?:really |still |def(?:initely)? )?(?:need(?:s)? (?:to|a)\b|want to\b|wanna\b|gotta\b|have to\b|(?:must|should)\b(?!(?: have|['’]ve)\b))|(?:thinking (?:about|of)|planning|plans? to|hop(?:e|ing) to|looking forward|can['’]?t wait|excited (?:for|to)|remember to|don['’]?t forget|to-?do\b|idea\b|maybe\b))/i;
const LATER = /\b(?:tomorrow|next (?:week|weekend|month|year|time|summer|winter|spring|fall)|coming up)\b/i;
const PAST = /\b(?:\p{L}{3,}ed|saw|met|went|had|ate|drank|was|were|did|got|came|made|took|left|spoke|read|flew|drove|ran|told)\b/iu;

/** "Need to try that new sushi spot next week": nothing that happened. */
const isToCome = (sentence: string) => TO_COME.test(sentence) || (LATER.test(sentence) && !PAST.test(sentence));

/** "Dinner w/ Sam @ Joe's", "popcorn w butter" in whole words. */
const writtenOut = (text: string) => text.replace(/(^|\s)w\/\s*/gi, "$1with ").replace(/(?<=\s)w(?=\s+\p{L})/gu, "with").replace(/\s@\s*(?=\S)/g, " at ");

/** The note without what was still to come, and with its shorthand written out. In words about old photos nothing is. */
const toldIn = (text: string, aboutPhotos = false) =>
  writtenOut(
    text
      .split("\n")
      .map((line) => sentencesOf(line).filter((sentence) => aboutPhotos || !isToCome(sentence)).join(" "))
      .filter(Boolean)
      .join("\n"),
  );

/** Some day that fits a date, for "today" and "on Saturday" in a note that has only a year, or no year. */
const someDay = (date: string) => (/^\d{4}/.test(date) ? `${date}-07-01` : `2000-${date}-15`).slice(0, 10);

/**
 * What a model is given of a note: `told` is what happened, `about` is what the
 * tags go by, which can be of something still to come. When somebody's birthday
 * is belongs in neither. Nobody was there because of that, and it is no party.
 */
export function givenOf(text: string, date: string, people: readonly Named[], aboutPhotos = false): { told: string; about: string } {
  if (aboutPhotos) return { told: toldIn(text, true), about: text };
  const { rest, besides } = besidesBirthdays(text, someDay(date), people);
  // "It's Dana's birthday today, I should call her": nothing that happened, but for the birthday.
  return toldIn(besides) === "" ? { told: "", about: besides } : { told: toldIn(rest), about: rest };
}

// ---------------------------------------------------------------------------
// Links
// ---------------------------------------------------------------------------

const KIND_OF: Partial<Record<LinkRole, ThingKind>> = { with: "person", at: "place", ate: "dish", drank: "dish", watched: "work", read: "work", listened: "work", played: "work" };
const knownAs = (kind: ReadDetail["kind"], log: LogNames): Named[] => (kind === "person" ? log.people : kind === "place" ? log.places : []);

function linkOf(link: ExtractedLink, told: string, log: LogNames, isTown: boolean): ReadLink | null {
  const kind = KIND_OF[link.role];
  if (!kind) return null;
  // Denver is not the Denver Biscuit Company, however near the names are.
  const known = knownAs(kind, log).filter((thing) => !isTown || namesOf(thing).some((name) => norm(name) === norm(link.name)));
  // "The diner" is not Joe's Diner, and "Mom's" is where Mom is.
  const isNoName = kind === "person" ? isCrowd(link.name) : kind === "place" && (isSomewhere(link.name, told) || homeOf(link.name, log).length > 0);
  if (isNoName && !known.some((thing) => namesOf(thing).some((name) => norm(name) === norm(link.name)))) return null;
  const mine = meant(link.name, known);
  const detail: ReadLink["detail"] = {};
  if (link.role === "with" && link.medium) detail.medium = link.medium;
  if (link.role !== "with" && link.reaction) detail.reaction = link.reaction;
  if (kind === "work" && link.progress) detail.progress = link.progress;
  if (kind === "work" && link.season) detail.season = link.season;
  if (kind === "work" && link.episodes) detail.episodes = link.episodes;
  return {
    role: link.role,
    kind,
    name: mine.length === 1 && mine[0] ? mine[0].name : link.name.trim().slice(0, 200),
    medium: kind === "work" ? (link.workMedium ?? "other") : null,
    detail,
    ...(isTown ? { isTown: true as const } : {}),
  };
}

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

/** Shares the note's own words out among its entries: each sentence goes to the one it says most about, or stays with the one before it. */
function shareOut(text: string, entries: readonly Pick<ExtractedEntry, "title" | "links">[]): string[] {
  if (entries.length <= 1) return [text];
  const about = entries.map((entry) => words([entry.title, ...entry.links.map((link) => link.name)].join("\n")));
  const fits = (sentence: string, its: readonly string[]) =>
    [...new Set(words(sentence))].filter((word) => !SMALL.has(word) && its.some((other) => other === word || alike(word, other))).length;
  const bodies = entries.map(() => "");
  let now = 0;
  for (const line of text.split(/\n+/)) {
    let isNew = true;
    for (const sentence of sentencesOf(line)) {
      const scores = about.map((its) => fits(sentence, its));
      const best = Math.max(...scores);
      if (best > (scores[now] ?? 0)) now = scores.indexOf(best);
      const before = bodies[now];
      bodies[now] = `${before}${before === "" ? "" : isNew ? "\n" : " "}${sentence}`;
      isNew = false;
    }
  }
  return bodies;
}

/** One thing a note tells of, with its share of the note's own words. */
export interface ReadPart {
  title: string;
  words: string;
  /** The words say more than the title and the names do. */
  adds: boolean;
  links: ReadLink[];
  /** What a meal out left open: "Where was the dinner?" */
  where: string | null;
  /** Who comes up in it, but from another day as it seems: "Dana had booked it back in October". */
  setAside: string[];
}

/** The towns a note speaks of that are not among what was found in it, and which of its places are one. */
async function townsOf(told: string, log: LogNames, links: readonly ExtractedLink[], named: readonly string[] = []) {
  const people = [...log.people.flatMap(namesOf), ...named, ...links.filter(({ role }) => role === "with").map(({ name }) => name)];
  const said = (await townsSaid(told, people)).filter(({ name }) => !isWhereTheyAre(name, told, people));
  const isTown = ({ role, name }: ExtractedLink) => role === "at" && said.some((town) => plainTown(town.name) === plainTown(name));
  // "Went to Lakes 10" has the cinema already, "st andrews" is Saint Andrews, and nobody was in Moscow because of "A Gentleman in Moscow".
  const others = links.filter(({ role }) => role !== "with");
  const without = others.reduce((left, { name }) => left.replace(new RegExp(literally(name), "giu"), " "), told);
  const towns = said
    .filter(({ name }) => !others.some((other) => (other.role === "at" && plainTown(other.name) === plainTown(name)) || (words(name).every((word) => words(other.name).includes(word)) && placesOf(without, name).length === 0)))
    .map(({ name, ...its }) => ({ ...its, link: { ...BLANK, role: "at" as const, name } }));
  return { towns, isTown };
}

/** What a reading has, without the towns that only somebody else is in: "Mom is still in Tucson". */
async function withoutTheirs(links: readonly ExtractedLink[], told: string, log: LogNames, named: readonly string[] = []): Promise<ExtractedLink[]> {
  const people = [...log.people.flatMap(namesOf), ...named, ...links.filter(({ role }) => role === "with").map(({ name }) => name)];
  const theirs = await townsOfOthers(links.filter(({ role }) => role === "at").map(({ name }) => name), told, people);
  return links.filter(({ role, name }) => role !== "at" || !theirs.has(name));
}

/** Whoever else a short note names, by a list of everybody in it: "got the bus home w kit", "teo up on the table screaming". */
function inPassing(
  listed: readonly string[],
  { told, log }: { told: string; log: LogNames },
  { reply, links, checked }: { reply: ExtractedNote; links: readonly ExtractedLink[]; checked: (entries: ExtractedNote["entries"]) => { entries: ExtractedEntry[] } },
): ExtractedLink[] {
  const isFound = ({ name }: ExtractedLink) => links.some((link) => link.role === "with" && isSameName(link.name, name));
  // An actor is on every list of the people in a note, and now and then the answer has them next to you.
  const isNobodyOfYours = ({ name }: ExtractedLink) => isOnShow(name, told) || (isInIt(name, told) && meant(name, log.people).length === 0);
  return checked(leftOut({ people: [...listed], places: [], named: null }, reply, told, true).slice(0, 1))
    .entries.flatMap((entry) => entry.links)
    .filter((link) => link.role === "with" && !isFound(link) && !isNobodyOfYours(link));
}

/** Which of them you had to do with that day, and how, by what they did then. Fails with an AssistantProblem. */
async function whoWasThere(assistant: Assistant, told: string, passing: readonly ExtractedLink[], listed: readonly string[], transcript: StoredExchange[]): Promise<ExtractedLink[]> {
  const saidOf = await howTogether(assistant, told, passing.map(({ name }) => name), transcript, true);
  return passing.flatMap((link) => {
    const [how, inWords] = [saidOf.get(link.name) ?? null, howWith(link.name, told, false)];
    if (how === "together" || ((how === "apart" || how === "only named") && didWithMe(link.name, told, listed))) return [{ ...link, medium: mediumFor("together", inWords) }];
    // "Us → Noa: paint set" is no message to her. Only the note can say that there was one.
    return (how === "call" || how === "video" || how === "message") && inWords !== null && inWords !== "in_person" ? [{ ...link, medium: inWords }] : [];
  });
}

/**
 * Reads a note into the things it tells of. None, when there is nothing in it
 * to link; its title still says what the words are about. `told` is what a
 * model is given of it, when that is not all. Fails with an AssistantProblem.
 */
export async function readParts(
  assistant: Assistant,
  { date, text }: OldNote,
  log: LogNames,
  { told: given = toldIn(text), transcript = [], aboutPhotos = false }: { told?: string; transcript?: StoredExchange[]; aboutPhotos?: boolean } = {},
): Promise<{ title: string | null; parts: ReadPart[] }> {
  const isWhole = aboutPhotos || !isLong(given);
  const told = isWhole ? given : wideAwake(given);
  const { reply } = await asker(assistant, transcript).ask(requestFor(told, aboutPhotos), extractedNote);
  const { people, places, tags } = log;
  const material: DayMaterial = { date, journal: told, notes: [], photos: [], events: [], saved: [], turnedDown: [], asked: [], people, places, tags, lists: [] };
  const checked = (entries: ExtractedNote["entries"]) => tidyReply({ outline: [], entries: entriesOf({ entries }, told, log, isWhole), questions: [] }, material);
  const { entries: found, questions } = checked(reply.entries);
  if (!isWhole) return readLong(assistant, { told, text, log, transcript }, { reply, found, questions, checked });
  if (!aboutPhotos) {
    const mine = await withoutTheirs(found.flatMap((entry) => entry.links), told, log);
    for (const entry of found) entry.links = entry.links.filter((link) => mine.includes(link));
  }
  const links = found.flatMap((entry) => entry.links);
  const unsure = aboutPhotos ? overlookedIn(told, log, links).map((name): ExtractedLink => ({ ...BLANK, role: "with", name, medium: "in_person" })) : [];
  found[0]?.links.push(...unsure);
  // Read in one go, a small model keeps to who stands beside a "with". Asked for nothing but the people, it names them all.
  const listed = aboutPhotos ? [] : await peopleIn(assistant, told, transcript);
  const passing = await whoWasThere(assistant, told, inPassing(listed, { told, log }, { reply, links, checked }), listed, transcript);
  // Where old photos were taken is known from them.
  const { towns, isTown } = aboutPhotos ? { towns: [], isTown: () => false } : await townsOf(told, log, links);
  const { links: other, entries: elsewhen } = await notThatDay(assistant, text, [...links, ...unsure], transcript, {
    aboutPhotos,
    unsure,
    towns: towns.map(({ link }) => link),
    onTheWay: towns.filter(({ isOnTheWay }) => isOnTheWay).map(({ link }) => link),
    // All there is about old photos is one entry anyway.
    titles: aboutPhotos ? [] : found.map(({ title }) => title),
  });
  const left = found.map((entry, at) => {
    const [links, setAside] = [entry.links.filter((link) => !other.has(link)), entry.links.filter((link) => other.has(link))];
    // "Omar wants to see Dune this weekend", next to an entry of what you did with Omar today.
    const isNew = links.some((link) => !found.some((one, index) => index !== at && !elsewhen.get(index) && one.links.some((its) => !other.has(its) && its.role === link.role && norm(its.name) === norm(link.name))));
    // Nora only comes up in "Got the tickets, because Nora keeps asking", but getting them was that day.
    const wasElsewhen = links.length === 0 ? (elsewhen.get(at) ?? setAside.length > 0) : elsewhen.get(at) === true && !isNew;
    return { ...entry, links, setAside: setAside.filter(({ role }) => role === "with").map(({ name }) => name), at, wasElsewhen };
  });
  // A memory or a plan is no entry of its own, as long as there is another to hold its words.
  const thatDay = left.filter(({ wasElsewhen }) => !wasElsewhen);
  // When there is none, the note is not called after it either.
  const entries = thatDay.length > 0 ? thatDay : left.slice(0, 1).map((entry) => (elsewhen.get(entry.at) ? { ...entry, title: "" } : entry));
  const wereIn = towns.filter(({ link }) => !other.has(link));
  // "It rained in Lisbon": nothing but where that was.
  if (entries.length === 0 && wereIn.length + passing.length > 0) entries.push({ title: reply.entries[0]?.title ?? "", body: null, tags: [], notes: [], photos: [], links: [], setAside: [], at: 0, wasElsewhen: false });
  const shares = shareOut(text, entries);
  // After the restaurant that is in it, so that one stays where it was.
  for (const { link, sentence } of wereIn) entries[Math.max(0, shares.findIndex((words) => writtenOut(words).includes(sentence)))]?.links.push(link);
  for (const link of passing) entries[Math.max(0, shares.findIndex((words) => placesOf(words, link.name).length > 0))]?.links.push(link);
  return {
    title: reply.entries[0]?.title.trim().slice(0, 300) || null,
    parts: entries.map((entry, at) => ({
      title: entry.title,
      words: shares[at] ?? "",
      adds: addsTo(shares[at] ?? "", entry.title, entry.links),
      links: entry.links.flatMap((link) => linkOf(link, told, log, isTown(link)) ?? []),
      where: questions.find((question) => question.entry === entry.at + 1)?.text ?? null,
      setAside: entry.setAside,
    })),
  };
}

/** "Dinner with Dana and Theo", when Theo only came up, is dinner with Dana. "Milo's tooth" stays what it was about. */
const withoutCompany = (title: string, name: string) => title.replace(new RegExp(`(?:\\s*(?:,|&|\\band\\b|\\bwith\\b))+\\s*${literally(name)}(?![\\p{L}'’])`, "giu"), "").trim();

/**
 * How somebody was with you, going by what the model says and what stands in
 * their sentence. "She has a cat called Kevin" is no call and "I hold my phone
 * the wrong way" neither, so words like that do not undo that you were together.
 * What tells of a video call does: whoever is on a screen looks as if they were
 * there. Where you were not, the words know better which of the three it was.
 */
function mediumFor(how: Company | null, said: Medium | null): Medium | null {
  if (how === "together") return said === "video" ? said : "in_person";
  const afar = said === "in_person" ? null : said;
  return how === "call" || how === "video" || how === "message" ? (afar ?? how) : afar;
}

/** Reads a long note, which has a whole day in it, further: what the first reading overlooked, and what the day was about. */
async function readLong(
  assistant: Assistant,
  { told, text, log, transcript }: { told: string; text: string; log: LogNames; transcript: StoredExchange[] },
  { reply, found, questions, checked }: { reply: ExtractedNote; found: ExtractedEntry[]; questions: readonly { entry: number | null; text: string }[]; checked: (entries: ExtractedNote["entries"]) => { entries: ExtractedEntry[] } },
): Promise<{ title: string | null; parts: ReadPart[] }> {
  const said = await askAbout(assistant, told, transcript);
  const { named, things } = said;
  // Where nobody uses capitals, the lists overlook "king soopers" and the headings do not.
  const asked = { ...said, places: [...said.places, ...placesIn([...things, ...reply.entries].map(({ title }) => title), said, told)] };
  const titles = named ? [...named.films, ...named.books, ...named.music, ...named.games] : [];
  // "Milo has lost a tooth" is about somebody and "week 3 of pottery" about a class, and neither is anything to watch, whatever the reading made of it.
  const isNoWork = ({ name, workMedium }: Pick<ExtractedLink, "name" | "workMedium">) =>
    named !== null && workMedium !== null && !titles.some((title) => norm(title) === norm(name) || words(title).every((word) => words(name).includes(word))) && (workMedium === "other" || asked.people.some((one) => norm(one) === norm(name)));
  // "Pastor Jim" is what he is called, unless you have a Jim in your log.
  const asCalled = (link: ExtractedLink) => {
    if (link.role === "with" && meant(link.name, log.people).length === 0) link.name = withTitle(link.name, told);
    return link;
  };
  const mineOnly = await withoutTheirs(found.flatMap((entry) => entry.links), told, log, asked.people);
  const noteWords = new Set(words(told).flatMap((word) => [word, word.replace(/s$/, "")]));
  /** "Chapol Madondo", where the note has chapo madondo: a slip of the model's. */
  const isMisread = (name: string) => meant(name, log.places).length === 0 && words(name).some((word) => word.length > 3 && !noteWords.has(word) && !noteWords.has(word.replace(/s$/, "")));
  // "Lost at Wingspan" says no place, and Caesars Palace is where somebody else left his wallet.
  const isElsewhere = ({ role, name }: ExtractedLink) => role === "at" && (isTheirStory(name, told) || isMisread(name) || (titles.some((title) => norm(title) === norm(name)) && !said.places.some((place) => norm(place) === norm(name))));
  const links = onItsShelf(onOnePlate(mineOnly.filter((link) => !isNoWork(link) && !isElsewhere(link)).map(asCalled), named, told), named, told);
  const isSame = (one: ExtractedLink, other: ExtractedLink) => one.role === other.role && norm(one.name) === norm(other.name);
  const isIn = (one: ExtractedLink, other: ExtractedLink) => one.role === "with" && other.role === "with" && words(one.name).every((word) => words(other.name).includes(word));
  const read = { entries: reply.entries.map((entry) => ({ ...entry, works: entry.works.filter(({ name, what }) => !isNoWork({ name, workMedium: what })) })) };
  const more = leftOut(asked, read, told)
    .flatMap((entry) => checked([entry]).entries)
    .flatMap((entry) => entry.links)
    .map(asCalled)
    .filter((link) => link.role !== "at" || !(isTheirStory(link.name, told) || isWhereTheyAre(link.name, told, asked.people) || isWhatSortOfPlace(link.name, told) || onlyPassed(link.name, told)))
    .filter((link, at, all) => !links.some((other) => isSame(link, other) || isIn(link, other)) && all.findIndex((other) => isSame(link, other)) === at && !all.some((other) => other !== link && !isSame(link, other) && isIn(link, other)));
  const people = [...links, ...more].filter(({ role }) => role === "with");
  const saidOf = await howTogether(assistant, told, [...new Set(people.map(({ name }) => name))], transcript);
  // "I don't think Neil or I took a breath" is of both of you, whatever Neil said before.
  const company = new Map([...saidOf].map(([name, how]): [string, Company] => [name, (how === "apart" || how === "only named") && didWithMe(name, told, asked.people) ? "together" : how]));
  // Who was somewhere else, or only comes up, was not there, whenever that was. Unless the reading has them there: "Duane was being Duane", at the bowling.
  const isDoubtful = (link: ExtractedLink) => ["apart", "only named", "a business"].includes(company.get(link.name) ?? "") && links.includes(link);
  // An actor is on every list of the people in a note, and now and then the answer has them next to you. Whoever is in your log may well have been in a play.
  const isStranger = (link: ExtractedLink) => more.includes(link) && meant(link.name, log.people).length === 0;
  const absent = new Set(people.filter((link) => (["apart", "another day", "only named", "a pet", "a business"].includes(company.get(link.name) ?? "") && !isDoubtful(link)) || (isStranger(link) && isInIt(link.name, told))));
  const saidHow = new Map(people.map((link) => [link, howWith(link.name, told, false)]));
  // "Picked up a card for Hazel" is no message to her, and nothing in the note says that there was one.
  const isGuess = (link: ExtractedLink) => ["call", "video", "message"].includes(company.get(link.name) ?? "") && [null, "in_person"].includes(saidHow.get(link) ?? null);
  for (const link of people) link.medium = company.get(link.name) === "together" && mayBeOnScreen(link.name, told) ? (saidHow.get(link) ?? null) : mediumFor(company.get(link.name) ?? null, saidHow.get(link) ?? null);
  const rated = ratedIn(told, [...links, ...more]);
  const { towns, isTown } = await townsOf(told, log, [...links, ...more], asked.people);
  const begun = things.flatMap(({ title, words: copied }) => {
    const start = whereSaid(text, copied);
    return start === null ? [] : [{ title, start }];
  });
  // "Arne's trip to Arizona" is an entry of the reading, and nothing the writer did.
  const others = found.filter((entry) => entry.links.some((link) => links.includes(link)) && !begun.some(({ title }) => isSameHeading(title, entry.title)));
  const { links: notThen, sure, entries: elsewhen } = await notThatDay(assistant, text, [...links, ...more].filter((link) => !absent.has(link)), transcript, {
    // Of a long note's many names some only come up, and the reading does not tell them apart any better than the lists. What there was to eat it knows.
    unsure: [...links.filter(({ role }) => role !== "with" && role !== "ate" && role !== "drank"), ...more.filter(({ role }) => role !== "with"), ...people.filter((link) => isDoubtful(link) || isGuess(link))],
    listed: more,
    towns: towns.map(({ link }) => link),
    onTheWay: towns.filter(({ isOnTheWay }) => isOnTheWay).map(({ link }) => link),
    titles: [...begun, ...others].map(({ title }) => title),
    company: people.filter((link) => link.medium === "in_person"),
  });
  const other = new Set([...notThen, ...absent]);
  const had = [...links, ...more].filter(({ role }) => role !== "with" && role !== "at");
  const verdicts = await howFound(assistant, told, [...new Set(had.filter((link) => !other.has(link)).map(({ name }) => name))], transcript);
  for (const link of [...links, ...more]) {
    if (rated && link.role !== "with" && link.name === rated.name) link.reaction = rated.reaction;
    else if (link.role === "at" && isOfTheFood(link.name, told, had.map(({ name }) => name))) link.reaction = null;
    else if (had.includes(link)) link.reaction = verdicts.get(link.name) ?? link.reaction;
  }
  /** Whether an entry of the reading is no part of the day: asked about by itself, or by the main thing it speaks of too. */
  const isNoneOfMine = (entry: ExtractedEntry) => {
    if (others.includes(entry)) return elsewhen.get(begun.length + others.indexOf(entry)) === true;
    const its = begun.flatMap(({ title }, at) => (isSameHeading(title, entry.title) ? [at] : []));
    // "High school play memory", with everybody who was in it gone.
    return its.length > 0 && its.every((at) => elsewhen.get(at) === true) && !entry.links.some((link) => link.role === "with" && !other.has(link));
  };
  const kept = found.map((entry, at) => ({ entry, title: entry.title, at, links: entry.links.filter((link) => links.includes(link) && !other.has(link)) })).filter((one) => one.links.length > 0);
  const mine = kept.filter(({ entry }) => !isNoneOfMine(entry));
  // "Lunch at Betty's Pies" was no lunch, and still you had the pie that day.
  const astray = kept.filter((one) => !mine.includes(one)).flatMap((one) => one.links.filter((link) => (link.role === "ate" || link.role === "drank") && sure.has(link)));
  const wereIn = towns.filter(({ link }) => !other.has(link)).map(({ link }) => link);
  const apart = arrange(text, begun.filter((_, at) => !elsewhen.get(at)), mine, [...astray, ...more.filter((link) => !other.has(link)), ...wereIn]);
  // One dinner is one entry, however much there is to tell about it.
  // The reading begins with what matters most, and knows the whole note: two parts of what it took for one thing are one.
  const readAs = (title: string) => headingOf(title, reply.entries.map((entry) => entry.title));
  // "Lunch by the waterfall" is no entry of the reading, which has the sandwiches with the hike.
  const entryOf = ({ title, links: its, of }: Piece) => {
    if (readAs(title) >= 0 || of.length > 0) return readAs(title);
    const from = new Set(its.flatMap((link) => mine.filter((one) => one.links.includes(link)).map(({ at }) => at)));
    return from.size === 1 ? ([...from][0] ?? -1) : -1;
  };
  const together = await partsTogether(assistant, apart.map((piece) => ({ words: `${piece.title}. ${piece.words}`, links: piece.links, ...(entryOf(piece) < 0 ? {} : { of: entryOf(piece) }) })), transcript);
  const rank = ({ title, same }: Piece) => {
    const its = [title, ...same.map((one) => mine[one]?.title ?? "")].map(readAs).filter((at) => at >= 0);
    return Math.min(Infinity, ...its);
  };
  const pieces = joinPieces(apart, together, rank).map((piece) => {
    const isOut = piece.links.some((link) => (link.role === "at" && !isTown(link)) || link.role === "ate" || link.role === "drank");
    return { ...piece, links: piece.links.map((link) => (link.role === "with" && link.medium === null ? { ...link, medium: howWith(link.name, told, isOut) } : link)) };
  });
  // "Tried to start the car" is where it began, and "Dead battery" what it was.
  const isOne = pieces.length === 1 && reply.entries.length === 1;
  const asRead = (title: string) => reply.entries[isOne ? 0 : readAs(title)]?.title ?? title;
  const setAside = [...new Set(links.filter((link) => link.role === "with" && other.has(link)).map(({ name }) => name))];
  return {
    title: null,
    parts: pieces.map((piece, at) => {
      const its = piece.of.map((one) => mine[one]?.at);
      return {
        title: [...setAside, ...asked.people].filter((name) => !piece.links.some((link) => link.role === "with" && words(link.name).some((word) => words(name).includes(word)))).reduce(withoutCompany, asRead(piece.title)),
        words: piece.words,
        adds: addsTo(piece.words, piece.title, piece.links),
        links: piece.links.flatMap((link) => linkOf(link, told, log, isTown(link)) ?? []),
        where: questions.find((question) => question.entry !== null && its.includes(question.entry - 1))?.text ?? null,
        setAside: setAside.filter((name) => placesOf(piece.words, name).length > 0 || at === 0 && placesOf(text, name).length === 0),
      };
    }),
  };
}

/** Whoever a detail names goes by the name they have in the log, the way they do when they were there. */
function detailOf(said: ReadDetail, log: LogNames): ReadDetail {
  const mine = meant(said.words, knownAs(said.kind, log));
  return mine.length === 1 && mine[0] ? { ...said, words: mine[0].name } : said;
}

/** So does whoever only comes up, and somebody who was there does not come up as well. An author goes by nobody's name in the log. */
function mentionedAs(links: readonly ReadLink[], log: LogNames): ReadLink[] {
  const named = links.map((link) => {
    const mine = link.role === "mentioned" && link.kind === "person" && !link.isPublic ? meant(link.name, log.people) : [];
    return mine.length === 1 && mine[0] ? { ...link, name: mine[0].name } : link;
  });
  return named.filter((link, at) => link.role !== "mentioned" || named.findIndex((other) => other.kind === link.kind && norm(other.name) === norm(link.name)) === at);
}

/** Reads one part of an old note, and finds everybody else it names. Once it is given the tags there are, it gets its own, with what it says for their details. Fails with an AssistantProblem. */
export async function readOldNote(assistant: Assistant, note: OldNote, { inUse, ...log }: LogNames & { inUse?: readonly OwnTag[] }, transcript: StoredExchange[] = []): Promise<ReadNote> {
  const { told } = givenOf(note.text, note.date, log.people);
  if (told === "") {
    const only = { ...asWritten(note.text), tags: tagsIn(note.text, log.tags) };
    await mentionParts(assistant, note.text, [{ words: note.text, links: only.links }], log.people, transcript);
    return { entries: [{ ...only, links: mentionedAs(only.links, log) }] };
  }
  const { title, parts } = await readParts(assistant, note, log, { told, transcript });
  // "Long day at work": nothing to link, but a title says what the words are about.
  const plain = asWritten(note.text);
  const entries = parts.length === 0 ? [{ ...plain, title: plain.title ?? title, words: told }] : parts.map(({ title: its, words: own, adds, links }) => ({ title: its || null, body: own !== "" && adds ? own : null, links, words: writtenOut(own) }));
  const tagged = entries.map((entry) => ({ ...entry, tags: tagsIn(entry.words, log.tags), details: [] as ReadDetail[] }));
  if (inUse) {
    await tagParts(assistant, told, tagged, inUse, transcript);
    await detailParts(assistant, told, tagged, inUse, transcript, log.people);
  }
  await mentionParts(assistant, note.text, tagged, log.people, transcript);
  return { entries: tagged.map(({ words: _, details, links, ...entry }) => ({ ...entry, links: mentionedAs(links, log), details: details.map((said) => detailOf(said, log)) })) };
}
