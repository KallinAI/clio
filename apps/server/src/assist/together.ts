import { type LinkRole, notesTogether } from "@forget-me-not/schema";
import type { StoredExchange } from "../db/schema.ts";
import { SMALL, words } from "./match.ts";
import type { Assistant, AssistantProblem, AssistantRequest } from "./provider.ts";
import { asker } from "./read.ts";

/**
 * Which entries of a day are about one and the same thing: "At Joe's with Dana",
 * "short rib is unreal" and "Dana paid, I owe her one" are one dinner. The model
 * says which go together, and rules have the last word. Two that stay apart only
 * read less well. Two joined wrongly put someone at a dinner they were not at.
 */

/** An entry of a day, with what matters for whether another is about the same thing. */
export interface Told {
  /** When its note was sent, by the clock where you were: "19:05". Null for a note about an earlier day. */
  at: string | null;
  /** Its title and text. Empty for a photo without any. */
  words: string;
  links: readonly { role: LinkRole; name: string; medium?: string | null | undefined; isTown?: boolean }[];
  noteIds: readonly string[];
}

export interface Together {
  /** Entries to make one of, by their place in the list, each group in the order of the day. */
  groups: number[][];
  /** Two that the model puts together and nothing else does. Worth a question. */
  unsure: [earlier: number, later: number][];
}

const INSTRUCTIONS = `Someone jotted down short notes during a day, each with the time it was written. Several notes can be about one and the same thing that happened: a dinner, a film, a visit to the dentist, a book. Find out which ones.

For each note, in order:

- number: the number of the note.
- about: what it is about, in a few words, like "dinner at Joe's with Ben".
- same: the number of an earlier note that is about the very same thing. Null when there is none.

A short note like "so good!" or "my feet hurt" goes on about the note before it, when that fits. Two meals are two things. So are two calls, and seeing the same person at two different times of the day.`;

/** More of a long note than this says nothing more about what it is about. */
const MOST_WORDS = 600;

export const togetherRequest = (told: readonly Told[]): AssistantRequest => ({
  shape: "together",
  instructions: INSTRUCTIONS,
  text: `<notes>\n${told.map(({ at, words: said }, index) => `${index + 1}. ${at ? `${at} ` : ""}${said.replace(/\s*\n\s*/g, " / ").slice(0, MOST_WORDS)}`).join("\n")}\n</notes>`,
});

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------

const MEALS = [/\b(?:breakfast|brunch)\b/i, /\b(?:lunch|brunch)\b/i, /\b(?:dinner|supper)\b/i];
const mealsIn = ({ words: said }: Told) => MEALS.flatMap((meal, at) => (meal.test(said) ? [at] : []));
/** When each of them is eaten, in hours: a note from Joe's at seven may well be about a dinner without saying so. */
const EATEN = [[5, 12], [11, 15.5], [17, 23]] as const;
/** "19:30" as hours of the day. */
function hourOf(at: string | null): number | null {
  const [hour = 0, minute = 0] = (at ?? "").split(":").map(Number);
  return at === null ? null : hour + minute / 60;
}
const PLANNED_AT = /\bat (\d{1,2})(?::(\d\d))?(?! ?(?:%|percent|years|dollars|people|miles|\d))\s*(am|pm)?\b/i;
const isTimeFor = (meal: number, { at }: Told) => {
  const [hour, [from, to]] = [hourOf(at), EATEN[meal] ?? [0, 0]];
  return hour !== null && hour >= from && hour <= to;
};
const AFAR: readonly string[] = ["call", "video", "message"];
const named = (told: Told, ...roles: LinkRole[]) => told.links.filter(({ role }) => roles.includes(role)).map(({ name }) => name);
const placesIn = (told: Told) => told.links.filter(({ role, isTown }) => role === "at" && !isTown).map(({ name }) => name);
const townsIn = (told: Told) => told.links.filter(({ isTown }) => isTown).map(({ name }) => name);
/** Much happens in one town in a day. That it was there makes no two things one. */
const besidesTowns = (a: Told, b: Told) => {
  const towns = [...townsIn(a), ...townsIn(b)].flatMap(words);
  return (word: string) => !towns.includes(word);
};

/** How long after one the other was sent, in hours. Null when that is not known. */
function hoursBetween(a: Told, b: Told): number | null {
  const [first, second] = [hourOf(a.at), hourOf(b.at)];
  if (first === null || second === null) return null;
  // "Dentist at 2", written at ten: what is said of it at three is said an hour after.
  const [, hour = "", minute = "0", half] = PLANNED_AT.exec(a.words) ?? [];
  const said = Number(hour) + Number(minute) / 60;
  const starts = hour === "" ? first : [said, said + 12].find((one) => one >= first && one <= second && (half?.toLowerCase() !== "pm" || one >= 12));
  return second - (starts ?? first);
}

