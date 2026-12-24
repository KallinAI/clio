import { addDays, calledBy, dateFirst, literally, namedIn, takeDate } from "@forget-me-not/schema";
import { LEFT_OUT } from "./guess.ts";
import { type KnownThing, nameKey, nearlyCalled, norm, resolveName, SMALL } from "./match.ts";
import { sentencesOf, withCapitals } from "./oldNoteRules.ts";

/**
 * What a note says about somebody's birthday, by rules alone: "Mom's birthday
 * is March 14", "Dana turned 40 today". Only what it says outright counts. After
 * "Dana's birthday dinner" there is a birthday to ask about, and nothing to
 * write down. A wrong one is worse than none, so when in doubt it asks.
 *
 * It also says what is left of the note without that (besidesBirthdays), since
 * nobody was there because of when their birthday is.
 */

/**
 * Whose it is. Unsure when the name, or "her", could be any of several people. A guess is whoever was spoken of
 * last, when somebody else may be meant.
 */
export type Whose = { type: "known"; thing: KnownThing; isGuess?: true } | { type: "unsure"; name: string | null; candidates: KnownThing[]; nearly?: true } | { type: "new"; name: string };

/** How old they turn on it: on the last one before the note, on the next, or on the one that is nearest. */
export interface Turning {
  age: number;
  on: "last" | "next" | "nearest";
}

export interface BirthdaySaid {
  who: Whose;
  /** "03-14", or "1950-03-14", where the note says it outright. */
  born: string | null;
  /** Otherwise the days it may be. */
  maybe: string[];
  /** For the year of a birthday that is asked for. */
  turning: Turning | null;
}

/** The day a note is about. Written after midnight, "today" can be the one before it too. */
export interface Moment {
  day: string;
  late: boolean;
}

// ---------------------------------------------------------------------------
// Numbers
// ---------------------------------------------------------------------------

