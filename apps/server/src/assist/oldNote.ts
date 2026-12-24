import { asWritten, extractedNote, type ExtractedEntry, type ExtractedLink, type LinkRole, type OldNote, type ReadDetail, type ReadLink, type ReadNote, type ThingKind } from "@clio/schema";
import type { StoredExchange } from "../db/schema.ts";
import { besidesBirthdays } from "./birthdaysSaid.ts";
import { BLANK, meant, type Named, namesOf } from "./fromPhotos.ts";
import { norm, SMALL, words } from "./match.ts";
import { entriesOf, homeOf, isCrowd, isSomewhere, overlookedIn, sentencesOf } from "./oldNoteRules.ts";
import type { DayMaterial } from "./prompt.ts";
import type { Assistant, AssistantRequest } from "./provider.ts";
import { asker } from "./read.ts";
import { addsTo, alike, tidyReply } from "./reply.ts";
import type { OwnTag } from "./tagging.ts";
import { detailParts, tagParts, tagsIn } from "./tagParts.ts";
import { notThatDay } from "./thatDay.ts";
import { townsSaid } from "./townsSaid.ts";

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

/** "Dinner w/ Sam @ Joe's" in whole words. */
const writtenOut = (text: string) => text.replace(/(^|\s)w\/\s*/gi, "$1with ").replace(/\s@\s*(?=\S)/g, " at ");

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

/**
 * Reads a note into the things it tells of. None, when there is nothing in it
 * to link; its title still says what the words are about. `told` is what a
 * model is given of it, when that is not all. Fails with an AssistantProblem.
 */
export async function readParts(
  assistant: Assistant,
  { date, text }: OldNote,
  log: LogNames,
  { told = toldIn(text), transcript = [], aboutPhotos = false }: { told?: string; transcript?: StoredExchange[]; aboutPhotos?: boolean } = {},
): Promise<{ title: string | null; parts: ReadPart[] }> {
  const { reply } = await asker(assistant, transcript).ask(requestFor(told, aboutPhotos), extractedNote);
  const { people, places, tags } = log;
  const material: DayMaterial = { date, journal: told, notes: [], photos: [], events: [], saved: [], turnedDown: [], asked: [], people, places, tags, lists: [] };
  const { entries: found, questions } = tidyReply({ outline: [], entries: entriesOf(reply, told, log), questions: [] }, material);
  const links = found.flatMap((entry) => entry.links);
  const unsure = aboutPhotos ? overlookedIn(told, log, links).map((name): ExtractedLink => ({ ...BLANK, role: "with", name, medium: "in_person" })) : [];
  found[0]?.links.push(...unsure);
  // Where old photos were taken is known from them.
  const said = aboutPhotos ? [] : await townsSaid(told, [...people.flatMap(namesOf), ...links.filter(({ role }) => role === "with").map(({ name }) => name)]);
  const isTown = ({ role, name }: ExtractedLink) => role === "at" && said.some((town) => norm(town.name) === norm(name));
  const towns = said
    .filter(({ name }) => !links.some((link) => isTown(link) && norm(link.name) === norm(name)))
    .map(({ name, ...its }) => ({ ...its, link: { ...BLANK, role: "at" as const, name } }));
  const other = await notThatDay(assistant, text, [...links, ...unsure], transcript, {
    aboutPhotos,
    unsure,
    towns: towns.map(({ link }) => link),
    onTheWay: towns.filter(({ isOnTheWay }) => isOnTheWay).map(({ link }) => link),
  });
  const left = found.map((entry, at) => {
    const [links, setAside] = [entry.links.filter((link) => !other.has(link)), entry.links.filter((link) => other.has(link))];
    return { ...entry, links, setAside: setAside.filter(({ role }) => role === "with").map(({ name }) => name), at, wasElsewhen: links.length === 0 && setAside.length > 0 };
  });
  // A memory or a plan is no entry of its own, as long as there is another to hold its words.
  const thatDay = left.filter(({ wasElsewhen }) => !wasElsewhen);
  const entries = thatDay.length > 0 ? thatDay : left.slice(0, 1);
  const wereIn = towns.filter(({ link }) => !other.has(link));
  // "It rained in Lisbon": nothing but where that was.
  if (entries.length === 0 && wereIn.length > 0) entries.push({ title: reply.entries[0]?.title ?? "", body: null, tags: [], notes: [], photos: [], links: [], setAside: [], at: 0, wasElsewhen: false });
  const shares = shareOut(text, entries);
  // After the restaurant that is in it, so that one stays where it was.
  for (const { link, sentence } of wereIn) entries[Math.max(0, shares.findIndex((words) => writtenOut(words).includes(sentence)))]?.links.push(link);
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

/** Whoever a detail names goes by the name they have in the log, the way they do when they were there. */
function detailOf(said: ReadDetail, log: LogNames): ReadDetail {
  const mine = meant(said.words, knownAs(said.kind, log));
  return mine.length === 1 && mine[0] ? { ...said, words: mine[0].name } : said;
}

/** Reads one part of an old note. Once it is given the tags there are, it gets its own, with what it says for their details. Fails with an AssistantProblem. */
export async function readOldNote(assistant: Assistant, note: OldNote, { inUse, ...log }: LogNames & { inUse?: readonly OwnTag[] }, transcript: StoredExchange[] = []): Promise<ReadNote> {
  const { told } = givenOf(note.text, note.date, log.people);
  if (told === "") return { entries: [{ ...asWritten(note.text), tags: tagsIn(note.text, log.tags) }] };
  const { title, parts } = await readParts(assistant, note, log, { told, transcript });
  // "Long day at work": nothing to link, but a title says what the words are about.
  const plain = asWritten(note.text);
  const entries = parts.length === 0 ? [{ ...plain, title: plain.title ?? title, words: told }] : parts.map(({ title: its, words: own, adds, links }) => ({ title: its || null, body: own !== "" && adds ? own : null, links, words: writtenOut(own) }));
  const tagged = entries.map((entry) => ({ ...entry, tags: tagsIn(entry.words, log.tags), details: [] as ReadDetail[] }));
  if (inUse) {
    await tagParts(assistant, told, tagged, inUse, transcript);
    await detailParts(assistant, told, tagged, inUse, transcript);
  }
  return { entries: tagged.map(({ words: _, details, ...entry }) => ({ ...entry, details: details.map((said) => detailOf(said, log)) })) };
}