/** Words that stand in half of all notes and say nothing about what one is about. */
const EMPTY = new Set(
  "really very much more most just still even also only back again never always ever over way too got get getting going gone come came good great nice best better bad worst love loved like liked amazing thing things time times first last next one two three all any every home here there what when how not now new old long little big can could would should will been being this these those than year week yesterday tomorrow lol wow".split(" "),
);
const subjects = (said: string) => words(said).filter((word) => word.length >= 3 && !SMALL.has(word) && !EMPTY.has(word) && !/^\d+$/.test(word));
/** "Climbing" and "climb", "lasagna" and "lasagnas", but not "car" and "card". */
const isSameWord = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a) || a.slice(0, Math.max(5, Math.min(a.length, b.length) - 1)) === b.slice(0, Math.max(5, Math.min(a.length, b.length) - 1))));
const shareWord = (a: readonly string[], b: readonly string[]) => a.some((one) => b.some((other) => isSameWord(one, other)));
/** Both name something of a kind, and nothing they name is the same. */
const differ = (a: readonly string[], b: readonly string[]) => a.length > 0 && b.length > 0 && !a.some((one) => b.some((other) => shareWord(words(one), words(other))));

/** "Called mom again", "Back at The Daily Grind": the same once more, and not the same. */
const ONCE_MORE = /\b(?:again|another|second|this time|back (?:at|in|to))\b/i;
function isOnceMore(a: Told, b: Told): boolean {
  const hours = hoursBetween(a, b);
  if (hours !== null && hours < 2) return false;
  const its = [...subjects(a.words), ...a.links.flatMap(({ name }) => words(name))];
  return b.words.split(/(?<=[.!?])\s+|\n+/).some((sentence) => ONCE_MORE.test(sentence) && shareWord(subjects(sentence), its));
}

const isFromAfar = (told: Told) => {
  const company = told.links.filter(({ role }) => role === "with");
  return company.length > 0 && company.every(({ medium }) => AFAR.includes(medium ?? ""));
};

/** "Drinks with Eric" is something new. "Eric's wings were great" is said of someone who is there already. */
const MEETS = /\b(?:with|met|meet(?:ing)?|ran into|bumped into|saw|see(?:ing)?|visit(?:ed|ing)?|date|picked|dropped)\b/i;

/** "It went well", "Still at the airport": said of something there is a note about already. */
const REFERS = /\b(?:it|that|this|all) (?:went|was|is over|worked out)\b|\bstill\b/i;

/** Dana picked you up, and hours later there was dinner with Dana: she is all they have in common. */
function isLaterWithThem(a: Told, b: Told): boolean {
  const [hours, meals] = [hoursBetween(a, b), mealsIn(b)];
  const isAfter = meals.length > 0 ? 1 : MEETS.test(b.words) ? 3 : REFERS.test(b.words) ? 24 : 4;
  if (hours === null || hours < isAfter || meals.some((meal) => mealsIn(a).includes(meal) || isTimeFor(meal, a))) return false;
  const [mine = [], theirs = []] = [a, b].map((told) => named(told, "with", "mentioned").flatMap(words));
  const people = [...mine, ...theirs];
  const others = (told: Told) => [...subjects(told.words), ...told.links.filter(({ role }) => role !== "with").flatMap(({ name }) => words(name))].filter(besidesTowns(a, b)).filter((word) => !people.some((name) => isSameWord(name, word)));
  return shareWord(mine, theirs) && !shareWord(others(a), others(b));
}

/** Two that name different things: another meal, another place, another film, or a call on the one hand. */
function differInWhat(a: Told, b: Told): boolean {
  const [mine, its] = [mealsIn(a), mealsIn(b)];
  if (mine.length > 0 && its.length > 0 && !mine.some((meal) => its.includes(meal))) return true;
  if (differ(placesIn(a), placesIn(b)) || differ(townsIn(a), townsIn(b)) || differ(named(a, "watched", "read", "listened", "played"), named(b, "watched", "read", "listened", "played"))) return true;
  // A call about a dinner is not the dinner.
  return isFromAfar(a) !== isFromAfar(b) && (isFromAfar(a) ? b : a).links.some(({ role }) => role !== "mentioned");
}

/** A call, and something else that has nothing to do with it: "Call from Colleen" and "Cleaned out the hall closet". */
const isBesidesACall = (a: Told, b: Told) => isFromAfar(a) !== isFromAfar(b) && !haveInCommon(a, b);

/** Two that cannot be about the same thing, whatever a model says. `a` was sent first. */
export function areTwoThings(a: Told, b: Told): boolean {
  // One note tells of both, and was taken apart for that.
  if (a.noteIds.some((id) => b.noteIds.includes(id))) return true;
  return differInWhat(a, b) || isOnceMore(a, b) || isLaterWithThem(a, b);
}

/** "200 pages in already", hours after the book was started on the train. */
const OF_A_BOOK = /\b(?:pages?|chapters?|(?:the|this) (?:book|author|ending|plot|twist))\b/i;
const OF_A_SHOW = /\b(?:episodes?|seasons?|(?:the|this|what a) (?:movie|film|show|ending|plot|twist|credits))\b/i;