const ONES = "one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const FIRSTS = "first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth".split(" ");
const TENS = "ten twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
const MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const NUMBER = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:(${TENS.slice(1).join("|")})(?:[\\s-]+(${[...ONES.slice(0, 9), ...FIRSTS.slice(0, 9)].join("|")}))?|(${TENS.slice(1).map((ten) => ten.replace("y", "ieth")).join("|")})|(${FIRSTS.join("|")})|(?<!${MONTH}\\s+)(${ONES.slice(1).join("|")})|(?<=turn(?:s|ed|ing)\\s+)(one))(?![\\p{L}\\p{N}])`,
  "giu",
);
/** Slips of the thumb and short forms, as they are meant. */
const MEANT: [RegExp, string][] = [
  [/(?<!\p{L})b(?:ri|ir|i|r)(?:th?|ht)[ -]?d(?:ay|ya|y)(?=s?(?!\p{L}))/giu, "birthday"],
  [/(?<!\p{L})(?:b['’]day(?=s?(?!\p{L}))|d\.?o\.?b\.?(?!\p{L})|date of birth(?!\p{L}))/giu, "birthday"],
  [/(?<!\p{L})(?:tom+or+ow|tmrw?|tmw)(?!\p{L})/giu, "tomorrow"],
  [/(?<=\s)n(?=\s)/giu, "and"],
  [/(?<=\s)w(?:\/\s*|\s+)(?=\p{L})/giu, "with "],
  [/\b(jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\./gi, "$1"],
];
/** Words put in the place of others, with where each letter was in the text as it was written, and where that ends. */
interface Put {
  words: string;
  at: readonly number[];
}
const asWritten = (text: string): Put => ({ words: text, at: Array.from({ length: text.length + 1 }, (_, index) => index) });
function putFor({ words, at }: Put, pattern: RegExp, by: (...found: string[]) => string): Put {
  const [put, places]: [string[], number[][]] = [[], []];
  let last = 0;
  for (const found of words.matchAll(pattern)) {
    const its = by(...found);
    put.push(words.slice(last, found.index), its);
    places.push(at.slice(last, found.index), Array<number>(its.length).fill(at[found.index] ?? 0));
    last = found.index + found[0].length;
  }
  return { words: put.join("") + words.slice(last), at: [...places, at.slice(last)].flat() };
}
const nth = (number: number) => `${number}${number % 100 > 10 && number % 100 < 14 ? "th" : (["th", "st", "nd", "rd"][number % 10] ?? "th")}`;

/** "Turned forty" as "turned 40", "March fourteenth" as "March 14th", and "the big four oh" as "the big 40". */
function inPlainWords(text: string): Put {
  const meant = MEANT.reduce((told, [slip, its]) => putFor(told, slip, (_all, first = "") => its.replace("$1", first)), asWritten(text));
  const counted = putFor(meant, NUMBER, (_all, ten = "", more = "", tenth = "", first = "", some = "", one = "") => {
    const at = (words: string[], word: string) => words.indexOf(word.toLowerCase()) + 1;
    if (tenth) return nth(at(TENS, tenth.replace(/ieth$/i, "y")) * 10);
    if (first) return nth(at(FIRSTS, first));
    const number = at(TENS, ten) * 10 + at(ONES, more || some || one);
    return at(FIRSTS, more) > 0 ? nth(number + at(FIRSTS, more)) : String(number);
  });
  return putFor(counted, /(?<=\bthe big\s+)(\d)[\s-]*(?:oh|o|0)(?![\p{L}\p{N}])/giu, (_all, ten) => `${ten}0`);
}

// ---------------------------------------------------------------------------
// When it is
// ---------------------------------------------------------------------------

interface When {
  /** As it is written, "03-14" or "1950-03-14". */
  written: string | null;
  /** The days it can be, where that goes by the day of the note: "tomorrow". */
  days: string[];
  sure: boolean;
  /** "Is" or "was" leads to it. Otherwise it only stands beside: "dinner for Mom's birthday on Saturday". */
  linked: boolean;
  past: boolean;
  /** Where it ends. */
  to: number;
}

const HOLIDAYS: [RegExp, string][] = [
  [/^(?:christmas|xmas) eve\b/i, "12-24"],
  [/^(?:christmas|xmas)(?: day)?\b/i, "12-25"],
  [/^boxing day\b/i, "12-26"],
  [/^(?:new year['’]?s? eve|nye)\b/i, "12-31"],
  [/^new year['’]?s?(?: day)?\b/i, "01-01"],
  [/^groundhog day\b/i, "02-02"],
  [/^valentine['’]?s?(?: day)?\b/i, "02-14"],
  [/^leap day\b/i, "02-29"],
  [/^(?:st\.? |saint )?patrick['’]?s? day\b/i, "03-17"],
  [/^april fools?['’]?s?(?: day)?\b/i, "04-01"],
  [/^cinco de mayo\b/i, "05-05"],
  [/^juneteenth\b/i, "06-19"],
  [/^halloween\b/i, "10-31"],
];
/** Days by how far they are from the one the note is about. Of the last ones there is no telling how exactly they are meant. */
const NEAR: [RegExp, number, boolean][] = [
  [/^(?:today|2day|this very day)\b/i, 0, true],
  // That is when it is celebrated.
  [/^(?:tonight|tonite|this (?:morning|afternoon|evening))\b/i, 0, false],
  [/^tomorrow\b/i, 1, true],
  [/^yesterday\b/i, -1, true],
  [/^last night\b/i, -1, false],
  [/^(?:in a week|a week away)\b/i, 7, false],
  [/^a week ago\b/i, -7, false],
];
const IN_DAYS = /^(?:in )?(\d) days( ago| away)?\b/i;
const WEEKEND = /^(?:(next|last|this|over the|on the|at the)\s+)?weekend\b/i;
const WEEKDAY = /^(?:(next|last|(?:this )?past|this coming|this|coming)\s+)?(?:(sun|mon|tues|wednes|thurs|fri|satur)day|(sun|mon|tues?|wed|thu(?:rs?)?|fri|sat))\b(?:\s+(?:night|evening|afternoon|morning)\b)?/i;
/** "The Friday before Easter", "Saturday in May": not the next one, and it takes a calendar to say which. */
const ANOTHER = new RegExp(
  `^\\s+(?:(?:before|after|following)\\s+(?!(?:work|school|class|practice|church|lunch|dinner|breakfast|noon|midnight|\\d+|we|i|he|she|they)(?!\\p{L}))(?:(?:my|our|his|her|their|the)\\s+)?\\p{L}[\\p{L}'’]*|(?:of|in)\\s+(?:(?:the\\s+)?(?:early |late |mid[- ]?)?(?:spring|summer|fall|autumn|winter|${MONTH}(?:\\s+\\d{1,2}(?:st|nd|rd|th)?)?)|(?:an?|\\d+)(?:\\s+(?:few|couple)(?:\\s+of)?)?\\s+(?:weeks?|months?))(?!\\p{L}))`,
  "iu",
);
const AFTER_NEXT = /^\s+after next(?!\p{L})/iu;
/** "The day before Christmas", "a week from Saturday", "3 days after mine". */
const BY_WAY_OF = /^(?:day|(an?|\d{1,2})\s+(day|week|month)s?)\s+(before|after|from)(?!\p{L})\s*/iu;
/** Whatever that goes by, when it is no day anybody could know. */
const SOME_DAY = /^(?:(?:my|our|his|her|their|the)\s+)?\p{L}[\p{L}'’]*/iu;
const NTH = /^(\d{1,2})(?:st|nd|rd|th)(?=\s*(?:$|[.,;!?)–—]|(?:and|but|so|at|with|in|for|this|that|it|its|which|there|then|not?|or|if|when|as|because|since|right|too|also|we|i|she|he|they|you|sorry|wait|actually)\b))/i;
const VAGUE = new RegExp(
  `^(?:an? (?:sun|mon|tues|wednes|thurs|fri|satur)day|(?:next|this|last|early next|late next|earlier this|later this|the following|every|each) (?:week|month|year|spring|summer|fall|autumn|winter)|the other day|soon|(?:just )?around the corner|(?:in )?(?:a )?(?:few|couple(?: of)?|\\d+) (?:days|weeks|months)(?: (?:ago|away|from now|out))?|in a month|a month (?:ago|away)|some(?:time|day|where)|recently|(?:in )?(?:early |late |mid[- ]?|the )?(?:spring|summer|fall|autumn|winter|${MONTH})(?!\\s*\\d))(?![\\p{L}\\p{N}])`,
  "iu",
);
const LINK = /^(?:(?:is(?:n['’]?t| not)|not) (?:until|till)|['’]s|is|was|are|were|will be|falls?|fell|lands|landed|it['’]s|it is|it was|that['’]s)(?![\p{L}'’])/iu;
const PAST = /^(?:was|were|fell|landed|it was)$/i;
const FILL = /^(?:on|the|this year|actually|also|always|really|just|officially|finally|technically|already|coming up|coming|up|again|exactly|only|still|now|and|like|(?:right |sometime |somewhere )?around|about|roughly)(?![\p{L}'’])/iu;
const ROUGHLY = /^(?:like|.*around|about|roughly)$/i;
/** "Christmas week" is no day. */
const ALL_OF_IT = /^\s+(?:week|weekend|season|time|break)(?!\p{L})/iu;
/** "Dana's birthday was 10/10" is about how it was, and "is 10/10" can be. */
const RATING = /^(?:\d|1[01])\/10(?![\d/])/;
/** What makes numbers something other than a date: "in March 2 weeks after mine". */
const NO_DATE = /^\s*(?:weeks?|days?|months?|hours?|minutes?|years?|people|of us|dollars|%|[ap]\.?m\b|:\d)/i;
const OR_SO = /^\s*(?:or\b|-?ish\b|\/\s*\d)/i;
const SOME_YEAR = /^\s+(?:(?:in|of)\s+\d{4}(?!\d)|(?:this|next|that)\s+year\b)/i;
/** "The twelfth, no wait, the thirteenth." */
const CORRECTED = /^\s*[,–—-]?\s*(?:(?:no|nope|oh|wait|sorry|i meant?|actually|rather|make that|scratch that)(?![\p{L}'’])[\s,]*)+/iu;

const weekdayAt = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();
/** The nearest day of some kind after a day, or before it. */
function nearest(day: string, step: 1 | -1, fits: (day: string) => boolean): string | null {
  for (let tries = 0, one = addDays(day, step); tries < 62; tries++, one = addDays(one, step)) if (fits(one)) return one;
  return null;
}

type Day = Pick<When, "days" | "sure" | "to">;
/** Saturday is the next one, unless it goes on like "after next" or "before Easter". */
function whichOne(found: Day, text: string): Day {
  const rest = text.slice(found.to);
  const next = AFTER_NEXT.exec(rest)?.[0].length;
  if (next) return { days: found.days.map((one) => addDays(one, 7)), sure: false, to: found.to + next };
  const other = ANOTHER.exec(rest)?.[0].length;
  return other ? { days: [], sure: false, to: found.to + other } : found;
}

/** What a few words right at the start of a text say about a day, going by the day of the note. `led` says that "on" leads to them. */
function dayAt(text: string, day: string, past: boolean, led: boolean): Day | null {
  for (const [words, away, sure] of NEAR) {
    const found = words.exec(text);
    if (found) return { days: sure ? [addDays(day, away)] : away === -1 ? [addDays(day, -1), day] : [addDays(day, away)], sure, to: found[0].length };
  }
  const count = IN_DAYS.exec(text);
  if (count) return { days: [addDays(day, Number(count[1]) * (count[2] === " ago" ? -1 : 1))], sure: false, to: count[0].length };
  const weekend = WEEKEND.exec(text);
  if (weekend) {
    const sunday = /next/i.test(weekend[1] ?? "") ? null : nearest(day, past || /last/i.test(weekend[1] ?? "") ? -1 : 1, (one) => weekdayAt(one) === 0);
    return whichOne({ days: sunday ? [addDays(sunday, -1), sunday] : [], sure: false, to: weekend[0].length }, text);
  }
  const named = WEEKDAY.exec(text);
  // "Sat" and "sun" are words too.
  if (named && (named[2] || named[1] || led || /^\p{Lu}/u.test(text))) {
    const at = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"].indexOf((named[2] ?? named[3] ?? "").slice(0, 3).toLowerCase());
    const which = named[1] ?? "";
    const one = nearest(day, /last|past/i.test(which) || (past && !/next|coming/i.test(which)) ? -1 : 1, (other) => weekdayAt(other) === at) ?? day;
    // "Next Friday" can be either of two, and on a Wednesday "Wednesday" can be today.
    const either = /next/i.test(which) ? [one, addDays(one, 7)] : weekdayAt(day) === at ? [day, one].sort() : [one];
    return whichOne({ days: either, sure: either.length === 1, to: named[0].length }, text);
  }
  const date = led ? NTH.exec(text) : null;
  const its = date && nearest(day, past ? -1 : 1, (one) => Number(one.slice(8)) === Number(date[1]));
  return date && its ? { days: [its], sure: true, to: date[0].length } : null;
}

/** What a text begins with about when something is, past "is", "on" and the like, with what is put right in the same breath. */
function whenAt(text: string, moment: Moment, before: Partial<Pick<When, "linked" | "past">> = {}): When | null {
  const first = whenSaidFirst(text, moment, before);
  const slip = first && CORRECTED.exec(text.slice(first.to));
  if (!slip) return first;
  const from = first.to + slip[0].length;
  const meant = whenAt(text.slice(from), moment, first);
  return meant && (meant.written || (!first.written && meant.days.length > 0)) ? { ...meant, to: from + meant.to } : first;
}

/** What day that is, some days before a birthday or a holiday or after it. Null around the end of February, where it depends on the year. */
function shifted(date: string, by: number): string | null {
  const [one, other] = [2023, 2024].map((year) => (date === "02-29" ? null : addDays(`${year}-${date}`, by).slice(5)));
  return one === other ? (one ?? null) : null;
}

/** "The day before Christmas", "a week from Saturday", by the day that it goes by. */
function byWayOf([all, count = "1", unit = "day", side = ""]: RegExpExecArray, after: string, moment: Moment): Pick<When, "written" | "days" | "sure" | "to"> {
  const now = /^now(?!\p{L})/iu.exec(after)?.[0];
  const base = whenAt(now ? "today" : after, moment);
  const to = all.length + (now?.length ?? base?.to ?? SOME_DAY.exec(after)?.[0].length ?? 0);
  if (!base || /^month/i.test(unit)) return { written: null, days: [], sure: false, to };
  const isWeek = /^week/i.test(unit);
  const by = (/^an?$/i.test(count) ? 1 : Number(count)) * (isWeek ? 7 : 1) * (/before/i.test(side) ? -1 : 1);
  if (base.written) {
    const its = shifted(base.written.slice(-5), by);
    return { written: its, days: [], sure: its !== null && base.sure && !isWeek, to };
  }
  // "Two weeks from today" is only about that. "Two weeks from Saturday" is a Saturday.
  return { written: null, days: base.days.map((one) => addDays(one, by)), sure: base.sure && !base.days.includes(moment.day), to };
}

function whenSaidFirst(text: string, moment: Moment, before: Partial<Pick<When, "linked" | "past">>): When | null {
  const { day, late } = moment;
  let at = 0;
  let { linked = false, past = false } = before;
  let [last, isRough] = ["", false];
  for (;;) {
    const rest = text.slice(at);
    const link = LINK.exec(rest)?.[0];
    const next = /^[\s,:;(=–—-]+/.exec(rest)?.[0] ?? link ?? FILL.exec(rest)?.[0];
    if (next === undefined) break;
    if (link !== undefined) linked = true;
    if (PAST.test(next)) past = true;
    if (/\p{L}/u.test(next)) last = next.toLowerCase();
    isRough ||= ROUGHLY.test(next);
    at += next.length;
  }
  const rest = text.slice(at);
  const so = { linked, past };
  const isRating = last !== "on" && RATING.test(rest);
  const written = isRating && past ? null : dateFirst(rest);
  if (written && /^(?:\d{4}-)?\d{2}-\d{2}$/.test(written.date) && !NO_DATE.test(rest.slice(written.to))) {
    return { ...so, written: written.date, days: [], sure: !isRough && !(isRating && /^10/.test(rest)) && !OR_SO.test(rest.slice(written.to)), to: at + written.to };
  }
  for (const [holiday, date] of HOLIDAYS) {
    const found = holiday.exec(rest)?.[0].length;
    if (!found) continue;
    const all = ALL_OF_IT.exec(rest.slice(found))?.[0].length;
    return all ? { ...so, written: null, days: [], sure: false, to: at + found + all } : { ...so, written: date, days: [], sure: !isRough, to: at + found };
  }
  const way = BY_WAY_OF.exec(rest);
  if (way) {
    const its = byWayOf(way, rest.slice(way[0].length), moment);
    return { ...so, ...its, sure: its.sure && !isRough, to: at + its.to };
  }
  const isLed = last === "on" || last === "the";
  // After midnight "today" is one day or the other.
  const its = (late ? [addDays(day, -1), day] : [day]).flatMap((one) => dayAt(rest, one, past, isLed) ?? []);
  const loosely = its[0]?.to ?? VAGUE.exec(rest)?.[0].length;
  if (loosely === undefined) return null;
  const end = at + loosely;
  // "Saturday, December 26", "next week, on the 30th", "a Sunday next year, March 14".
  const year = SOME_YEAR.exec(text.slice(end))?.[0] ?? "";
  const more = text.slice(end + year.length);
  const exact = /^[\s,(]*(?:(?:on|the)\s+)*(?=\p{L}{3,9}\.?\s+\d|\d)/iu.test(more) ? whenAt(more, { day, late: false }, so) : null;
  if (exact?.sure) {
    // The next 13th is no Friday, so "Friday the 13th" is another one.
    const fits = its.length === 0 || exact.written !== null || its.some(({ days }) => days.some((one) => weekdayAt(one) === weekdayAt(exact.days[0] ?? one)));
    return { ...exact, ...(fits ? {} : { days: [], sure: false }), to: end + year.length + exact.to };
  }
  if (year) return { ...so, written: null, days: [], sure: false, to: end + year.length };
  return { ...so, written: null, days: [...new Set(its.flatMap(({ days }) => days))].sort(), sure: its[0]?.sure === true && !late && !isRough && !OR_SO.test(more), to: end };
}

/** The starts of the words of a text. */
const wordsOf = (text: string) => [...text.matchAll(/(?<![\p{L}\p{N}'’/.])[\p{L}\p{N}]/gu)].map(({ index }) => index);

/** The first thing a text says about when, wherever that is. */
function whenIn(text: string, moment: Moment, past = false): When | null {
  for (const at of wordsOf(text)) {
    if (RATING.test(text.slice(at)) && !/\bon\s+$/i.test(text.slice(0, at))) continue;
    const found = whenAt(text.slice(at), moment, { past });
    if (found) return found;
  }
  return null;
}

/** "March 14 is", "tomorrow is", "last Saturday was": when, at the end of what stands before a name, and where that begins. */
function whenBefore(text: string, moment: Moment): (When & { from: number }) | null {
  const link = /(?:\s*(?:(?<![\p{L}])(?:is|was|will be|it['’]s|it is|it was|also|always|actually|officially)|['’]s|[:=,–—-]))*\s*$/iu.exec(text)?.[0] ?? "";
  const head = text.slice(0, text.length - link.length);
  const past = /\bwas\b/i.test(link);
  for (const from of wordsOf(head)) {
    const found = whenAt(head.slice(from), moment, { past });
    if (found && from + found.to === head.length && (link.trim() !== "" || from === 0)) return { ...found, linked: /\p{L}/u.test(link), past: past || found.past, from };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Whose it is
// ---------------------------------------------------------------------------

/** What people call their family, and what a page may say they are to you. */
const KIN: string[][] = [
  ["mom", "mum", "mommy", "mama", "momma", "mother"],
  ["dad", "daddy", "papa", "father"],
  ["grandma", "granny", "nana", "grandmother"],
  ["grandpa", "gramps", "granddad", "grandad", "grandfather"],
  ...["wife", "husband", "partner", "girlfriend", "boyfriend", "sister", "brother", "son", "daughter", "nephew", "niece", "grandson", "granddaughter", "aunt", "uncle", "cousin", "godson", "goddaughter", "boss", "roommate"].map((one) => [one]),
  ["fiancé", "fiance", "fiancée", "fiancee"],
  ["best friend", "bestie"],
  ...["mother", "father", "sister", "brother"].map((one) => [`${one}-in-law`, `${one} in law`]),
];
/** Those are names by themselves. */
const PARENTS = KIN.slice(0, 4).flat();
/** The last that fits, so that a mother-in-law is no mother. */
const kinIn = (words: string) => KIN.findLast((its) => its.some((word) => new RegExp(`(?<![\\p{L}-])${literally(word)}(?![\\p{L}-])`, "iu").test(words)));
/** Who somebody is to you, by what their page says: "older sister" is a sister, "Omar's sister" is not. */
const relationOf = ({ hint }: KnownThing) => (hint && !/['’]s\b|\bof\b/.test(hint) ? kinIn(hint) : undefined);

/** Whoever "he" cannot be, going by what somebody is to you, and the same for "she". Nothing is taken from a name. */
const NOT_HE = /^(?:mom|grandma|wife|girlfriend|sister|daughter|niece|granddaughter|aunt|goddaughter|mother-in-law|sister-in-law|girl|woman|lady)$/i;
const NOT_SHE = /^(?:dad|grandpa|husband|boyfriend|brother|son|nephew|grandson|uncle|godson|father-in-law|brother-in-law|boy|man|guy)$/i;
const isSo = (who: string, word: string) => !(/^(?:he|his)$/i.test(word) ? NOT_HE : /^(?:she|her)$/i.test(word) ? NOT_SHE : /^$/).test(who || "-");
const canBe = (person: KnownThing, word: string) => isSo((relationOf(person) ?? [person.name, ...person.aliases].map(kinIn).find(Boolean))?.[0] ?? "", word);

/** Words that go on with something else, and are no part of what somebody is called. */
const GOES_ON = "and|but|or|so|because|since|that|which|who|when|while|if|then|for|with|at|in|on|to|of|from|by|as|is|are|was|were|has|had|have|did|told|said|says|called|texted|wrote|came|went|got|gave|made|took|brought|met|saw|me|us|him|her|them|it|she|he|they|we|you|i|my|our|his|their|the|an?|today|tomorrow|yesterday|tonight";
const OF_WHOM = "(?:my|our|your|his|her|their|the|an?|some|this|that|another|one of (?:my|our|the)|[\\p{L}'’-]+['’]s)";
/** Somebody without a name: "her cousin", "a friend of his", "Dana's new boyfriend". */
const SOMEBODY = new RegExp(
  `(?<![\\p{L}\\p{N}'’])${OF_WHOM}\\s+(?:(?!(?:${GOES_ON})\\s)\\p{L}[\\p{L}-]*\\s+){0,2}(?<who>${[...KIN.flat(), ..."friend buddy ex date neighbor neighbour coworker co-worker colleague classmate teacher guy girl boy man woman lady kid child baby toddler twin person".split(" ")].sort((a, b) => b.length - a.length).join("|")})(?![\\p{L}-]|['’]s)`,
  "giu",
);
const KINNED = new RegExp(`${SOMEBODY.source}\\s*$`, "iu");
/** What somebody is to whom, right before their name: "my friend", "Dana's little brother". Before "dog's" it can be just "Dana's". */
const [CHAIN, OWNERS] = [1, 0].map((least) => new RegExp(`(?<![\\p{L}\\p{N}'’])${OF_WHOM}\\s+(?:(?!(?:${GOES_ON})\\s)\\p{L}[\\p{L}-]*\\s+){${least},2}$`, "iu")) as [RegExp, RegExp];
/** "A guy at work has his birthday on Christmas." */
const WHO_HAS = new RegExp(`(?<![\\p{L}\\p{N}'’])${OF_WHOM}\\s+(?:(?!(?:and|but|so|because|since|that|which|when|if)\\s)\\p{L}[\\p{L}-]*\\s+){1,4}(?:has|had|celebrates|celebrated)\\s+$`, "iu");
/** "A boy named Leo" is not the Leo you know. */
const CALLED_SO = /(?<!\p{L})(?:named|by the name of|(?:boy|girl|guy|man|woman|kid|character|dog|cat|one|someone|somebody)\s+called)\s+$/iu;

const APOS = "['’‘´`]";
const PART = `\\p{Lu}(?:\\p{L}+|(?=${APOS}\\p{Lu}))(?:${APOS}(?!s(?!\\p{L}))\\p{L}+)?`;
/** Capitals that begin a sentence, or a day, or a country, and no name. */
const NO_NAME = new Set(
  "today tomorrow yesterday tonight it its that this there here what who when where why how she he they we i my our his her their your the a an and but so also then for at on in to of from with is was if oh yes no not just only got get put buy bought made make baked went go forgot remember celebrated planning called texted met saw had have need happy birthday bday party dinner lunch brunch drinks monday tuesday wednesday thursday friday saturday sunday january february march september october november december everyone everybody somebody someone nobody christmas halloween thanksgiving america usa canada jesus christ god buddha little baby big old dear".split(" "),
);
/** "James bday is may 4" is about nobody called Jame. */
const ENDS_IN_S = "(?:agnes|alexis|amos|andreas|bess|boris|carlos|charles|chris|curtis|dennis|doris|elias|ellis|frances|francis|gladys|hans|iris|james|jess|jonas|jules|klaus|lewis|louis|lucas|luis|marcus|matthias|miles|moses|nicholas|otis|phyllis|ross|russ|silas|tess|thomas|tobias|travis)";
/** People, but nobody to look up: "boss's bday is 3/14". */
const UNNAMED = new Set("boss dog cat kid neighbor neighbour baby guy girl boy man woman friend husband wife sister brother cousin aunt uncle son daughter nephew niece teacher coworker roommate landlord doctor country city company".split(" "));
const isFamily = (name: string) => PARENTS.includes(norm(name)) || /^(?:aunt(?:ie)?|uncle|cousin|grandma|grandpa|granny|nana)\b/i.test(name);

/** Whether the word right before a name makes it somebody else's: "Dana's mom", "his mom". "It's Mom" does not. */
function isTheirs(before: string): boolean {
  const word = /([\p{L}'’‘´`]+)\s+$/u.exec(before)?.[1] ?? "";
  return /^(?:his|her|their|your)$/i.test(word) || (/(?:['’‘´`]s|s['’‘´`])$/i.test(word) && !/^(?:it|that|this|there|here|what|who|he|she|let|today|tomorrow|yesterday|\p{L}+day)['’]s$/iu.test(word));
}

/** A name without the verb or the like that begins its sentence, as in "Forgot Tess". Null when it is no name. */
function nameIn(said: string | undefined): string | null {
  const [first = "", ...others] = (said ?? "").split(/\s+/);
  if (others.length === 0) return first === "" || NO_NAME.has(first.toLowerCase()) ? null : first;
  return /^(?:little|baby|big|old|my|our)$/i.test(first) || !(NO_NAME.has(first.toLowerCase()) || /(?:ed|ing)$/.test(first)) ? [first, ...others].join(" ") : others.join(" ");
}

/** Everything that hangs on who is in the log. */
function whoIsWho(mine: readonly KnownThing[], decided: Readonly<Record<string, string>>) {
  const people = mine.filter(({ kind }) => kind === "person");
  const byLength = (words: readonly string[]) => [...new Set(words)].sort((a, b) => b.length - a.length).map(literally).join("|");
  // Aunt Carol is Carol too.
  const called = people.flatMap(({ name, aliases }) => [name, ...aliases].flatMap((its) => [...calledBy(its), its.replace(/^(?:aunt(?:ie)?|uncle|cousin)\s+/i, "")]));
  const known = `(?i:${byLength([...called, ...PARENTS])})`;
  const relation = `(?i:(?:my|our) (?:\\p{L}+ )?(?:${byLength(KIN.flat())}))(?![\\p{L}-]|\\s+\\p{Lu})`;

  function whose(said: string): Whose | null {
    const name = said.replace(/^(?:my|our)\s+/i, "").replace(/^(?:Little|Baby|Big|Old)\s+(?=\p{Lu})/u, "");
    const kin = name === said && !PARENTS.includes(norm(name)) ? undefined : kinIn(name);
    const isParent = kin !== undefined && PARENTS.includes(kin[0] ?? "");
    const its = kin ? people.filter((person) => relationOf(person) === kin || (isParent && [person.name, ...person.aliases].some((called) => kin.includes(norm(called))))) : [];
    const theirs = (): Whose | null => (its.length > 1 ? { type: "unsure", name: isParent ? withCapitals(name) : null, candidates: its } : its[0] ? { type: "known", thing: its[0] } : null);
    if (kin && !isParent && name !== said) return theirs();
    const want = { kind: "person" as const, name, placeId: null };
    const answered = decided[nameKey(want)];
    if (answered === LEFT_OUT) return null;
    const found = resolveName(people, want, answered);
    if (found.type === "known") return found;
    if (found.type === "unsure") return { ...found, name: withCapitals(name) };
    if (its.length > 0) return theirs();
    const nearly = found.sameNameOk || isParent ? [] : nearlyCalled(people, want);
    if (nearly.length > 0) return { type: "unsure", name: withCapitals(name), candidates: nearly, nearly: true };
    // A town has birthdays too.
    if (mine.some((thing) => thing.kind !== "person" && [thing.name, ...thing.aliases].some((other) => norm(other) === norm(name)))) return null;
    return { type: "new", name: withCapitals(name) };
  }

  const NAMES = new RegExp(`(?<![\\p{L}\\p{N}])(?:${relation}|${known}(?![\\p{L}\\p{N}]))`, "gu");
  /** Somebody whose name is not in the log: "met Tess", "Tess and Dana", "Tess came over". */
  const STRANGER = new RegExp(
    `(?<![\\p{L}\\p{N}'’])(?:(?<=(?i:with|met|called|phoned|texted|invited|${known} (?:and|&))\\s)${PART}|${PART}(?=\\s+(?i:(?:and|&) ${known}|came|said|says|told|called|texted|joined|brought|showed)(?!\\p{L})))(?![\\p{L}\\p{N}])`,
    "gu",
  );
  /** "Dana's" before a name makes it somebody else's, and so does "danas". */
  const OF_KNOWN = new RegExp(`(?<![\\p{L}\\p{N}'’])${known}s\\s+$`, "u");
  const isOthers = (before: string) => isTheirs(before) || OF_KNOWN.test(before);
  /** "Omar called his birthday is on the third." */
  const SAID_SO = new RegExp(`(?<![\\p{L}\\p{N}'’])(?<name>${known})\\s+(?i:called|said|says|mentioned|(?:told|tells|texted|reminded)(?: (?:me|us|everyone))?)(?:\\s*,|\\s+(?i:and|that|how))*\\s+$`, "u");
  const isKnown = (name: string) => mine.some((thing) => [thing.name, ...thing.aliases].some((other) => norm(other).startsWith(norm(name)))) || new RegExp(`^${known}$`, "u").test(name);

  /** Everyone some words tell of who can be `word`, such as "her", in that order. Null is somebody whom the log does not know, or who has no name there. */
  function toldOf(words: string, word: string): (Whose | null)[] {
    const others = [...words.matchAll(SOMEBODY)].filter(({ 0: all, groups: { who = "" } = {} }) => isSo(kinIn(who)?.[0] ?? who, word) && !(/^(?:my|our)\s/i.test(all) && kinIn(who) && whose(all)));
    const strangers = [...words.matchAll(STRANGER)].filter(([name]) => !NO_NAME.has(name.toLowerCase()) && !isKnown(name));
    const named = [...words.matchAll(NAMES)].flatMap(({ 0: name, index }): { index: number; who: Whose }[] => {
      const before = words.slice(0, index);
      if (!/^(?:my|our)\s/i.test(name) && ((isFamily(name) && isOthers(before)) || namedIn(name, [name]).length === 0)) return [];
      // "Dana's new boyfriend" is not Dana, nor is "a boy named Leo" the one you know.
      if (CALLED_SO.test(before) || others.some((one) => one.index === index)) return [];
      const its = whose(name);
      if (its?.type === "known") return canBe(its.thing, word) ? [{ index, who: its }] : [];
      const candidates = its?.type === "unsure" && !its.nearly ? its.candidates.filter((person) => canBe(person, word)) : [];
      return its?.type === "unsure" && candidates.length > 0 ? [{ index, who: { ...its, candidates } }] : [];
    });
    return [...named, ...[...others, ...strangers].map(({ index }) => ({ index, who: null }))].sort((a, b) => a.index - b.index).map(({ who }) => who);
  }

  /** Whoever `word` is, such as "her": anyone told of before it in its sentence, or else in the ones before that. */
  function them(word: string, before: string, earlier: string, nearest: boolean): Whose | null {
    const said = whose(SAID_SO.exec(before)?.groups?.name ?? "");
    if (said?.type === "known" && canBe(said.thing, word)) return said;
    const told = [before, earlier].map((words) => toldOf(words, word)).find((all) => all.length > 0) ?? [];
    if (nearest) {
      const last = told.at(-1) ?? null;
      return last?.type === "known" && told.some((who) => who?.type !== "known" || who.thing.id !== last.thing.id) ? { ...last, isGuess: true } : last;
    }
    const named = [...new Map(told.flatMap((who) => (who ? [[who.type === "known" ? who.thing.id : who.name, who] as const] : []))).values()];
    const [only, another] = named;
    if (!only || (!another && !told.includes(null))) return only ?? null;
    const its = named.flatMap((who) => (who.type === "known" ? [who.thing] : who.type === "unsure" ? who.candidates : []));
    return { type: "unsure", name: null, candidates: people.filter((person) => its.includes(person)) };
  }

  /** `one` stands for anybody in a pattern, by name or by who they are to you. */
  return { one: `(?:${relation}|${known}|${PART}(?:[ -]${PART})?)`, known, whose, them, isOthers };
}

// ---------------------------------------------------------------------------
// What is said
// ---------------------------------------------------------------------------

const BIRTHDAY = /(?<![\p{L}])(?:birth[ -]?day|b[ -]?day)(?![\p{L}])/giu;
/** "Dana's 40th!" That of two people is an anniversary. */
const JUBILEE = /(?<!(?:\band|&)\s+[\p{L}'’]+\s)(?<=['’]s\s|s['’]\s)([1-9]\d|1[01]\d)(?:st|nd|rd|th)(?=\s*(?:$|[.,!;:)–—\n]|(?:is|was|party|dinner|lunch|brunch|bash|drinks|celebration|today|tomorrow|yesterday|tonight|on|this|next|last|at|with|and|in)\b))/gimu;
/** "Birthdays: Mom 3/14, Dad 6/2", in a row or one below the other. */
const LISTED = /(?:^|\n)[^\S\n]*(?:\p{L}+ ){0,3}(?:birthdays|b-?days)\s*(?:[:–—-]|\n)\s*/iu;
const PARTY =
  /^\s*(?:\p{L}+\s+)?(?:part(?:y|ies)|dinner|lunch|brunch|breakfast|drinks|bash|celebrations?|cakes?|cupcakes?|cards?|gifts?|presents?|surprise|trip|outing|picnic|bbq|barbecue|karaoke|hike|balloons?|candles?|shopping|plans?|planning|wish(?:es|list)?|call|song|girl|boy|hat|thing|stuff|event|speech|toast|invit\p{L}+|tickets?|reservation)\b/iu;
const FOR_ME = /^\s+(?:\p{L}+\s+){1,2}(?:for|to) (?:me|us)\b/iu;
const CELEBRATE = /\b(?:dinner|lunch|brunch|breakfast|drinks|part(?:y|ies)|celebrat\w*|bash|book(?:ed|ing)?|reserv\w*|table|tickets?|picnic|trip|gathering|get(?:ting)? together|go(?:ing)?|went|tak(?:e|ing)|took|throw(?:ing)?|threw|host\w*|plan\w*|meet(?:ing)?)\b[^.;!?]*$/i;
const THINK = "(?:think|guess|believe|maybe|probably|perhaps|might|could be|not sure(?: if)?|supposedly|if i remember|iirc)";
const DOUBT_BEFORE = new RegExp(`\\b${THINK}(?:\\s+[\\p{L}'’]+){0,3}\\s+$`, "iu");
const DOUBT_AFTER = new RegExp(`^[\\s,(–—-]*(?:but )?(?:i(?:['’]m)? )?${THINK}\\b(?! (?:we|i|he|she|they)\\b)`, "iu");
const NOT_IT = /^\s*(?:(?:is|was)(?:n['’]?t| not| no)|not|would)\b(?!\s+(?:until|till)\b)/i;
/** "It's Dana's birthday week", and on which day of it nobody says. */
const AROUND_IT = /^\s+(?:eve|week|weekend|month|season|coming up|approaching)(?!\p{L})/iu;
/** "Dana's birthday is Saturday at Kasama" is the party. */
const AT_A_PARTY = /^\s*,?\s*(?:(?:at|@)\s+(?!(?:least|last|all)\b)|in\s+(?:(?:the|my|our|his|her|their)\s+)?(?:\p{Lu}|(?:park|garden|(?:back)?yard|office|city|country)\b))/u;
const BY_NAME = /\b(?:sun|mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?)(?:day)?\b/i;
const IT_WAS = /^\s+(?:was|were|went)\b/i;
const WENT_BY = /\b(?:forgot|missed|went(?! shopping)|had(?! to)|celebrated|spent|it was)\b[^.;!?]*$/i;
/** "In the show it's Omar's birthday." */
const IN_A_STORY = /(?<!\p{L})(?:in|on)\s+(?:the|this|that|an?|\p{L}+(?: night)?['’]s)\s+(?:\p{L}+\s+)?(?:show|movie|film|book|episode|game|play|story|novel|series|dream)\s*,?\s*$/iu;
/** "Told the waiter it's Omar's birthday." */
const PRETENDED = /(?<!\p{L})(?:pretend\p{L}*|jok(?:ed?|ing)|lied|claim(?:ed|ing)|(?:trick|fool)ed\s+\p{L}+|t(?:old|ell|elling)\s+(?:them|everyone|everybody|(?:the|an?|our)\s+\p{L}+))(?:\s+that)?\s*$/iu;
const LATE = /(?<!\p{L})(?:(?:i['’]?m|so|bit|little|days?)\s+(?:too\s+)?late|belated\p{L}*|in advance)(?!\p{L})/iu;
const NOT_YET = /\b(?:almost|nearly|soon|coming up|upcoming|around the corner|approaching|belated|early|missed)\b/i;
/** "When Dana's birthday is", "thought it was Dana's birthday", "would have been Grandpa's birthday". */
const WONDERING = /(?:\b(?:when(?:['’]?s)?|if|whether|which day|what day|thought|would(?:['’]ve)?)\s+(?:[\p{L}'’]+\s+){0,2}|\bnot\s+|n['’]t\s+)$/iu;
/** What may follow an age. "Dana turned 40 pages" is about something else. */
const AFTER_AGE = "(?=\\s*(?:$|[.,!?;:)(–—]|\\p{Extended_Pictographic}|(?i:years? old|yrs? old|yo|(?:an?|\\d+) (?:day|week)s? (?:from|before|after)|today|tonight|tomorrow|yesterday|this|last|next|on|in|and|but|so|while|with|which|over|already|now|again|lol|haha|at|during|because|since|when|before|after|the|we|she|he|they|i|how|can|where|for real|finally)(?!\\p{L})))";
const SHE_IS = `(?<!\\p{L})(?i:(?:she|he|they)(?:['’](?:s|re|ll be)| is| are| was| will be| would be)(?: turning)?|turn(?:s|ed|ing))\\s+(\\d{1,3})${AFTER_AGE}`;
const AGE_LATER = new RegExp(`^[^.!?;]{0,30}?${SHE_IS}`, "u");
const AGE_NEXT = new RegExp(`^[\\s,(–—-]*(?:(?i:and|so|when|then)\\s+)?${SHE_IS}(?i:\\s*(?:years? old|yrs? old|yo)(?!\\p{L}))?`, "u");
/** "Grandma's birthday is on Sunday, 91!" */
const AGE_ALONE = new RegExp(`^[\\s,(–—-]+(?:(?i:the big)\\s+(\\d{1,3})${AFTER_AGE}|(\\d{1,3})(?=\\s*!)|(1[3-9]|[2-9]\\d|1[01]\\d)(?=\\s*(?:[.,)]|$)))`, "u");
/** Somebody who asks does not know. "The 14th?" is as good as "the 14th, I think". */
const ASKS = /^\P{L}*(?:(?:so|and|but|wait|hey|hm+|ok(?:ay)?|oh)[\s,]+)*(?:(?:when|what|who|where|how)(?:['’]?s)?|whose|which|is|isn['’]?t|was|wasn['’]?t|are|do|does|did|didn['’]?t|has|have|should|shall|can|could|would|will|why|any(?:one|body)?)(?!\p{L})/iu;
/** "Leo said it was his birthday. It wasn't." */
const TAKEN_BACK = /^\P{L}*(?:(?:but|no|except)[\s,]+)*(?:(?:it|that)(?:\s+(?:is|was)(?:\s+not|n['’]?t)|['’]?s\s+not)(?:\s+(?:really|true|at all|actually|even))*|(?:just )?kidding|jk|not true)\P{L}*$/iu;
/** "Got everybody's birthdays so Grandma is October 4th Grandpa is February 2nd", said in one go. */
const EVERYBODYS = /(?<!\p{L})(?:every(?:body|one)['’]?s\s+(?:birthday|b-?day)|(?:birthday|b-?day)s)(?!\p{L})/iu;
const BABY = /(?<!\p{L})had\s+(?:the|her|his|their|a)\s+baby(?!\p{L})/iu;
const CALLED = new RegExp(`^[^\\n]{0,120}?(?<!\\p{L})(?i:call(?:ed|ing)|nam(?:ed|ing)|name(?:\\s+is|${APOS}s))\\s+(?:(?i:her|him|them|the baby)\\s+)?(${PART})`, "u");
/** "Born this morning" is that day, while a birthday "tonight" is a party. */
const THIS_MORNING = /^[\s,]*(?:(?:early|late|just)\s+)*(?:this (?:morning|afternoon|evening)|tonight|today)\b/i;
const isAge = (age: number) => age >= 1 && age <= 115;

/** How old they turn gives the year of a birthday without one. */
export function withAge(birthday: string, turning: Turning | null, day: string): string {
  if (!turning || birthday.length !== 5) return birthday;
  const [year, monthDay] = [Number(day.slice(0, 4)), day.slice(5)];
  const [last, next] = [birthday > monthDay ? year - 1 : year, birthday < monthDay ? year + 1 : year];
  const away = (one: number) => Math.abs(Date.parse(`${one}-${birthday === "02-29" ? "02-28" : birthday}`) - Date.parse(day));
  const on = turning.on === "last" || (turning.on === "nearest" && away(last) <= away(next)) ? last : next;
  return `${on - turning.age}-${birthday}`;
}

/** The birthday that a written date is. The year of the last party or the next one is no year of birth. Null when nobody alive was born then. */
function asBirthday(written: string, day: string, isBirth: boolean): string | null {
  if (written.length === 5) return written;
  const [now, year, monthDay] = [Number(day.slice(0, 4)), Number(written.slice(0, 4)), written.slice(5)];
  if (isBirth) return year >= 1900 && written <= day ? written : null;
  if (year === now || year === now - 1 || year === now + 1) return monthDay;
  // "6/2/37" is long ago.
  const its = year > now ? year - 100 : year;
  return its >= 1900 ? `${its}-${monthDay}` : null;
}

/** A birthday the way somebody answers when it is: "March 14", "yesterday", "the 14th of March, 1990". Null when that is no day. */
export function birthdayIn(answer: string, day: string): string | null {
  const told = inPlainWords(answer).words;
  const when = whenAt(told, { day, late: false });
  if (!when?.sure || !/^[\s.!]*$/.test(told.slice(when.to))) return null;
  return when.written ? asBirthday(when.written, day, true) : (when.days[0]?.slice(5) ?? null);
}

interface Found extends BirthdaySaid {
  /** Nothing in the note points to those days, it is only the day of the note. */
  byDefault: boolean;
}
type Say = Pick<When, "written" | "days" | "sure">;

/** Everything about one person as one, what is said outright first. */
function together(all: readonly Found[], day: string): BirthdaySaid {
  const turning = all.find((one) => one.turning)?.turning ?? null;
  const who = all[0]!.who;
  const born = [...new Set(all.flatMap((one) => (one.born === null ? [] : withAge(one.born, turning, day))))].sort((a, b) => b.length - a.length);
  const [first, ...others] = born;
  // "Dana's birthday is March 14" and, further on, "March 15": one of them is a slip.
  if (first && others.some((other) => other.slice(-5) !== first.slice(-5))) return { who, born: null, maybe: born, turning };
  if (first) return { who, born: others.some((other) => other.length === first.length) ? first.slice(-5) : first, maybe: [], turning };
  const its = all.find((one) => !one.byDefault && one.maybe.length > 0) ?? all.find((one) => !one.byDefault) ?? all.find((one) => one.turning) ?? all[0]!;
  return { who, born: null, maybe: its.maybe.map((one) => withAge(one, turning, day)), turning };
}

// ---------------------------------------------------------------------------
// What is left of the note
// ---------------------------------------------------------------------------

/** A stretch that says when a birthday is, and nothing else. `isAhead` when that is another day, still to come. */
interface Stretch {
  from: number;
  to: number;
  isAhead: boolean;
  /** Whose it is, in the words that are there. */
  name: string | null;
}
const BEHIND = /\b(?:last|ago|recently|earlier|the other)\b/i;
/** What may stand between somebody and their birthday: "Dana's 40th", "my own". */
const WHICH = "(?:(?:big|actual|official|real|whole|own|upcoming|next|last|early|belated|surprise|joint|half)\\s+)*";
/** Whose birthday it is, right before the word, where that is nobody by name: "my", "my boss's 40th", ", whose". */
const OWNED = new RegExp(`(?:\\s*,?\\s+whose\\s+|(?:(?:(?:my|our|your|the)\\s+)?[\\p{L}'’-]+['’]s|my|our|your|the)\\s+(?:\\d{1,3}(?:st|nd|rd|th)\\s+)?${WHICH}|)$`, "iu");
const lengthOf = (pattern: RegExp, text: string) => pattern.exec(text)?.[0].length ?? 0;
/** Where the words begin that say whose something is: "my friend Tess's", "the office dog's". `before` ends where a name begins, or with the whole of it when that is no name. */
function whoFrom(before: string, isName: boolean): number {
  if (isName) return before.length - lengthOf(CHAIN, before);
  const at = before.length - lengthOf(OWNED, before);
  return at - lengthOf(/['’]s\s/.test(before.slice(at)) ? OWNERS : CHAIN, before.slice(0, at));
}
/** "The cake for Mom's birthday tomorrow", "because it's Lena's birthday on Friday". */
const LEADS_TO = /(?:(?<!\p{L})(?:because|since|as|that)\s+)?(?:(?<!\p{L})(?:it['’]?s|it is|it was|this is|that['’]s)\s+(?:(?:also|actually|officially|finally|literally|already)\s+)*)?(?:(?<!\p{L})(?:for|before|until|till|by|to|on|after)\s+)?$/iu;
const OR = /^\s*,?\s*or\s+(?:maybe\s+)?/i;
/** "At seven at Kasama". */
const WHERE = /^(?:\s+(?:at|in)\s+[^.,;:!?()\n]+?(?=\s+(?:at|in|so|and|but|because|since|then|which|where|we|i|she|he|they)(?!\p{L})|\s*(?:[.,;:!?()\n]|$)))+/iu;
/** Words that lead to a birthday, or follow it, and say nothing of the day by themselves. */
const LEAD = new Set(
  "remember remembered remind reminder note self don't don’t dont forget do not fyi p s ps btw way also oh ok okay just found find learned learnt turns turned apparently i'm i’m im think guess pretty sure record future til next year every it's it’s is are lol haha omg wow yay finally right again too well already write wrote down noted must need always never got know now still here heard calendar all birthdays bdays".split(" "),
);
const saysNothing = (words: string) => [...words.toLowerCase().matchAll(/[\p{L}\p{N}](?:[\p{L}\p{N}'’]*[\p{L}\p{N}])?/gu)].every(([word]) => LEAD.has(word) || SMALL.has(word));

/** Stands where something was taken out. */
const CUT = "\u0000";
const DID = "came|told|said|called|phoned|rang|texted|wrote|visited|joined|met|brought|made|cooked|gave|showed|took|picked|dropped|stopped|stayed|helped|invited|had|was";
/** "Dana's birthday is May 4. She came over", and whoever reads the rest would not know who. */
const SHE_DID = new RegExp(`(${CUT}[^\\p{L}\\p{N}${CUT}]*(?:(?:and|but|so|then)\\s+)?)(?:she|he|they)(?=\\s+(?:(?:just|also|then|even|actually)\\s+)?(?:${DID})(?!\\p{L}))`, "iu");
/** "Leo turns five on Saturday and wants a kite." */
const AND_WANTS = new RegExp(`(${CUT}\\s*,?\\s*)(?:and|but)(?=\\s+(?:(?:just|also|then|still|now|really)\\s+)?(?:${DID}|wants?|wanted|hates?|hated|loves?|loved|likes?|liked|needs?|needed|asks|asked|gets|got|has|is|says|thinks|hopes|keeps|does|did|doesn['’]t|can['’]t|won['’]t)(?!\\p{L}))`, "iu");
const WITH_HER = new RegExp(`(${CUT}[^.!?\\n${CUT}]{0,80}?(?<!\\p{L})(?:with|met|saw|visited|called|phoned|texted)\\s+)(?:her|him|them)(?=\\s*(?:$|[.,;!?)\\n]|(?:today|tonight|earlier|yesterday|this|last|again|at|on|in|about|after|before|for|and|but)(?!\\p{L})))`, "iu");
const AT_THE_START = new RegExp(`^[^\\p{L}\\p{N}]*${CUT}[\\s,;:.!)–—-]*(?:(?:and|but|so|then|n|&)\\s+)?`, "iu");
const AT_THE_END = new RegExp(`(?:[\\s,;:(–—-]|(?<=\\s)(?:and|but|so|that|because|since|as|n|&)(?=\\s))+${CUT}(?=[^\\p{L}\\p{N}]*$)`, "iu");
/** "So and all the holidays too." */
const AND_AND = /(?<!\p{L})(?:(?:and|so|but)\s+)+(?=(?:and|so|but)(?!\p{L}))/giu;
const IN_BETWEEN = new RegExp(`\\(\\s*${CUT}\\s*\\)|\\s*([,;]?)\\s*${CUT}\\s*[,;]?`, "g");

/** A text without some stretches of it, nor the commas and the like that led to them. */
function without(text: string, stretches: readonly Stretch[]): string {
  let marked = "";
  let last = 0;
  for (const { from, to } of [...stretches].sort((a, b) => a.from - b.from)) {
    if (to <= last) continue;
    marked += `${text.slice(last, Math.max(from, last))}${CUT}`;
    last = to;
  }
  marked += text.slice(last);
  const [name, another] = new Set(stretches.map((stretch) => stretch.name));
  if (name && another === undefined) marked = marked.replace(SHE_DID, `$1${name}`).replace(AND_WANTS, `$1${name}`).replace(WITH_HER, `$1${name}`);
  const tidy = (sentence: string) => (sentence.includes(CUT) ? sentence.replace(AT_THE_START, "").replace(AT_THE_END, "").replace(IN_BETWEEN, "$1 ").replace(AND_AND, "").replace(/\s{2,}/g, " ").trim() : sentence);
  return marked
    .split(/\n+/)
    .map((line) => sentencesOf(line).map(tidy).filter((sentence) => !saysNothing(sentence)).join(" "))
    .filter(Boolean)
    .join("\n");
}

/** What a note says about birthdays, each person once. `decided` is what you answered when a name was asked about. */
export const birthdaysSaid = (text: string, moment: Moment, mine: readonly KnownThing[], decided: Readonly<Record<string, string>> = {}): BirthdaySaid[] => readBirthdays(text, moment, mine, decided).said;

/**
 * A note without what only says when somebody's birthday is, for whoever reads
 * what happened in it. `rest` still has what is about that very day: "It's Dana's
 * birthday, we all went bowling". `besides` has none of it.
 */
export function besidesBirthdays(text: string, day: string, people: readonly Pick<KnownThing, "name" | "aliases">[]): { rest: string; besides: string } {
  const mine = people.map(({ name, aliases }): KnownThing => ({ id: name, kind: "person", name, aliases, placeId: null, hint: null, located: false, medium: null }));
  const { rest, besides } = readBirthdays(text, { day, late: false }, mine, {});
  return { rest, besides };
}

function readBirthdays(text: string, moment: Moment, mine: readonly KnownThing[], decided: Readonly<Record<string, string>>): { said: BirthdaySaid[]; rest: string; besides: string } {
  const { day, late } = moment;
  const { one, known, whose, them, isOthers } = whoIsWho(mine, decided);
  const today = late ? [addDays(day, -1), day] : [day];
  const TODAY: Say = { written: null, days: today, sure: true };
  const NEVER: Say = { written: null, days: [], sure: false };

  const START = "(?<![\\p{L}\\p{N}'’])";
  const TAIL = `\\s+(?:(?<nth>\\d{1,3})(?:st|nd|rd|th)\\s+)?(?i:${WHICH})$`;
  const OWNER = new RegExp(`${START}(?:(?<other>${one})\\s+(?:and|&)\\s+)?(?:(?<name>${one})(?:${APOS}s|s${APOS}|${APOS})|(?<bare>${known})(?i:s)?(?:\\s*[:–—-])?)${TAIL}`, "u");
  const WHO = new RegExp(`${START}(?<name>${one})(?=\\s*,?\\s+(?i:whose)${TAIL})`, "u");
  const NOTED = new RegExp(`^\\s*[:–—-]?\\s*(?<name>${known})(?=[\\s,:(–—-])`, "u");
  const SMALL_LETTERS = new RegExp(`^\\P{L}*(?:(?<bare>${ENDS_IN_S})(?:${APOS}s?)?|(?!(?:his|its|this|parents|grandparents|twins|yes|plus|guess|miss|always|perhaps)\\s)(?<name>\\p{Ll}{2,}?)${APOS}?s)${TAIL}`, "u");
  const HAS = new RegExp(`${START}(?<name>${one})(?:${APOS}s got|\\s+(?i:has|had|celebrates|celebrated|is having|is celebrating))\\s+(?i:an?|his|her|their)${TAIL}`, "u");
  const GIVEN = new RegExp(`(?i:got|gave|bought|sent|made|baked|brought|ordered|wish(?:ed|ing)?|mailed|get|buy|make|send|bake|threw|throw(?:ing)?|owed?)\\s+(?<name>${one})\\s+(?i:an?|some|the|another|his|her|their)${TAIL}`, "u");
  const THEIRS = new RegExp(`${START}(?i:his|her|their|(?:he|she|they)(?:${APOS}s|\\s+(?:has|had|have|is having))\\s+(?:an?|his|her|their))${TAIL}`, "u");
  const HAPPY = /(?<!\p{L})happy\s+(?:(?<nth>\d{1,3})(?:st|nd|rd|th)\s+)?(?:(?:belated|early)\s+)?$/iu;
  const TO_WHOM = new RegExp(`^[\\s,!:]*(?i:to\\s+)?(?<name>${one})(?![\\p{L}\\p{N}])`, "u");
  const PARTY_FOR = new RegExp(`^(?:(?:\\s+[\\p{L}'’]+){1,3}?\\s+(?i:for|of)|[^.;!?\\n]{1,60}?\\s(?i:one\\s+for))\\s+(?<name>${one})(?![\\p{L}\\p{N}])`, "u");
  const AND_FOR = new RegExp(`^(?:\\s*,)?\\s+(?i:and|&|one)\\s+(?:(?i:(?:(?:and\\s+)?(?:one|another)\\s+)?for)\\s+)?(?<name>${one})(?!${APOS}|[\\p{L}\\p{N}])`, "u");
  const NEXT = new RegExp(`^(?:[\\s,;&.]|(?i:and|but|while|then)(?=\\s))*(?<name>${one})(?:${APOS}s|s${APOS}|${APOS})(?!\\s+(?i:birth|b-?day))`, "u");
  const SHE = `${START}(?<name>${one}|(?i:he|she|they))`;
  const TURNED = new RegExp(
    `${SHE}(?:\\s+(?i:just|finally|officially|also|both|already|actually))*(?:\\s+(?<verb>(?i:turned|turns|is turning|turning|will turn|will be|is going to be|is gonna be|is|was|hits?))|(?<short>${APOS}(?:s|ll)(?i:\\s+(?:turning|turn|be))?))\\s+(?i:the big\\s+)?(?<age>\\d{1,3})${AFTER_AGE}(?i:\\s*(?:years? old|yrs? old|yo)(?!\\p{L}))?`,
    "gu",
  );
  const BORN = new RegExp(`${SHE}(?:\\s*,?\\s+(?i:who))?\\s*,?\\s+(?i:(?:was|is|got)\\s+)?(?i:born)(?:\\s+(?i:at)\\s+[\\d:]+\\s*(?i:[ap]\\.?m(?!\\p{L})\\.?)?)?`, "gu");

  const BORN_TOO = new RegExp(`^\\s*,?\\s*(?i:and|&)\\s+(?<name>${one})\\s+(?=(?i:on)\\s)`, "u");

  const found: Found[] = [];
  /** While a sentence is read that ends with "?", nothing is said outright. */
  let isGuess = false;
  /** The sentence that is read just now, and what only says when birthdays are in it. */
  let now = "";
  let stretches: Stretch[] = [];
  /** `words` are the ones for the day. */
  function mark(from: number, to: number, when: (Say & Partial<When>) | null, words: string, name: string | null): void {
    const written = when?.written?.slice(-5);
    // "Dana's birthday, December 20", three days later, is likely about how that was.
    const isRecent = !when?.linked && [1, 2, 3, 4, 5, 6, 7].some((ago) => addDays(day, -ago).slice(5) === written);
    const isAhead = when !== null && !when.past && !BEHIND.test(words) && (written ? written !== day.slice(5) && !isRecent : when.days.every((one) => one > day));
    let end = to;
    for (let or = OR.exec(now.slice(end)); or; or = OR.exec(now.slice(end))) {
      const other = whenAt(now.slice(end + or[0].length), moment);
      if (!other) break;
      end += or[0].length + other.to;
    }
    end += (AGE_NEXT.exec(now.slice(end)) ?? AGE_ALONE.exec(now.slice(end)))?.[0].length ?? 0;
    if (isAhead) end += WHERE.exec(now.slice(end))?.[0].length ?? 0;
    stretches.push({ from: from - (LEADS_TO.exec(now.slice(0, from))?.[0].length ?? 0), to: end, isAhead, name });
  }
  /** Without a `when` it is about the day of the note, as far as anyone can tell. */
  function add(who: Whose | null, when: Say | null, { turning: age = null, isBirth = false }: { turning?: Turning | null; isBirth?: boolean } = {}): void {
    // The age of somebody else would put a wrong year on their page.
    const turning = who?.type === "known" && who.isGuess ? null : age;
    const written = when?.written ? asBirthday(when.written, day, isBirth) : null;
    if (!who || (when?.written && written === null)) return;
    const dated = (date: string) => (isBirth ? date : turning ? `${Number(date.slice(0, 4)) - turning.age}-${date.slice(5)}` : date.slice(5));
    const days = written === null ? (when ? when.days : today).map(dated) : [withAge(written, turning, day)];
    const born = when?.sure && !isGuess && days.length === 1 ? (days[0] ?? null) : null;
    found.push({ who, born, maybe: born === null ? days : [], turning, byDefault: when === null });
  }

  /** Something is done for a birthday, on a day that may be another one. */
  function hinted(ahead: string, after: string): Say | null {
    const past = WENT_BY.test(ahead);
    const when = whenIn(after, moment, past) ?? whenIn(ahead, moment, past);
    return when ? { ...when, sure: false } : NOT_YET.test(ahead) || NOT_YET.test(after) ? NEVER : null;
  }

  interface Tells {
    when: Say | null;
    on?: Turning["on"];
    to: number;
    /** Where all of that begins in what stands before, and ends in what follows, when it says nothing but when it is. */
    only?: Pick<Stretch, "from" | "to"> & { when: Say & Partial<When> };
  }
  /** When it is, by what stands around "Dana's birthday", and how far that goes. `has` is for "Dana has her birthday on Friday". Undefined when there is nothing to it. */
  function whenSaid(ahead: string, after: string, has: boolean): Tells | undefined {
    if (NOT_IT.test(after) || WONDERING.test(ahead) || FOR_ME.test(after)) return undefined;
    if (AROUND_IT.test(after)) return { when: NEVER, to: after.length };
    const hint = (): Tells => ({ when: hinted(ahead, after), to: after.length });
    const party = PARTY.exec(after)?.[0].length;
    if (party !== undefined) {
      // "Dana's birthday party is on Saturday."
      const its = whenAt(after.slice(party), moment);
      return { ...hint(), ...(its?.linked && !its.past ? { only: { from: ahead.length, to: party + its.to, when: its } } : {}) };
    }
    // "Dana's birthday this year is March 14", "Put Dana's birthday in my calendar: March 14".
    const itIs = /(?<!\p{L})(?:it['’]?s|it is|this is|that['’]s)(?:\s+(?:also|actually|officially|finally|literally))*\s*$/iu.exec(ahead);
    // "It was Dana's birthday on Saturday."
    const itWas = /(?<!\p{L})it was\s+$/iu.test(ahead);
    const skip = /^(?:\s+(?!(?:and|but|or)\b)[\p{L}'’]+){1,4}?\s+(?=(?:is|was|falls|fell)\s)|^[^.;!?:\d\n]{1,30}:\s*/iu.exec(after)?.[0].length ?? 0;
    for (const from of new Set([0, skip])) {
      const first = whenAt(after.slice(from), moment, itWas ? { linked: true, past: true } : {});
      if (!first) continue;
      const to = from + first.to;
      const [words, rest] = [after.slice(from, to), after.slice(to)];
      // "Dana's birthday on Saturday" can be the day of the party, and "on Saturday was fun" is the last one.
      const isLoose = !first.linked && !itIs && !has && BY_NAME.test(words) && !/\d/.test(words);
      const when = isLoose && (IT_WAS.test(rest) || WENT_BY.test(ahead)) ? (whenAt(after.slice(from), moment, { past: true }) ?? first) : first;
      const isOnly = when.linked || !CELEBRATE.test(ahead.slice(-50));
      // "It was Omar's birthday today at work" is that day all the same.
      const isParty = isLoose || (AT_A_PARTY.test(rest) && !((itIs || itWas) && when.days.includes(day)));
      const sure = when.sure && isOnly && !isParty && !DOUBT_BEFORE.test(ahead) && !DOUBT_AFTER.test(rest);
      return { when: { ...when, sure }, on: when.past ? "last" : when.linked ? "next" : "nearest", to, ...(isOnly ? { only: { from: ahead.length, to, when } } : {}) };
    }
    const prior = whenBefore(ahead, moment);
    if (prior) {
      const lead = ahead.slice(0, prior.from);
      // "Bowling on Saturday, Dana's birthday" can be the party as well.
      const isOnly = prior.linked || saysNothing(lead);
      return { when: { ...prior, sure: prior.sure && isOnly && !DOUBT_BEFORE.test(lead) }, on: prior.past ? "last" : "next", to: 0, ...(isOnly ? { only: { from: prior.from, to: 0, when: prior } } : {}) };
    }
    if (itIs) {
      const lead = ahead.slice(0, itIs.index);
      if (IN_A_STORY.test(lead)) return undefined;
      // "On Friday we all go bowling, it's Dana's birthday."
      const other = whenIn(ahead, moment);
      const when = other && !other.days.includes(day) ? { ...other, sure: false } : { ...TODAY, sure: !PRETENDED.test(lead) };
      return { when, to: 0, only: { from: itIs.index, to: 0, when } };
    }
    return hint();
  }

  /** "And Dad's is June 2", right after somebody's birthday. `at` is where that begins in the sentence. Says whether there was any. */
  function goOn(rest: string, at: number): boolean {
    const next = NEXT.exec(rest);
    const name = nameIn(next?.groups?.name);
    const from = next?.[0].length ?? 0;
    const when = name ? whenAt(rest.slice(from), moment) : null;
    const after = rest.slice(from + (when?.to ?? 0));
    if (!name || !when?.written || !when.sure || !/^\s*(?:$|[,.;!)&]|(?:and|but|so)\b)/i.test(after)) return false;
    mark(at, at + from + when.to, when, rest.slice(from, from + when.to), name);
    add(whose(name), when);
    goOn(after, at + from + when.to);
    return true;
  }

  /** "Bday dana 3/14", "Birthday: Dana, March 14". After "a cake for" it can be the party. Says whether it was one. */
  function noted(before: string, word: string, after: string): boolean {
    const its = lengthOf(OWNED, before) === 0 ? NOTED.exec(after) : null;
    const name = its?.groups?.name;
    const when = its && whenAt(after.slice(its[0].length), moment);
    if (!name || !when?.written) return false;
    const isOnly = saysNothing(before);
    if (isOnly) mark(before.length, before.length + word.length + its[0].length + when.to, { ...when, linked: true }, "", name);
    add(whose(name), { ...when, sure: when.sure && isOnly });
    return true;
  }

  /** What is said with the word. Says whether the sentence ends with somebody's birthday, so that the next may go on with another. */
  function birthdays(sentence: string, earlier: string): boolean {
    let goesOn = false;
    for (const { 0: word, index } of sentence.matchAll(BIRTHDAY)) {
      const [before, after] = [sentence.slice(0, index), sentence.slice(index + word.length)];
      const happy = HAPPY.exec(before);
      const given = GIVEN.exec(before);
      // "Leo, whose birthday is on Friday", but not "a boy named Leo, whose birthday".
      const who = happy ? null : WHO.exec(before);
      const its = happy ? TO_WHOM.exec(after) : (HAS.exec(before) ?? given ?? OWNER.exec(before) ?? SMALL_LETTERS.exec(before) ?? (who && !CALLED_SO.test(before.slice(0, who.index)) ? who : null));
      const theirs = happy || its ? null : THEIRS.exec(before);
      const party = happy || its || theirs || /\b(?:my|our|your|whose)\s+(?:\p{L}+\s+)?$/iu.test(before) ? null : PARTY_FOR.exec(after);
      const said = its?.groups?.name ?? its?.groups?.bare ?? party?.groups?.name;
      const name = nameIn(said);
      if (happy && /^[\s,!:]*(?:to\s+)?(?:me|us|myself)\b/i.test(after)) continue;
      if (!happy && !its && !theirs && !party && noted(before, word, after)) continue;
      const start = happy ? happy.index : its && its === who ? its.index + its[0].length : its ? its.index + its[0].indexOf(name ?? "") : (theirs?.index ?? (party ? before.length : before.search(OWNED)));
      const ahead = before.slice(0, start);
      const since = its === who && who ? start : its ? whoFrom(ahead, true) : theirs ? start - lengthOf(WHO_HAS, ahead) : party ? start : whoFrom(before, false);

      const tells: Tells | undefined = happy ? { when: wished(ahead, happy[0], its && after.slice(its[0].length)), to: 0 } : party || given ? { when: hinted(ahead, after), to: after.length } : whenSaid(ahead, after, /(?<!\p{L})ha(?:s|d|ve|ving)\s/iu.test((its ?? theirs)?.[0] ?? ""));
      // "Theo and Leo's birthday". In "called Mom and Dad's birthday is June 2" it is only his.
      const both = nameIn(its?.groups?.other);
      const other = both && tells?.when?.sure && /(?:^|[,;:]|\b(?:is|was|it['’]s|that))\s*$/i.test(before.slice(0, its?.index)) ? both : null;
      if (tells?.only) {
        const { only } = tells;
        const from = only.from < ahead.length ? only.from : other ? (its?.index ?? start) : since;
        mark(from, index + word.length + only.to, only.when, only.to > 0 ? after.slice(0, only.to) : sentence.slice(from, start), other ? null : name);
      }
      // Cat is somebody too, when the log knows her.
      const isNamed = name !== null && (!UNNAMED.has(name.toLowerCase()) || (/^\p{Lu}/u.test(name) && whose(name)?.type === "known"));
      if (!tells || (name ? !isNamed : said || !(theirs || happy))) continue;
      if (name && its && !happy && isFamily(name) && isOthers(ahead)) continue;
      const { when, on = "nearest", to } = tells;
      const age = Number((its ?? happy ?? theirs)?.groups?.nth ?? happy?.groups?.nth ?? 0);
      const rest = after.slice(to);
      // "Mom's first birthday without Dad" says nothing about her age.
      const isHers = isAge(age) && !(age === 1 && /^\s+(?:without|since|after|as|with|in|here|together|at|away)\b/i.test(after));
      const alone = when ? AGE_ALONE.exec(rest)?.slice(1).find(Boolean) : undefined;
      const later = Number(AGE_LATER.exec(rest)?.[1] ?? (when?.days.some((one) => Number(one.slice(8)) === Number(alone)) ? 0 : alone) ?? 0);
      const turning: Turning | null = isHers ? { age, on } : isAge(later) ? { age: later, on } : null;
      if (other) add(whose(other), when, { turning });
      add(name ? whose(name) : them(/^\p{L}+/u.exec(theirs?.[0] ?? "")?.[0] ?? "", ahead, earlier, !when?.sure), when, { turning });
      // "Birthday cards for Mom and Omar", "one for Mom and one for Omar".
      for (let more = party && AND_FOR.exec(after.slice(party[0].length)), from = party?.[0].length ?? 0; more; more = AND_FOR.exec(after.slice(from))) {
        const another = nameIn(more.groups?.name);
        if (another) add(whose(another), when);
        from += more[0].length;
      }
      goesOn = when?.sure === true && when.written !== null && (goOn(rest, index + word.length + to) || /^[\s.,!)]*$/.test(rest));
    }
    return goesOn;
  }

  /** "Happy birthday Dana" is said on the day. "Wished Dana a happy birthday" can have been a day late. `after` is what follows the name. */
  function wished(ahead: string, happy: string, after: string | null): Say | null {
    if (/belated|early/i.test(happy) || LATE.test(after ?? "")) return NEVER;
    const when = whenAt(after ?? "", moment);
    if (when && !when.days.includes(day)) return { ...when, sure: false };
    return after !== null && !/(?<!\p{L})(?:wish\p{L}*|say|said|sing\p{L}*|sang|sung|t(?:ell|old)|text(?:ed)?|call(?:ed)?)(?!\p{L})/iu.test(ahead) ? TODAY : null;
  }

  /** "Everybody's birthdays", and then who and when, as fast as somebody can talk. */
  function everybodys(sentence: string): void {
    const said = EVERYBODYS.exec(sentence);
    const at = said ? said.index + said[0].length : sentence.length;
    const rest = sentence.slice(at);
    for (const { 0: all, index, groups } of rest.matchAll(new RegExp(`${START}(?<name>${known})(?:${APOS}s|\\s+(?i:is|was))?(?=[\\s:=–—-])`, "gu"))) {
      const when = whenAt(rest.slice(index + all.length), moment);
      if (!when?.written || isOthers(rest.slice(0, index))) continue;
      mark(at + index, at + index + all.length + when.to, { ...when, linked: true }, "", groups?.name ?? null);
      add(whose(groups?.name ?? ""), when);
    }
  }

  /** "Dana turned 40", "Leo is 5 today". */
  function ages(sentence: string, earlier: string): void {
    for (const { 0: all, index, groups = {} } of sentence.matchAll(TURNED)) {
      const { name: said = "", verb = groups.short ?? "" } = groups;
      const isThem = /^(?:he|she|they)$/i.test(said);
      const name = isThem ? said : nameIn(said);
      const age = Number(groups.age);
      if (!name || !isAge(age)) continue;
      const start = index + said.length - name.length;
      const ahead = sentence.slice(0, start);
      const past = /turned|was/i.test(verb);
      const lead = ahead.replace(/\b(?:my|our)\s+(?:\p{L}+\s+){1,2}$/iu, "");
      const prior = whenBefore(lead, moment);
      const next = whenAt(sentence.slice(index + all.length), moment, { past });
      const when = next ?? (prior?.from === 0 ? prior : null);
      if (!/turn/i.test(verb) && !when?.written && !when?.days.length) continue;
      const who = isThem ? them(name, ahead, earlier, !when?.sure) : isFamily(name) && isOthers(ahead) ? null : whose(name);
      const to = index + all.length + (next?.to ?? 0);
      if ((who && who.type !== "new") || when) mark(next || !when ? whoFrom(ahead, !isFamily(name)) : 0, to, when, next ? sentence.slice(index + all.length, to) : "", isThem ? null : name);
      if (!who || (who.type === "new" && !(when?.sure && /turn/i.test(verb))) || (who.type === "known" && who.isGuess)) continue;
      add(who, when ?? (/turning|will|ll/i.test(verb) ? NEVER : null), { turning: { age, on: past ? "last" : "next" } });
    }
  }

  /** The day of a birth: "this morning", "on March 14, 1990", "8 years ago today". */
  function bornOn(words: string): Say | null {
    const ago = /^\P{L}*?(\d{1,3}) years ago\s+(?=(?:today|yesterday|this|on)\b)/iu.exec(words);
    const when = whenAt(words.slice(ago?.[0].length ?? 0), moment);
    const sure = when !== null && (when.sure || (!late && THIS_MORNING.test(words.slice(ago?.[0].length ?? 0))));
    if (!when || !ago) return when && { ...when, sure };
    const its = when.written ?? (when.days.length === 1 ? when.days[0] : undefined);
    return its ? { written: `${Number((its.length === 5 ? day : its).slice(0, 4)) - Number(ago[1])}-${its.slice(-5)}`, days: [], sure } : null;
  }

  /** "Dana was born on March 14, 1990", "Eight years ago today Leo was born". */
  function births(sentence: string, earlier: string): void {
    for (const { 0: all, index, groups = {} } of sentence.matchAll(BORN)) {
      const { name: said = "" } = groups;
      const isThem = /^(?:he|she|they)$/i.test(said);
      const name = isThem ? said : nameIn(said);
      const start = index + said.length - (name?.length ?? 0);
      const ahead = sentence.slice(0, start);
      const its = whenAt(sentence.slice(index + all.length), moment);
      const when = bornOn(sentence.slice(index + all.length)) ?? (/years ago/i.test(ahead) ? bornOn(ahead) : null);
      if (name && its && when?.written && Number(when.written.slice(0, 4)) < Number(day.slice(0, 4)) - 2) mark(whoFrom(ahead, !isFamily(name)), index + all.length + its.to, { ...when, linked: true }, "", isThem ? null : name);
      if (!name || /^(?:my|our)\s/i.test(name) || !when || (!when.written && when.days.length === 0)) continue;
      const who = isThem ? them(name, ahead, earlier, false) : isFamily(name) && isOthers(ahead) ? null : whose(name);
      // Somebody new in the log is new to the world, or somebody's sister, or else likely famous.
      if (who?.type === "new" && when.written && !(Number(when.written.slice(0, -6)) >= Number(day.slice(0, 4)) - 2) && !KINNED.test(ahead)) continue;
      add(who, when, { isBirth: true });
      // "Theo was born on April 25, 2019, and Mia on September 12, 2022."
      for (let from = index + all.length + (its?.to ?? 0), more = BORN_TOO.exec(sentence.slice(from)); more; more = BORN_TOO.exec(sentence.slice(from))) {
        const other = whenAt(sentence.slice(from + more[0].length), moment);
        if (!other?.written) break;
        const to = from + more[0].length + other.to;
        mark(from, to, { ...other, linked: true }, "", null);
        add(whose(nameIn(more.groups?.name) ?? ""), other, { isBirth: true });
        from = to;
      }
    }
  }

  const { words: told, at: places } = putFor(inPlainWords(text), JUBILEE, (all) => `${all} birthday`);
  /** What only says when birthdays are, by where that is in the text as it was written. */
  const out: Stretch[] = [];
  const takeOut = (from: number, to: number, its: Omit<Stretch, "from" | "to">) => out.push({ from: places[from] ?? 0, to: places[to] ?? text.length, ...its });

  const list = LISTED.exec(told);
  let reached = list ? list.index + list[0].length : 0;
  for (const piece of list ? (told.slice(reached).split(/\n\s*\n/)[0] ?? "").split(/\n|;|,(?!\s*(?:19|20)\d\d\b)|\s+and\s+/i) : []) {
    const from = told.indexOf(piece, reached);
    reached = from + piece.length;
    const its = takeDate(piece);
    const name = its?.rest.replace(/^[^\p{L}]+|(?:['’]s)?(?:\s+is)?[^\p{L}]*$/giu, "") ?? "";
    if (!its || !/^(?:\d{4}-)?\d{2}-\d{2}$/.test(its.date) || !/^\p{L}[\p{L}'’.-]*(?: \p{L}[\p{L}'’.-]*){0,2}$/u.test(name)) continue;
    add(whose(name), { written: its.date, days: [], sure: true });
    takeOut(from, reached, { isAhead: true, name });
  }

  // "Nora had the baby this morning, it's a girl and they're calling her Ida."
  const baby = BABY.exec(told);
  const cradle = told.slice(baby ? baby.index + baby[0].length : told.length);
  const calledSo = CALLED.exec(cradle)?.[1];
  if (calledSo) add(whose(calledSo), bornOn(cradle), { isBirth: true });

  /** Each with where it begins, and where the next does that is read as part of it. */
  const sentences: { words: string; starts: { at: number; from: number }[] }[] = [];
  reached = 0;
  for (const sentence of sentencesOf(told)) {
    const from = told.indexOf(sentence, reached);
    reached = from + sentence.length;
    const last = sentences.at(-1);
    const when = whenAt(sentence, moment);
    // "Dana's birthday is a Sunday next year. March 14."
    const isOnlyWhen = when?.written && /^[\s.,!)]*$/.test(sentence.slice(when.to)) && last && last.words.search(BIRTHDAY) >= 0 && !last.words.endsWith("?");
    if (isOnlyWhen) {
      const before = `${last.words.replace(/[\s.!…]+$/, "")}, `;
      last.starts.push({ at: before.length, from });
      last.words = before + sentence;
    } else sentences.push({ words: sentence, starts: [{ at: 0, from }] });
  }
  let earlier = "";
  let goesOn = false;
  let before = 0;
  for (const { words: sentence, starts } of sentences) {
    if (TAKEN_BACK.test(sentence)) found.length = before;
    before = found.length;
    isGuess = sentence.endsWith("?");
    now = sentence;
    stretches = [];
    if (!isGuess || !ASKS.test(sentence)) {
      const went: boolean = goesOn && goOn(sentence, 0);
      goesOn = birthdays(sentence, earlier) || went;
      everybodys(sentence);
      ages(sentence, earlier);
      births(sentence, earlier);
    }
    const inAll = (at: number) => {
      const start = starts.findLast((one) => one.at <= at) ?? { at: 0, from: 0 };
      return start.from + at - start.at;
    };
    for (const { from, to, ...its } of stretches) takeOut(inAll(from), inAll(to), its);
    earlier += `${sentence} `;
  }

  const key = ({ who }: Found) => (who.type === "known" ? who.thing.id : (who.name?.toLowerCase() ?? JSON.stringify(who)));
  const ahead = out.filter(({ isAhead }) => isAhead);
  return {
    said: [...Map.groupBy(found, key).values()].map((all) => together(all, day)),
    rest: ahead.length > 0 ? without(text, ahead) : text,
    besides: out.length > 0 ? without(text, out) : text,
  };
}
