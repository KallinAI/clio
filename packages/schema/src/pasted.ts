import { judgedInRemark } from "./judged.ts";
import type { Reaction } from "./links.ts";
import { FOOD, headingName, inSmallLetters, isHeading, isSentence, isSmall, listWords, NOT_FOR_THE_LOG, place, type Row, rowsOf, SMALL, sortIn, tidy, useIn, WANTED, withoutMarks, work } from "./pastedLines.ts";
import type { PlaceCategory, ThingKind, WorkMedium } from "./things.ts";
import { dateIn, leadOf, takeDate } from "./writtenDates.ts";

/**
 * Reads lists out of pasted notes: "Books to read" and a line for each book,
 * with its author, a check mark, a rating or a remark. It goes by rules alone,
 * so it is done at once and says the same every time. Nothing a line says is
 * dropped: what is no name, date or the like is its note. What it comes to is
 * shown and put right by hand before any of it is imported.
 */

/** What is on a list. */
export interface PastedSort {
  kind: ThingKind;
  medium?: WorkMedium;
  category?: PlaceCategory;
  /** What the places or dishes on it have in common: "ramen". */
  tag?: string;
}

/**
 * What a list is for. todo: things still to do. best: in order, the best first.
 * did: things done, which become entries. log: people, only to be put in the
 * log. list: anything else.
 */
export const PASTED_USES = ["todo", "best", "list", "did", "log"] as const;
export type PastedUse = (typeof PASTED_USES)[number];

export interface PastedItem {
  /** Its line in the text, counted from 1. */
  line: number;
  /** What was written there, without its bullet. */
  text: string;
  /** Lines under it that are about it. */
  remarks: string[];
  /** The heading it is under within its list: "Chicago", "Fiction". */
  group: string | null;
  /** That heading as a tag, when it does not say where a place is. */
  tags: string[];
  /** Not something on the list, as far as can be told: a remark, or a whole sentence. */
  out: boolean;
  /** Only when it is something else than the rest of the list, like a show among films. */
  sort: PastedSort | null;
  name: string;
  /** Whoever made it. */
  by: string[];
  year: number | null;
  /** The city of a place, or the place a dish is from. */
  where: string | null;
  birthday: string | null;
  note: string | null;
  /** Whoever suggested it. */
  from: string | null;
  reaction: Reaction | null;
  done: boolean;
  /** When it was done, as exactly as the line says. */
  on: string | null;
  /** What it says is settled, by the columns of a table or by hand, and it is not read again. */
  settled: boolean;
}

export interface PastedList {
  /** The line it starts on, counted from 1. */
  line: number;
  /** Its heading as it was written, by which it is known again. Empty when it has none. */
  heading: string;
  /** What it is to be called: its heading, until you say something else. */
  name: string;
  /** Null when the note does not say what these are. */
  sort: PastedSort | null;
  /** That is a guess, from the list before it. */
  guessed: boolean;
  use: PastedUse;
  /** For things done: when, if the heading says. */
  when: string | null;
  items: PastedItem[];
}

// ---------------------------------------------------------------------------
// What a line says
// ---------------------------------------------------------------------------

