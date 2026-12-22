import type { PastedSort, PastedUse } from "./pasted.ts";
import type { PlaceCategory, WorkMedium } from "./things.ts";
import { dateIn } from "./writtenDates.ts";

/**
 * What the readers of pasted notes share: the lines of a text without their
 * bullets and boxes, which of them are headings, what a heading says is under
 * it, and whether a line reads like a sentence.
 */

// ---------------------------------------------------------------------------
// Lines
// ---------------------------------------------------------------------------

export interface Row {
  line: number;
  indent: number;
  text: string;
  /** It has a dash, a number or a box in front. */
  bullet: boolean;
  number: boolean;
  box: boolean;
  done: boolean;
  /** Of a heading in markdown, from 1. */
  level: number;
  /** All of it is in bold or italics. */
  strong: boolean;
  /** There is an empty line before it. */
  gap: boolean;
}

const RULER = /^\s*(?:[-*_=~]\s*){3,}$/;
const DECORATION = /^(?:\p{Extended_Pictographic}[\uFE0F\u200D\p{Emoji_Modifier}]*\s*)+/u;
const DECORATION_AFTER = /(?:\s*\p{Extended_Pictographic}[\uFE0F\u200D\p{Emoji_Modifier}♀♂]*)+$/u;
const DONE_MARK = /\s*[✅✔✓☑]\uFE0F?$/u;
const EMPHASIS = /(^|[\s([“"'/—–-])(\*{1,3}|_{1,3}|~~|`)(\S|\S.*?\S)\2(?=$|[\s)\].,;:!?”"'/—–-])/gu;
export const withoutMarks = (text: string) => text.replace(EMPHASIS, "$1$3").replace(EMPHASIS, "$1$3");
export const tidy = (text: string) => text.replace(/\s+/g, " ").trim();

export function rowsOf(text: string): Row[] {
  const rows: Row[] = [];
  let gap = true;
  text.split(/\r?\n/).forEach((raw, index) => {
    if (raw.trim() === "" || RULER.test(raw)) {
      gap = true;
      return;
    }
    let rest = raw.replace(/\u00a0/g, " ").trim();
    const row: Row = { line: index + 1, indent: /^\s*/.exec(raw)?.[0].replace(/\t/g, "    ").length ?? 0, text: "", bullet: false, number: false, box: false, done: false, level: 0, strong: false, gap };
    const take = (pattern: RegExp) => {
      const found = pattern.exec(rest);
      if (found) rest = rest.slice(found[0].length);
      return found;
    };
    row.level = take(/^(#{1,6})\s+/)?.[1]?.length ?? 0;
    if (take(/^[-*+•◦‣▪▫●○·–—→►➤»]\s+/)) row.bullet = true;
    const box = take(/^(?:\[([ xX✓✔]?)\]|([☐☑☒✅✔✓□])\uFE0F?)\s*/u);
    if (box) {
      row.bullet = row.box = true;
      row.done = /[xX✓✔☑☒✅]/.test(box[0]);
    }
    if (take(/^(?:\(?\d{1,3}[.)\]]|#\d{1,3}[:.)]?)\s+/)) row.bullet = row.number = true;
    const struck = /^~~(.+)~~$/.exec(rest);
    if (struck?.[1]) {
      rest = struck[1];
      row.done = true;
    }
    if (!row.level && DONE_MARK.test(rest)) {
      rest = rest.replace(DONE_MARK, "");
      row.done = true;
    }
    const plain = rest.replace(DECORATION, "");
    const whole = /^(\*\*|__|\*|_)(?=\S)((?:(?!\1).)+?)\1(:?)$/.exec(plain);
    row.strong = whole !== null;
    row.text = whole ? `${whole[2]}${whole[3]}` : plain;
    if (/[\p{L}\p{N}]/u.test(row.text)) {
      rows.push(row);
      gap = false;
    }
  });
  return rows;
}

// ---------------------------------------------------------------------------
// Headings
// ---------------------------------------------------------------------------

export const work = (medium: WorkMedium): PastedSort => ({ kind: "work", medium });
export const place = (category?: PlaceCategory): PastedSort => (category ? { kind: "place", category } : { kind: "place" });

/** Food that whole lists are made of. What is on those are mostly the places that have it. */
export const FOOD = /\b(pizzas?|ramen|tacos?|burgers?|sushi|bbq|barbecue|noodles|dumplings|pho|curry|steaks?|sandwich(?:es)?|wings|fries|bagels?|donuts?|doughnuts?|croissants?|pastries|ice cream|gelato|pasta|hot dogs?|cheesesteaks?|burritos?|oysters|fried chicken|deep dish|dim sum|pancakes|cocktails)\b/i;

/** The first that fits counts, so "coffee shops" are not shops and "movie theaters" are no movies. */
const NOUNS: [RegExp, PastedSort][] = [
  [/\bcoffee\b(?! table)|\bcaf[eé]s?\b|\bbaker(?:y|ies)\b|\btea ?(?:houses?|rooms?|shops?)\b/i, place("cafe")],
  [/\b(?:book|record|thrift|vintage)? ?(?:shops|stores|boutiques)\b/i, place("shop")],
  [/\b(?:museums|theaters|theatres|venues|galleries|concert halls)\b/i, place("venue")],
  [/\b(?:dishes|recipes|meals|desserts)\b|\bto (?:cook|bake)\b/i, { kind: "dish" }],
  [/\bbirth ?days?\b|\bb-?days?\b|\b(?:people|friends|family|relatives|cousins|coworkers|neighbors)\b/i, { kind: "person" }],
  [/\brestaurants?\b|\beateries\b|\bplaces to eat\b|\beats\b|\bfoodie\b|\bfood\b|\b(?:brunch|lunch|dinner|breakfast)\b|\bdiners\b|\btakeout\b/i, place("restaurant")],
  [/\bbars\b|\bpubs\b|\bcocktails?\b|\bbreweries\b|\bspeakeas(?:y|ies)\b|\bdrinks\b|\bhappy hours?\b/i, place("bar")],
  [/\bhotels?\b|\bair ?bnbs?\b|\blodging\b|\bhostels\b|\bresorts\b|\bplaces to stay\b/i, place("lodging")],
  [/\bparks\b|\bhikes?\b|\bhiking\b|\btrails\b|\bbeaches\b|\bcamp(?:sites|grounds|ing)\b/i, place("park")],
  [/\b(?:board|video|card)? ?games\b/i, work("game")],
  [/\bpodcasts?\b/i, work("podcast")],
  [/\balbums\b|\bvinyls?\b|\brecords\b|\blps\b|\bmusic\b/i, work("album")],
  [/\bsongs\b|\btracks\b/i, work("song")],
  [/\bmovies\b|\bfilms\b|\bdocumentaries\b|\b(?:movie|film) (?:list|night|club|recs?)\b|\bflicks\b/i, work("movie")],
  [/\bshows\b|\btv\b|\bseries\b|\banime\b|\bsitcoms\b/i, work("tv")],
  [/\b(?:audio|cook)?books\b|\bbook ?(?:list|club|recs?)\b|\bnovels\b|\bcomics\b|\bmanga\b|\bmemoirs\b|\breads\b|\breading list\b|\btbr\b/i, work("book")],
  [/\bcities\b/i, place("city")],
  [/\bplaces\b|\bspots\b|\btravels?\b|\btrips?\b|\bdestinations\b|\bcountries\b|\bvacations?\b|\bislands\b/i, place()],
];
/** What a heading without any of those is about, going by what one does with them. */
const VERBS: [RegExp, PastedSort][] = [
  [/\bread(?:ing)?\b/i, work("book")],
  [/\bwatch(?:ed|ing|list)?\b|\bbinged?\b/i, work("movie")],
  [/\blisten(?:ed|ing)?\b/i, work("album")],
  [/\bplay(?:ed|ing)?\b/i, work("game")],
  [/\beat(?:en)?\b|\bate\b/i, place("restaurant")],
  [/\bvisit(?:ed)?\b|\bbucket ?list\b|\bto go\b|\bbeen to\b/i, place()],
];
export const NOT_FOR_THE_LOG = /\b(?:gifts?|presents?|grocer(?:y|ies)|shopping|chores|tasks|to-?dos?|errands|packing|questions|goals|passwords?|bills)\b/i;

/** "Dinner ideas" is about restaurants or dishes, "Ramen" about places that have it. Null when it does not say. */
export function sortIn(heading: string): PastedSort | null {
  if (NOT_FOR_THE_LOG.test(heading)) return null;
  const found = NOUNS.find(([pattern]) => pattern.test(heading))?.[1];
  const food = FOOD.exec(heading)?.[0].toLowerCase();
  if (food && food !== "cocktails" && (!found || found.kind === "dish" || (found.kind === "place" && (!found.category || found.category === "restaurant")))) {
    return { ...(found?.kind === "dish" ? found : place("restaurant")), tag: food };
  }
  return found ?? VERBS.find(([pattern]) => pattern.test(heading))?.[1] ?? null;
}

const FAVORITE = /\bfav(?:ou?rites?|es?|s)?\b/i;
const TODO =
  /\bto[- ](?:read|watch|try|eat|visit|see|go|do|listen|hear|play|buy|cook|bake|make|drink|check|binge|catch|tackle|explore|hit|stream|finish|get|stay|order|find|rewatch|reread)\b|\bwant(?: to)?\b|\bwanna\b|\b(?:wish|bucket|watch|play|reading|to-?do) ?lists?\b|\btbr\b|\bbacklog\b|\bqueue\b|\b(?:up )?next(?: up)?\b|\bsome ?day\b|\bmust[- ](?:see|read|watch|try|visit|eat|play|do|go)s?\b|\bneed to\b|\bideas?\b|\brecs?\b|\brecommendations?\b|\brecommended\b/i;
const BEST = /\bbest\b|\btop\b|\bgreatest\b|\ball[- ]time\b|\brank(?:ed|ings?)?\b|\bgoats?\b|\bhall of fame\b/i;
const DID = /\b(?:read|watched|seen|finished|visited|been(?: to)?|played|listened|heard|tried|eaten|completed|done)\b/i;
const NOW = /\b(?:now|current(?:ly)?|in progress|at the moment)\b/i;
const BIRTHDAYS = /\bbirth ?days?\b|\bb-?days?\b/i;

/** What a list by this heading is for. Null when it does not say. */
export function useIn(heading: string, sort: PastedSort | null): PastedUse | null {
  if (BIRTHDAYS.test(heading)) return "log";
  if (FAVORITE.test(heading)) return "best";
  if (TODO.test(heading)) return "todo";
  if (BEST.test(heading)) return "best";
  if (DID.test(heading)) return "did";
  if (NOW.test(heading)) return "todo";
  // "Books 2023" are the ones that were read then.
  return sort?.kind === "work" && dateIn(heading) ? "did" : null;
}

export const headingName = (text: string) =>
  tidy(withoutMarks(text).replace(DECORATION_AFTER, "").replace(DECORATION, ""))
    .replace(/\s*:+$/, "")
    .slice(0, 100)
    .trim();

export function isHeading(rows: readonly Row[], at: number): boolean {
  const [before, row, next] = [rows[at - 1], rows[at], rows[at + 1]];
  if (!row) return false;
  if (row.level > 0) return true;
  if (row.bullet || row.text.includes("\t") || row.text.split(/\s+/).length > 9) return false;
  if (/:$/.test(headless(row.text))) return true;
  if (!next || /^[(\p{Ll}]/u.test(row.text) !== /^[(\p{Ll}]/u.test(next.text) && /^[(\p{Ll}]/u.test(row.text) && !listWords(row.text)) return false;
  if (isSentence(row.text) || WANTED.test(row.text)) return false;
  if (row.strong) return true;
  const opens = !before || row.gap;
  if (next.bullet && opens) return true;
  // Among short lines only one that says what a list does is a heading, or the first title on it would be.
  return (opens || (next.bullet && Boolean(before?.bullet) && row.indent === 0)) && listWords(row.text);
}
const headless = (text: string) => text.replace(DECORATION_AFTER, "");
export function listWords(text: string): boolean {
  const sort = NOUNS.some(([pattern]) => pattern.test(text)) || FOOD.test(text);
  return FAVORITE.test(text) || TODO.test(text) || BIRTHDAYS.test(text) || sort || (BEST.test(text) && sort) || (DID.test(text) && dateIn(text) !== null) || /\blist\b/i.test(text);
}

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

/** Words that say nothing about whether a title is written in capitals. */
export const SMALL = new Set(
  "a an the and or but nor of in on at to for from by with as is are was were be been it its it's i me my we us our you your he she they his her their them this that these those not no if so than then there when where who what which how why about into over under up down out off near do does did can could would will should have has had all any some more most just only very too also get got go via vs".split(" "),
);
const wordsOf = (text: string) => text.match(/[\p{L}\p{N}][\p{L}\p{N}'’.&-]*/gu) ?? [];
export const isSmall = (word: string) => /^\p{Ll}/u.test(word);

/** How much of it is in small letters, leaving out the words that nearly always are. */
export function inSmallLetters(text: string): number {
  const telling = wordsOf(text).filter((word) => !SMALL.has(word.toLowerCase().replaceAll("’", "'").replace(/[.]+$/, "")));
  return telling.length === 0 ? 0 : telling.filter(isSmall).length / telling.length;
}

const STARTS_A_REMARK = /^(?:\.{2,}|…)|^(?:needs?|have to|has to|gotta|got to|should|trying|revisit|remember|don['’]?t forget|notes?\b|next goal|also|maybe|ask|todo|tbd|and|more|see also|update|edit|ps)\b/i;

/** "Need to see Oppenheimer" is about Oppenheimer. */
export const WANTED = /^(?:i\s+)?(?:(?:need|have|got|want|would like)\s+to|gotta|wanna|should)\s+(?:check out|see|read|watch|try|visit|go to|listen to|play|start|finish)\s+/i;

/** "Need to check streaming services for all these." is no title. "Eternal sunshine of the spotless mind" is. */
export function isSentence(text: string): boolean {
  const said = text.replace(DECORATION_AFTER, "").trim();
  if (/^\(.*\)$/.test(said) || /^https?:\/\/\S+$/.test(said)) return true;
  const { length } = wordsOf(said);
  const small = inSmallLetters(said);
  if (STARTS_A_REMARK.test(said)) return length >= 3 && small >= 0.4;
  return length >= 4 && small >= 0.5 && /[.!?…]["”')\]]*$/.test(said);
}