/** Something both have in common: a name, a meal, or what they are about. */
function haveInCommon(a: Told, b: Told): boolean {
  if (mealsIn(a).some((meal) => mealsIn(b).includes(meal))) return true;
  if ((named(a, "read").length > 0 && OF_A_BOOK.test(b.words)) || (named(a, "watched").length > 0 && OF_A_SHOW.test(b.words))) return true;
  const all = (told: Told) => [...subjects(told.words), ...told.links.flatMap(({ name }) => words(name)).filter((word) => !SMALL.has(word))].filter(besidesTowns(a, b));
  return shareWord(all(a), all(b));
}

/** "So full", "My ears are ringing": a few words right after it that tell of no new place, meal or meeting, and can only go on about it. */
const goesOn = (before: Told, b: Told) => {
  const [hours, refers] = [hoursBetween(before, b), REFERS.test(b.words)];
  // "Denver is freezing", right after "Landed in Denver". Two hours later you were out in it.
  const here = (hours ?? 0) <= 1 ? townsIn(before) : [];
  const isNew = ({ role, name, isTown }: Told["links"][number]) => (role === "at" ? !refers && !(isTown && here.includes(name)) : role === "with" && MEETS.test(b.words));
  return (hours === null || hours <= (refers ? 6 : 3)) && words(b.words).length <= 25 && !b.links.some(isNew) && mealsIn(b).length === 0;
};

/** What the model put together, as far as the rules agree. `same` has the number of an earlier one for each, counted from 1. */
export function sortOut(told: readonly Told[], same: readonly (number | null)[]): Together {
  const groups: number[][] = [];
  const unsure: Together["unsure"] = [];
  for (const [at, one] of told.entries()) {
    const to = (same[at] ?? 0) - 1;
    const group = to >= 0 && to < at ? groups.find((its) => its.includes(to)) : undefined;
    const others = (group ?? []).flatMap((index) => told[index] ?? []);
    if (!group || others.some((other) => areTwoThings(other, one))) {
      groups.push([at]);
      continue;
    }
    const before = told[at - 1];
    const follows = group.includes(at - 1) && before !== undefined && goesOn(before, one);
    if (follows || others.some((other) => haveInCommon(other, one))) {
      group.push(at);
      continue;
    }
    groups.push([at]);
    const hours = others[0] ? hoursBetween(others[0], one) : null;
    if (hours === null || hours <= 4) unsure.push([group[0] ?? to, at]);
  }
  return { groups: groups.filter((group) => group.length > 1), unsure };
}

/** For each, the number of an earlier one that the model says is about the same thing. All null, when nothing can be made of the answer. */
async function sameAs(assistant: Assistant, told: readonly Told[], transcript: StoredExchange[]): Promise<(number | null)[]> {
  const answer = await asker(assistant, transcript)
    .ask(togetherRequest(told), notesTogether)
    .catch((problem: AssistantProblem) => {
      if (!problem.invalid) throw problem;
      return null;
    });
  return told.map((_, index) => answer?.reply.notes.find(({ number }) => number === index + 1)?.same ?? null);
}

/**
 * Asks which parts of one note are about the same thing: "Dinner at Sakura
 * House", and what there was to eat. All of them are of one day and of one
 * telling, so the answer counts unless they name different things.
 */
export async function partsTogether(assistant: Assistant, parts: readonly (Pick<Told, "words" | "links"> & { of?: number })[], transcript: StoredExchange[] = []): Promise<number[][]> {
  const told = parts.map((part): Told => ({ at: null, noteIds: [], ...part }));
  if (told.length < 2) return [];
  const same = await sameAs(assistant, told, transcript);
  const groups: number[][] = [];
  for (const [at, one] of told.entries()) {
    const its = parts[at]?.of;
    const like = its === undefined ? -1 : parts.findIndex(({ of }) => of === its);
    const group = groups.find((some) => [(same[at] ?? 0) - 1, like].some((to) => to < at && some.includes(to)) && !some.some((other) => told[other] && (differInWhat(told[other], one) || isBesidesACall(told[other], one))));
    if (group) group.push(at);
    else groups.push([at]);
  }
  return groups.filter((group) => group.length > 1);
}

/** Asks which entries of a day are about the same thing. They have to be in the order of the day. Nothing, when nothing can be made of the answer. */
export async function whichTogether(assistant: Assistant, told: readonly Told[], transcript: StoredExchange[] = []): Promise<Together> {
  const asked = told.map((one, at) => ({ one, at })).filter(({ one }) => one.words !== "");
  if (asked.length < 2) return { groups: [], unsure: [] };
  const all = asked.map(({ one }) => one);
  const { groups, unsure } = sortOut(all, await sameAs(assistant, all, transcript));
  const back = (index: number) => asked[index]?.at ?? -1;
  return { groups: groups.map((group) => group.map(back)), unsure: unsure.map(([a, b]) => [back(a), back(b)]) };
}