function wanted(text: string): string {
  const its = text.replace(WANTED, "");
  return its !== text && /^['‘“"\p{Lu}]/u.test(its) && inSmallLetters(partsOf(its, false).head) < 0.5 ? its : text;
}

const IN_NAMES = /^(?:de|del|della|di|da|dos|du|van|von|der|den|la|le|el|al|bin|ibn|st\.?)$/i;
const NOT_IN_NAMES = new Set(
  "the a an of my your his her our their and or in on at to for it is this that me you i we they not no so very part vol season book books film movie movies show shows series author artist unknown tbd paperback hardcover audiobook kindle ebook netflix hbo hulu max loved liked great good best amazing excellent favorite finished reading read watched done again must need classic".split(" "),
);
const MADE_BY_MANY = /\s*(?:&|,|\band\b|\+)\s*/;

/** Whether it could be someone's name: "Ursula K. Le Guin". With `lone`, one word will do. */
function isName(text: string, lone = false): boolean {
  const words = text.split(/\s+/);
  if (words.length > 4 || words.length < (lone ? 1 : 2) || /[\d!?()"“”:]/.test(text)) return false;
  return words.every((word, at) => {
    if (NOT_IN_NAMES.has(word.toLowerCase())) return false;
    return (at > 0 && at < words.length - 1 && IN_NAMES.test(word)) || /^(?:\p{Lu}\.){1,3}$|^\p{Lu}['’]?[\p{L}'’-]+$/u.test(word) || (at > 0 && at < words.length - 1 && /^\p{Lu}$/u.test(word));
  });
}

const CUISINES =
  /^(?:american|asian|bbq|brazilian|british|cajun|caribbean|chinese|cuban|ethiopian|filipino|french|fusion|german|greek|indian|indonesian|irish|italian|japanese|korean|lebanese|malaysian|mediterranean|mexican|middle eastern|moroccan|persian|peruvian|polish|portuguese|seafood|soul food|southern|spanish|swedish|taiwanese|thai|turkish|vegan|vegetarian|vietnamese)$/i;

/** Whether it could be where something is: "West Loop", "Shinjuku, Tokyo". */
function isWhere(text: string): boolean {
  if (/[\d!?:"“”$/]|\.\s|\.$/.test(text) || CUISINES.test(text) || FOOD.test(text)) return false;
  const words = text.split(/,?\s+/);
  return words.length <= 5 && words.some((word) => /^\p{Lu}/u.test(word)) && words.every((word) => /^\p{Lu}[\p{L}.'’-]*$/u.test(word) || /^(?:of|the|de|del|la|las|los|le|upon|sur|and|&)$/.test(word)) && !NOT_IN_NAMES.has(words[0]?.toLowerCase() ?? "");
}

const NOBODY = new Set("friend friends everyone everybody someone somebody they he she we i you it people critics internet reddit staff local locals highly strongly also really coworker coworkers a an the my his her".split(" "));
const TOLD_BY = /(?:^|[^\p{L}])(?:rec(?:['’]?d|s|ommended|omended|commended|ommendations?)?|suggest(?:ed|ions?)|told(?: me)?(?: about it)?|tip|heard(?: about it)?)\.?\s+(?:by|from)\s+(?:my )?@?(\p{L}[\p{L}'’-]+)(?:\s(\p{L}[\p{L}'’-]+))?/iu;
const TOLD_IT = /(?:^|[\s(,@])(\p{L}[\p{L}-]+)(?:\s(\p{L}[\p{L}-]+))?\s+(?:strongly |highly |also )?(?:recommend(?:ed|s)?|suggest(?:ed|s)?|rec['’]?d)\b/iu;
const WHOSE_TIP = /^@?(\p{L}[\p{L}-]+)['’]s\s+(?:rec(?:ommendation)?|suggestion|tip|pick)\b/iu;

/** Whoever suggested something, when a remark says so. `whole` is set when it says nothing else. */
function toldBy(text: string, anyCase: boolean): { name: string; whole: boolean } | null {
  const isOne = (word: string | undefined): word is string => word !== undefined && (anyCase || /^\p{Lu}/u.test(word)) && !NOBODY.has(word.toLowerCase());
  for (const pattern of [TOLD_BY, WHOSE_TIP, TOLD_IT]) {
    const found = pattern.exec(text);
    if (!found) continue;
    const [all, first, second] = found;
    // "Friend Sarah recommended it": the name is the word before.
    const name = pattern === TOLD_IT && second ? (isOne(first) && /^\p{Lu}/u.test(second) ? `${first} ${second}` : second) : isOne(first) ? (second && /^\p{Lu}/u.test(second) ? `${first} ${second}` : first) : undefined;
    if (!name || !isOne(name.split(" ")[0]) || name.length < 2) continue;
    const rest = tidy(text.replace(all, " ").replace(/\b(?:it|this|me)\b/gi, " ")).replace(/^[^\p{L}\p{N}]+/u, "");
    return { name, whole: rest === "" || (second !== undefined && !name.includes(second) && rest === "") };
  }
  return null;
}

const OUT_OF = /(?<![\d/.])(\d{1,3}(?:\.\d+)?)\s*\/\s*(5|10|100)(?![\d/])/;
const STARS = /(\d(?:\.\d+)?)\s*(?:-\s*)?stars?\b|([★⭐]{1,5})\uFE0F?[½☆]*/iu;

/** A rating as a reaction. Three stars of five are liked, the way Goodreads explains its own. */
function ratingIn(text: string): Reaction | null {
  const outOf = OUT_OF.exec(text);
  const stars = STARS.exec(text);
  const of5 = outOf ? (Number(outOf[1]) / Number(outOf[2])) * 5 : stars ? (stars[1] ? Number(stars[1]) : (stars[2]?.match(/[★⭐]/gu)?.length ?? 0)) : null;
  if (of5 === null || of5 > 5) return null;
  return of5 >= 4.5 ? "loved" : of5 >= 3 ? "liked" : of5 >= 2 ? "fine" : "disliked";
}
const RATED_AFTER = /^(.*\S)[\s,]+(\d{1,2}(?:\.\d+)?\s*\/\s*(?:5|10)|\d(?:\.\d)?\s+stars?|[★⭐]{1,5}\uFE0F?[½☆]*)$/iu;

/** A birthday needs the day, and may do without the year. */
const A_DAY = /^(?:\d{4}-)?\d{2}-\d{2}$/;
const DID_IT = /^(?:done|read|watched|seen|saw(?: it)?|finished|visited|been(?: there)?|tried(?: it)?|played|completed|went)\b/i;

interface Part {
  how: "bracket" | "dash" | "more";
  text: string;
}
/** Words a title may go on with after a comma: "The Good, the Bad and the Ugly". */
const GOES_ON = /^(?:and|or|nor|but|the|a|an|of|in|on|at|to|for|from|by|with|as|if|not|is)\b/;
const PART_OF_A_TITLE = /^(?:part|pt|vol|volume|chapter|no)\.?\s*\w+$/i;

/** "Avec (West Loop) - get the dates" in its parts: what it is, and what is said about it. */
function partsOf(text: string, colons: boolean): { head: string; parts: Part[] } {
  const parts: Part[] = [];
  let head = "";
  let started = false;
  const add = (some: string) => {
    if (!started) head += some;
    else {
      const last = parts.at(-1);
      if (last && last.how !== "bracket") last.text += some;
      else parts.push({ how: "more", text: some });
    }
  };
  for (let at = 0; at < text.length; ) {
    const rest = text.slice(at);
    const open = text[at] === "(" || text[at] === "[";
    if (open && at > 0 && /[\s*_]/.test(text[at - 1] ?? "")) {
      let depth = 0;
      let end = at;
      for (; end < text.length; end++) {
        if (/[([]/.test(text[end] ?? "")) depth++;
        else if (/[)\]]/.test(text[end] ?? "") && --depth === 0) break;
      }
      const inner = text.slice(at + 1, end).trim();
      if (!started && PART_OF_A_TITLE.test(inner)) add(text.slice(at, end + 1));
      else {
        started = true;
        parts.push({ how: "bracket", text: inner });
      }
      at = end + 1;
      continue;
    }
    if (!started && /^\s+w\/\s*\S/i.test(rest)) {
      started = true;
      parts.push({ how: "more", text: "" });
      at++;
      continue;
    }
    const dash = /^\s+(?:[-–—|~]{1,2}|->|=>)(?:\s+|$)/.exec(rest) ?? (colons && !started && head.trim() ? /^\s*:\s+/.exec(rest) : null);
    if (dash) {
      started = true;
      parts.push({ how: "dash", text: "" });
      at += dash[0].length;
      continue;
    }
    add(text[at] ?? "");
    at++;
  }
  return { head: tidy(head), parts: parts.map((part) => ({ ...part, text: tidy(part.text) })).filter((part) => /[\p{L}\p{N}★⭐$]/u.test(part.text)) };
}

/** Puts what is left of a line back together as a note. */
function noteOf(parts: readonly Part[]): string {
  return parts.reduce((note, { how, text }) => {
    if (note === "") return text;
    if (how === "bracket") return `${note} (${text})`;
    if (how === "more") return `${note}${/^[,.;:!?]/.test(text) ? "" : " "}${text}`;
    return `${note}${/[.!?…]$/.test(note) ? " " : " - "}${text}`;
  }, "");
}

/** The name as it should stand: without quotes around it or a full stop after it. */
function nameOf(text: string): string {
  const bare = tidy(text).replace(/^[“"«„]([^”"»“]+)[”"»“]$/u, "$1").replace(/^['‘]([^'’]+)['’]$/u, "$1");
  return bare.replace(/(?<=\p{L}{4})\.$/u, "").replace(/[\s,;:–—-]+$/u, "").slice(0, 200).trim();
}

/** How the lines of a list are written, which one line alone cannot tell. */
interface Ways {
  /** All in small letters, so a small letter says nothing. */
  small: boolean;
  /** "Toni Morrison - Beloved" rather than "Beloved - Toni Morrison". */
  makerFirst: boolean;
  /** "Kasama - Chicago": what follows a dash is where it is. */
  whereAfterDash: boolean;
  /** "1/5 - Past Lives": the day it was done stands in front. */
  dayFirst: boolean;
}

/** "2023" or "May 2023" standing alone above a part of a list. An older year is a title: "1984". */
function whenAbove(text: string | null): string | null {
  const lead = text ? leadOf(text.replace(/:$/, "")) : null;
  return lead && lead.rest === "" && !lead.loose && /^20\d{2}(?:-\d{2})?$/.test(lead.date) ? lead.date : null;
}

/** The day a line starts with, and the rest of it. A year alone may be a title. */
function dayInFront(text: string): { date: string; rest: string } | null {
  const lead = leadOf(text);
  return lead && !lead.loose && lead.rest !== "" && lead.date.length > 4 ? lead : null;
}

const HAS_MAKERS: readonly (WorkMedium | undefined)[] = ["book", "album", "song", "podcast"];
const MUSIC: readonly (WorkMedium | undefined)[] = ["album", "song"];
const isTitle = (text: string) => /^[\p{Lu}\d]/u.test(text) && inSmallLetters(text) === 0 && !/[.!?]$/.test(text) && !/^(?:loved|liked|great|good|best|amazing|boring|funny|recommended|must|need|finished|reading|ok|meh)\b/i.test(text);

function waysOf(rows: readonly { text: string }[], sort: PastedSort | null): Ways {
  const lines = rows.map(({ text }) => partsOf(withoutMarks(text), false));
  let [maker, title, where] = [0, 0, 0];
  for (const { head, parts } of lines) {
    const after = parts[0]?.how === "dash" ? parts[0].text.replace(/\.$/, "") : null;
    if (after === null) continue;
    if (isName(head) && !isName(after) && isTitle(after)) maker++;
    if (isName(after) && !isName(head)) title++;
    if (isWhere(after)) where++;
  }
  return {
    small: lines.filter(({ head }) => isSmall(head)).length * 5 >= lines.length * 3,
    makerFirst: MUSIC.includes(sort?.medium) ? maker >= title : HAS_MAKERS.includes(sort?.medium) && maker > 1 && maker > title,
    whereAfterDash: where >= 2 && where * 2 >= lines.length,
    dayFirst: rows.length > 0 && rows.filter(({ text }) => dayInFront(text)).length * 2 >= rows.length,
  };
}

type Read = Pick<PastedItem, "name" | "by" | "year" | "where" | "birthday" | "note" | "from" | "reaction" | "done" | "on" | "sort">;

/** What a line says about something of this sort. */
function readLine(text: string, remarks: readonly string[], sort: PastedSort | null, list: { use: PastedUse; when: string | null; done: boolean }, ways: Ways): Read {
  const read: Read = { name: "", by: [], year: null, where: null, birthday: null, note: null, from: null, reaction: null, done: list.done, on: null, sort: null };
  const isWork = sort?.kind === "work";
  const hasMakers = isWork && HAS_MAKERS.includes(sort.medium);
  // Only these are followed by a colon and something about them. In a title it belongs to the name.
  const colons = sort !== null && !isWork;
  const front = sort && (sort.kind === "person" || ways.dayFirst) ? dayInFront(text) : null;
  if (front) {
    text = front.rest;
    if (sort?.kind === "person") read.birthday = A_DAY.test(front.date) ? front.date : null;
    else [read.on, read.done] = [front.date.length === 5 && list.when ? `${list.when.slice(0, 4)}-${front.date}` : front.date, true];
  }
  const marked = /(?:^|\s)(\*{1,3}|_{1,3})(?=\S)((?:(?!\1).)+?)\1(?=$|[\s.,;:)])/u.exec(text)?.[2];
  let { head, parts } = partsOf(wanted(withoutMarks(text)), colons);
  const left: Part[] = [];
  const said = [...parts.map((part) => part.text), ...remarks];

  const makersIn = (names: string, lone: boolean): string[] | null => {
    const all = names.replace(/\.$/, "").split(MADE_BY_MANY).filter(Boolean);
    return all.length > 0 && all.length <= 4 && all.every((one) => isName(one, lone)) ? all : null;
  };

  // "Radiohead - *OK Computer*", "Toni Morrison - Beloved"
  const [first] = parts;
  if (isWork && first?.how === "dash" && !/^[“"]/.test(head) && head !== marked && (first.text === marked || (ways.makerFirst && isTitle(first.text) && (MUSIC.includes(sort.medium) || isName(head))))) {
    read.by = [head];
    head = first.text;
    parts = parts.slice(1);
  }

  // “The Road” by Cormac McCarthy
  const quoted = /^[“"«„]([^”"»]+)[”"»]\s*,?\s*(.*)$/u.exec(head);
  if (quoted?.[1]) {
    head = quoted[1];
    if (quoted[2]) parts = [{ how: "more", text: quoted[2] }, ...parts];
  }
  const rated = RATED_AFTER.exec(head);
  if (rated?.[1] && rated[2] && sort?.kind !== "person") {
    head = rated[1];
    parts = [{ how: "more", text: rated[2] }, ...parts];
  }
  // "Pachinko, rec by Priya". A title goes on in small letters only with words like "and" and "the".
  const aside = /^([^,]+),\s+(\S.*)$/.exec(head);
  if (aside?.[1] && aside[2] && (toldBy(aside[2], ways.small) || (!ways.small && isSmall(aside[2]) && !GOES_ON.test(aside[2])))) {
    head = aside[1];
    parts = [{ how: "more", text: aside[2] }, ...parts];
  }
  if (sort?.kind === "person") {
    const born = takeDate(head);
    if (born?.rest && A_DAY.test(born.date)) {
      read.birthday = born.date;
      head = born.rest;
    }
  }
  if (isWork) {
    const by = /^(.+?),?\s+by\s+(\S.*)$/i.exec(head);
    const makers = by?.[2] && !quoted ? (makersIn(by[2], true) ?? (ways.small && /^[\p{L}.'’ -]+$/u.test(by[2]) && by[2].split(" ").length >= 2 && !SMALL.has(by[2].split(" ")[0] ?? "") ? [by[2]] : null)) : null;
    if (by?.[1] && makers && read.by.length === 0) {
      read.by = makers;
      head = by[1];
    }
    const year = /^(.+),\s+((?:19|20)\d{2})$/.exec(head);
    if (year?.[1]) {
      head = year[1];
      read.year = Number(year[2]);
    }
    const season = /^(.+?)[\s,:]+((?:seasons?|series|s)\s?\d+(?:\s*[-–&]\s*\d+)?|season \w+)$/i.exec(head);
    if (season?.[1] && season[2] && (sort.medium === "tv" || sort.medium === "movie")) {
      head = season[1];
      parts = [{ how: "more", text: season[2] }, ...parts];
    }
    if (sort.medium === "movie" && [season?.[2] ?? "", ...said].some((one) => /\b(?:season|episodes?)\b|\bs\d{1,2}\b/i.test(one))) read.sort = work("tv");
  }
  const comma = /^(.+),\s+([^,]+)$/.exec(head);
  if (comma?.[1] && comma[2] && hasMakers && read.by.length === 0 && !/[&+]/.test(comma[2]) && isName(comma[2])) {
    head = comma[1];
    read.by = [comma[2]];
  }
  if (sort?.kind === "place") {
    const at = /^([^,]+),\s+(.+)$/.exec(head);
    if (at?.[1] && at[2] && isWhere(at[2])) [head, read.where] = [at[1], at[2]];
  }
  if (sort?.kind === "dish") {
    const at = /^(.+?)\s+(?:at|@|from)\s*@?(\p{Lu}.*)$/u.exec(head);
    if (at?.[1] && at[2]) [head, read.where] = [at[1], at[2]];
  }

  for (let part of parts) {
    let said = part.text.replace(/[.,;]+$/, "").trim();
    if (isWork && part.how !== "more") {
      // "Gabrielle Zevin, 2022" is an author and a year, "Jane Austen - a classic" an author and a remark.
      const pieces = said.split(part.how === "bracket" ? /\s*[,;]\s*|\s+[-–—]\s+/ : /\s*[,;]\s*/);
      const rest = pieces.filter((piece) => {
        if (read.year === null && /^(?:19|20)\d{2}$/.test(piece) && (part.how === "bracket" || (list.use !== "did" && read.by.length > 0))) {
          read.year = Number(piece);
          return false;
        }
        const by = /^(?:by|dir(?:\.|ected by)?)\s+(.+)$/i.exec(piece)?.[1];
        const makers = by ? makersIn(by, true) : hasMakers ? makersIn(piece, part.how === "bracket" && sort.medium === "book" && pieces.length === 1) : null;
        if (makers && (read.by.length === 0 || pieces.length > 1)) {
          read.by.push(...makers);
          return false;
        }
        return true;
      });
      if (rest.length === 0) continue;
      if (rest.length < pieces.length) {
        said = said.slice(said.indexOf(rest[0] ?? ""));
        part = { ...part, text: said };
      }
    }
    const by = isWork && read.by.length === 0 ? /^by\s+(.+)$/i.exec(said)?.[1] : undefined;
    const makers = by ? makersIn(by, true) : null;
    if (makers) {
      read.by = makers;
      continue;
    }
    if (sort?.kind === "person" && read.birthday === null) {
      const born = takeDate(said);
      if (born && A_DAY.test(born.date)) {
        read.birthday = born.date;
        if (born.rest) left.push({ ...part, text: born.rest });
        continue;
      }
    }
    if (read.where === null && isWhere(said) && ((sort?.kind === "place" && sort.category && (part.how === "bracket" || (part.how === "dash" && ways.whereAfterDash))) || (sort?.kind === "dish" && part.how !== "more"))) {
      read.where = said;
      continue;
    }
    const friend = read.from === null ? toldBy(said, ways.small) : null;
    if (friend) {
      read.from = friend.name;
      if (friend.whole) continue;
    }
    if (DID_IT.test(said) && sort?.kind !== "person") {
      const day = takeDate(said, list.when, OUT_OF);
      const rest = (day ? day.rest : said).replace(DID_IT, "").trim();
      const isAll = rest.replace(/^(?:it|on|in|this)\b/i, "").trim() === "";
      if (day) read.on = day.date;
      // "Finished S4" is not all of it.
      if (day || isAll) read.done = true;
      if (isAll) continue;
      if (day && day.date.length > 4) part = { ...part, text: rest };
    } else if ((list.use === "did" || read.done) && read.on === null && sort?.kind !== "person") {
      const day = takeDate(said, list.when, OUT_OF);
      // Behind a check mark a year alone may as well be when it came out.
      if (day && (list.use === "did" || day.date.length > 4)) {
        read.on = day.date;
        read.done = true;
        if (day.rest === "") continue;
        if (day.date.length > 4) part = { ...part, text: day.rest };
      }
    }
    left.push(part);
  }
  for (const remark of remarks) read.from ??= toldBy(remark, ways.small)?.name ?? null;

  const its = [noteOf(left), ...remarks];
  const found = its.map(ratingIn).find((reaction) => reaction !== null) ?? its.map(judgedInRemark).find((reaction) => reaction !== null) ?? null;
  if (found && sort?.kind !== "person" && (list.use !== "todo" || read.done)) read.reaction = found;
  read.name = nameOf(head);
  read.note = [noteOf(left), ...remarks].filter(Boolean).join("\n") || null;
  return read;
}

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------

type Column = "name" | "by" | "year" | "where" | "rating" | "on" | "note" | "from" | "birthday";
const COLUMNS: [RegExp, Column][] = [
  [/^(?:title|name|book|movie|film|show|series|restaurant|place|game|album|song|dish|item|person)s?(?: title| name)?$/i, "name"],
  [/^(?:author|artist|director|creator|by|writer|band)s?$/i, "by"],
  [/^(?:year|released?|published)(?: year| date)?$/i, "year"],
  [/^(?:city|location|where|neighborhood|area|town)$/i, "where"],
  [/^(?:my )?(?:rating|score|stars|grade)s?(?: ?\(.*\))?$/i, "rating"],
  [/^(?:birthday|birth ?date|born|bday)$/i, "birthday"],
  [/^(?:date|when|read|watched|finished|visited|date (?:read|watched|finished|visited|completed)|(?:read|watched|finished|visited) (?:on|date)|completed)$/i, "on"],
  [/^(?:notes?|comments?|review|thoughts)$/i, "note"],
  [/^(?:from|recommended by|rec(?:ommended)?|suggested by)$/i, "from"],
];
const SORT_OF_COLUMN: [RegExp, PastedSort][] = [
  [/^(?:book|author)s?\b/i, work("book")],
  [/^(?:movie|film|director)s?\b/i, work("movie")],
  [/^(?:show|series)\b/i, work("tv")],
  [/^(?:album|artist|band)s?\b/i, work("album")],
  [/^games?\b/i, work("game")],
  [/^restaurants?\b/i, place("restaurant")],
  [/^(?:birthday|person)\b/i, { kind: "person" }],
];

/** Rows copied out of a spreadsheet, whose first row says what the columns are. */
function readTable(rows: readonly Row[]): { sort: PastedSort | null; did: boolean; items: PastedItem[] } | null {
  const [top, ...under] = rows.map((row) => ({ row, cells: row.text.split("\t").map(tidy) }));
  const columns = top?.cells.map((cell) => COLUMNS.find(([pattern]) => pattern.test(cell))?.[1] ?? null) ?? [];
  if (!top || under.length === 0 || !columns.includes("name") || columns.length < 2) return null;
  const sort = SORT_OF_COLUMN.find(([pattern]) => top.cells.some((cell) => pattern.test(cell)))?.[1] ?? null;
  const ratings = under.map(({ cells }) => Number(cells[columns.indexOf("rating")]?.replace(/\/.*$/, "")) || 0);
  const outOf = Math.max(...ratings) <= 5 ? 5 : Math.max(...ratings) <= 10 ? 10 : 100;

  const items = under.map(({ row, cells }): PastedItem => {
    const cell = (column: Column) => cells[columns.indexOf(column)]?.trim() ?? "";
    const others = cells.flatMap((value, at) => (value && columns[at] === null && top.cells[at] ? [`${top.cells[at]}: ${value}`] : []));
    const rating = cell("rating");
    const on = takeDate(cell("on"));
    const year = Number(cell("year"));
    const reaction = rating ? ratingIn(/\//.test(rating) || STARS.test(rating) ? rating : `${rating}/${outOf}`) : null;
    const note = [rating ? (/^[\d.]+$/.test(rating) ? `${rating}/${outOf}` : rating) : "", on ? on.rest : cell("on"), cell("note"), ...others].filter(Boolean).join("\n");
    return {
      line: row.line,
      text: cells.filter(Boolean).join(" · "),
      remarks: [],
      group: null,
      tags: [],
      out: cell("name") === "",
      sort: null,
      name: nameOf(cell("name")),
      by: cell("by").split(MADE_BY_MANY).filter(Boolean).slice(0, 4),
      year: Number.isInteger(year) && year > 0 ? year : null,
      where: cell("where") || null,
      birthday: takeDate(cell("birthday"))?.date.match(A_DAY)?.[0] ?? null,
      note: note || null,
      from: cell("from") || null,
      reaction,
      done: row.done || on !== null,
      on: on?.date ?? null,
      settled: true,
    };
  });
  return { sort, did: columns.includes("on"), items };
}

// ---------------------------------------------------------------------------
// Whole notes
// ---------------------------------------------------------------------------

/** "Board games: Catan (a classic), Ticket to Ride": a heading with its list right after it. */
function unrolled(rows: readonly Row[]): Row[] {
  return rows.flatMap((row, at) => {
    const [, name, rest] = /^([^:,()]{2,40}):\s+(\S.*)$/.exec(row.text) ?? [];
    if (!name || !rest || row.bullet || !listWords(name) || (rows[at - 1] && !rows[at - 1]?.gap && !row.gap && !rest.includes(","))) return [row];
    let depth = 0;
    const cut = [...rest].map((sign) => {
      if (sign === "(") depth++;
      if (sign === ")") depth--;
      return depth <= 0 && /[,;]/.test(sign) ? "\n" : sign;
    });
    const pieces = cut.join("").split("\n").map(tidy).filter((piece) => /[\p{L}\p{N}]/u.test(piece));
    return [{ ...row, text: `${name}:`, gap: true }, ...pieces.map((text) => ({ ...row, text, bullet: true, gap: false, strong: false, level: 0 }))];
  });
}

/** "Coffee: Blue Bottle" says what it is itself. */
const SAYS_WHAT = /^(podcast|album|song|book|movie|film|show|tv show|series|game|board game|coffee|caf[eé]|bar|restaurant|hotel|museum|park)\s*:\s+(?=\S)/i;
const SORT_OF_WORD: Record<string, PastedSort> = {
  podcast: work("podcast"), album: work("album"), song: work("song"), book: work("book"), movie: work("movie"), film: work("movie"), show: work("tv"), "tv show": work("tv"), series: work("tv"),
  game: work("game"), "board game": work("game"), coffee: place("cafe"), cafe: place("cafe"), café: place("cafe"), bar: place("bar"), restaurant: place("restaurant"), hotel: place("lodging"), museum: place("venue"), park: place("park"),
};

/** Lines under one heading, before it is clear what each says. */
interface Section {
  line: number;
  name: string;
  sort: PastedSort | null;
  guessed: boolean;
  use: PastedUse | null;
  when: string | null;
  rows: { row: Row; group: string | null }[];
}

function sectionsOf(rows: readonly Row[]): Section[] {
  const sections: Section[] = [];
  /** A heading with only other headings under it, and the list those make together. */
  let over: { section: Section; level: number; used: boolean } | null = null;
  let now: Section | null = null;
  let group: string | null = null;
  let before: PastedSort | null = null;

  rows.forEach((row, at) => {
    if (now?.use === "did" && row.gap && !row.bullet && whenAbove(row.text)) {
      group = headingName(row.text);
      return;
    }
    if (!isHeading(rows, at)) {
      if (!now) sections.push((now = { line: row.line, name: "", sort: null, guessed: false, use: null, when: null, rows: [] }));
      now.rows.push({ row, group });
      return;
    }
    const name = headingName(row.text);
    const sort = sortIn(name);
    const use = useIn(name, sort);
    const when = use === "did" ? (dateIn(name)?.date ?? null) : null;
    if (over && row.level > 0 && row.level <= over.level) over = null;
    if (over && sort === null && use === null && !NOT_FOR_THE_LOG.test(name)) {
      if (!over.used) sections.push(over.section);
      over.used = true;
      [now, group] = [over.section, name];
      return;
    }
    group = null;
    const section: Section = { line: row.line, name, sort, guessed: false, use, when, rows: [] };
    const next = rows[at + 1];
    if (next && isHeading(rows, at + 1) && !(row.level > 0 && next.level > 0 && next.level <= row.level)) {
      over = { section, level: row.level, used: false };
      now = null;
      return;
    }
    if (over && row.level === 0) over = null;
    // "Finished 2023" after a list of books is about books.
    if (sort === null && use !== null && !NOT_FOR_THE_LOG.test(name)) {
      section.sort = over?.section.sort ?? before;
      section.guessed = section.sort !== null;
    }
    const { tag: _, ...its } = section.sort ?? {};
    before = section.sort && (its as PastedSort);
    sections.push((now = section));
  });
  return sections;
}

const blank = (row: Row, group: string | null): PastedItem => ({
  line: row.line, text: row.text, remarks: [], group, tags: [], out: false, sort: null, name: "", by: [], year: null, where: null, birthday: null, note: null, from: null, reaction: null, done: row.done, on: null, settled: false,
});

function listOf(section: Section): PastedList {
  const { line, name, when } = section;
  const all = section.rows.map(({ row }) => row);
  if (all.filter(({ text }) => text.includes("\t")).length * 2 > all.length) {
    const table = readTable(all);
    if (table) return { line, heading: name, name, sort: section.sort ?? table.sort, guessed: section.guessed, use: section.use ?? (table.sort?.kind === "person" ? "log" : table.did ? "did" : "list"), when, items: table.items };
  }

  const small = all.filter(({ text }) => isSmall(text)).length * 5 >= all.length * 3;
  const bulleted = all.some(({ bullet }) => bullet);
  const items: PastedItem[] = [];
  let last: Row | null = null;
  for (const { row: written, group } of section.rows) {
    const row = { ...written, text: written.text.replaceAll("\t", " - ") };
    const above = items.at(-1);
    const isRemark =
      above && last && !above.out && above.group === group &&
      (row.indent >= last.indent + 2 || (!row.bullet && !row.gap && (bulleted ? last.bullet && (isSmall(row.text) || !isSentence(row.text)) : !small && isSmall(row.text))));
    if (isRemark) {
      above.remarks.push(tidy(withoutMarks(row.text)));
      continue;
    }
    items.push({ ...blank(row, group), out: !small && isSentence(partsOf(wanted(withoutMarks(row.text)), false).head || row.text) });
    last = row;
  }

  let { sort } = section;
  // On "Tacos" there are places, unless it says where each of them is from.
  if (sort?.kind === "place" && sort.tag) {
    const taken = items.filter(({ out }) => !out);
    if (taken.filter(({ text }) => /\s(?:at|@)\s*\p{Lu}/u.test(partsOf(withoutMarks(text), false).head)).length * 2 > taken.length) sort = { kind: "dish", tag: sort.tag };
  }
  const numbered = all.length > 1 && all.filter(({ number }) => number).length * 2 > all.length;
  const use = section.use ?? (all.some(({ box }) => box) ? "todo" : numbered ? "best" : "list");
  return { ...asSort({ line, heading: name, name, sort, guessed: false, use, when, items }, sort), guessed: section.guessed };
}

const isSameSort = (a: PastedSort | null, b: PastedSort | null) => a?.kind === b?.kind && a?.medium === b?.medium && a?.category === b?.category;

/** Reads the lines of a list again as something else: its films as books, or its places as dishes. What was put right by hand stays. */
export function asSort(list: PastedList, sort: PastedSort | null): PastedList {
  const lines = list.items.filter(({ out, settled }) => !out && !settled);
  const ways = waysOf(lines, sort);
  return {
    ...list,
    sort,
    guessed: false,
    items: list.items.map((item) => {
      if (item.settled) return item;
      const { group } = item;
      const above = list.use === "did" ? whenAbove(group) : null;
      const about = { use: list.use, when: above ?? list.when, done: item.done && item.on === null };
      const itsOwn = SORT_OF_WORD[SAYS_WHAT.exec(item.text)?.[1]?.toLowerCase() ?? ""];
      const read = itsOwn ? { ...readLine(item.text.replace(SAYS_WHAT, ""), item.remarks, itsOwn, about, ways), sort: isSameSort(itsOwn, sort) ? null : itsOwn } : readLine(item.text, item.remarks, sort, about, ways);
      const isThere = group !== null && sort?.kind === "place" && isWhere(group);
      return {
        ...item,
        ...read,
        ...(above ? { on: read.on ?? above, done: true } : {}),
        ...(isThere ? { where: [read.where, group].filter(Boolean).join(", ") } : {}),
        tags: group !== null && !isThere && !above ? [group.toLowerCase()] : [],
        out: item.out || read.name === "",
      };
    }),
  };
}

/** The lists in a pasted text, in their order. */
export const readPasted = (text: string): PastedList[] => sectionsOf(unrolled(rowsOf(text))).map(listOf).filter(({ items }) => items.length > 0);
