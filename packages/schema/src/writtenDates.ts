import { isDay, lastOfMonth, parsePartialDate, type Span } from "./dates.ts";

/**
 * Dates the way people write them in notes: "May 12, 2019", "5/12/19", "12 May",
 * "May 2019". Numbers are read the American way, the month first, unless that
 * makes no date.
 */

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
const DAY = "(\\d{1,2})(?:st|nd|rd|th)?";
const YEAR = "((?:18|19|20)\\d{2}|['’]\\d{2})";

/** A date in a text. Without a year it is "05-12". */
export interface WrittenDate {
  date: string;
  /** Where in the text it is. */
  from: number;
  to: number;
}

const two = (value: string | number) => String(value).padStart(2, "0");
const inFull = (year: string) => {
  const digits = year.replace(/\D/g, "");
  return digits.length === 4 ? digits : `${Number(digits) > 50 ? 19 : 20}${digits}`;
};
const monthOf = (word: string) => two(MONTHS.indexOf(word.slice(0, 3).toLowerCase()) + 1);
/** The month first, unless there is no such month. */
const inOrder = (a: string, b: string): [month: string, day: string] => (Number(a) > 12 && Number(b) <= 12 ? [two(b), two(a)] : [two(a), two(b)]);

type Parts = [year: string | null, month: string | null, day: string | null];
const FORMS: [RegExp, (found: string[]) => Parts][] = [
  [/(?<![\d/.-])((?:18|19|20)\d{2})[-/.](\d{1,2})[-/.](\d{1,2})(?![\d/-])/, ([year = "", month = "", day = ""]) => [year, two(month), two(day)]],
  [/(?<![\d/.-])(\d{1,2})[/.-](\d{1,2})[/.-]((?:18|19|20)?\d{2})(?![\d/-])/, ([a = "", b = "", year = ""]) => [inFull(year), ...inOrder(a, b)]],
  [new RegExp(`\\b${MONTH}\\s+${DAY},?\\s+${YEAR}\\b`, "i"), ([month = "", day = "", year = ""]) => [inFull(year), monthOf(month), two(day)]],
  [new RegExp(`\\b${DAY}(?:\\s+of)?\\s+${MONTH},?\\s+${YEAR}\\b`, "i"), ([day = "", month = "", year = ""]) => [inFull(year), monthOf(month), two(day)]],
  [/(?<![\d/.-])((?:18|19|20)\d{2})-(\d{2})(?![\d/-])/, ([year = "", month = ""]) => [year, month, null]],
  [/(?<![\d/.-])(\d{1,2})\/((?:18|19|20)\d{2})(?![\d/-])/, ([month = "", year = ""]) => [year, two(month), null]],
  [new RegExp(`\\b${MONTH},?\\s+${YEAR}\\b`, "i"), ([month = "", year = ""]) => [inFull(year), monthOf(month), null]],
  [new RegExp(`\\b${MONTH}\\s+${DAY}\\b(?!\\s*[/%])`, "i"), ([month = "", day = ""]) => [null, monthOf(month), two(day)]],
  [new RegExp(`\\b${DAY}(?:\\s+of)?\\s+${MONTH}\\b`, "i"), ([day = "", month = ""]) => [null, monthOf(month), two(day)]],
  [/(?<![\d/.-])(\d{1,2})\/(\d{1,2})(?![\d/-])/, ([a = "", b = ""]) => [null, ...inOrder(a, b)]],
  [/(?<![\d/.$-])((?:18|19|20)\d{2})(?![\d/-])/, ([year = ""]) => [year, null, null]],
];

/** Reads one form of a date in a text, wherever it is. */
function readForm([pattern, read]: (typeof FORMS)[number], text: string, year: string | null): WrittenDate | null {
  const found = pattern.exec(text);
  if (!found) return null;
  const [its, month, day] = read(found.slice(1));
  const full = its ?? year;
  // A leap year, for a day whose year nobody wrote down.
  if (parsePartialDate([full ?? "2024", month, day].filter(Boolean).join("-")) === null) return null;
  return { date: [full, month, day].filter(Boolean).join("-"), from: found.index, to: found.index + found[0].length };
}

/** The first date in a text, the most exact way it can be read. One with no year gets `year`, if that is given. */
function find(text: string, year: string | null): WrittenDate | null {
  for (const form of FORMS) {
    const found = readForm(form, text, year);
    if (found) return found;
  }
  return null;
}

/** The date right at the start of a text, and where it ends. */
export function dateFirst(text: string): WrittenDate | null {
  for (const form of FORMS) {
    const found = readForm(form, text, null);
    if (found?.from === 0) return found;
  }
  return null;
}

/** The date in a text, if it says at least the year: "2019-05-12", "2019-05" or "2019". */
export function dateIn(text: string): WrittenDate | null {
  const found = find(text, null);
  if (!found) return null;
  return /^\d{4}/.test(found.date) ? found : dateIn(text.slice(found.to));
}

/**
 * Takes the date out of a text. A day without its year is of the year in `when`,
 * and without that it stays as it is, "05-12", which is enough for a birthday.
 * What `notThis` finds is no date, however much it looks like one: "4/5" can be a rating.
 */
export function takeDate(text: string, when: string | null = null, notThis?: RegExp): { date: string; rest: string } | null {
  const found = find(notThis ? text.replace(notThis, (its) => "x".repeat(its.length)) : text, when?.slice(0, 4) ?? null);
  if (!found) return null;
  const rest = `${text.slice(0, found.from).replace(/[\s(,:–—-]+(?:on|in|born)?\s*$/i, "")} ${text.slice(found.to).replace(/^[\s),:–—-]+/, "")}`;
  return { date: found.date, rest: rest.replace(/^\s*(?:on|in|born)\s*$/i, "").replace(/\s+/g, " ").trim() };
}

const TO = "\\s*(?:-|–|—|to|&|through|thru)\\s*";
/** A few days in one, by the first of them: "May 12-15, 2019", "4/5-4/7". */
const SPANS: RegExp[] = [
  new RegExp(`^${MONTH}\\s+${DAY}${TO}(?:${MONTH}\\s+)?${DAY}(?:,?\\s+${YEAR})?(?![\\d/])`, "i"),
  new RegExp(`^(\\d{1,2})/(\\d{1,2})(?:/((?:19|20)?\\d{2}))?${TO}\\d{1,2}/\\d{1,2}(?:/((?:19|20)?\\d{2}))?(?![\\d/])`),
];
/** Times of the year that are as good as a date: "Summer 2017", "Christmas 2018". */
const SEASON = /^(?:(?:early|mid|late)[- ])?(?:spring|summer|fall|autumn|winter)(?: of)? ((?:19|20)\d{2})\b|^(?:early|mid|late)[- ]((?:19|20)\d{2})\b/i;
const HOLIDAYS: [RegExp, string][] = [
  [/^(?:christmas|xmas|nye|new year['’]?s eve|hanukkah)(?: (?:eve|day))?,? ((?:19|20)\d{2})\b/i, "12"],
  [/^thanksgiving(?: day)?,? ((?:19|20)\d{2})\b/i, "11"],
  [/^halloween,? ((?:19|20)\d{2})\b/i, "10"],
  [/^valentine['’]?s(?: day)?,? ((?:19|20)\d{2})\b/i, "02"],
  [/^memorial day,? ((?:19|20)\d{2})\b/i, "05"],
  [/^labor day,? ((?:19|20)\d{2})\b/i, "09"],
];

/**
 * The date a text starts with. `loose` says that it is more or less than one day,
 * "May 12-15, 2019" or "Summer 2017", so its words belong to what is said.
 */
function dateAtStart(text: string): (WrittenDate & { loose: boolean }) | null {
  const loosely = (date: string, length: number) => (parsePartialDate(/^\d{2}-/.test(date) ? `2024-${date}` : date) === null ? null : { date, from: 0, to: length, loose: true });
  const [months, slashes] = [SPANS[0]?.exec(text), SPANS[1]?.exec(text)];
  if (months?.[1] && months[2]) return loosely([months[5] ? inFull(months[5]) : null, monthOf(months[1]), two(months[2])].filter(Boolean).join("-"), months[0].length);
  if (slashes?.[1] && slashes[2]) {
    const year = slashes[3] ?? slashes[4];
    return loosely([year ? inFull(year) : null, ...inOrder(slashes[1], slashes[2])].filter(Boolean).join("-"), slashes[0].length);
  }
  const season = SEASON.exec(text);
  if (season) return loosely(season[1] ?? season[2] ?? "", season[0].length);
  for (const [holiday, month] of HOLIDAYS) {
    const found = holiday.exec(text);
    if (found) return loosely(`${found[1]}-${month}`, found[0].length);
  }
  const exact = dateFirst(text);
  return exact && { ...exact, loose: false };
}

const MONTH_ALONE = new RegExp(`^(?:(early|mid|late)[- ])?${MONTH}(?=\\s*(?:[:–—-]|$))`, "i");
/** The month a text starts with, where that says no more: "Jan: started at the new job". */
export function monthAtStart(text: string): { month: string; rest: string } | null {
  const found = MONTH_ALONE.exec(text);
  if (!found?.[2]) return null;
  const rest = text.slice(found[0].length).replace(/^[\s:–—-]+/, "");
  return { month: monthOf(found[2]), rest: found[1] && rest ? text : rest };
}

/** The day of the month a text starts with, where the month stands above it: "3rd: dinner with Sam". */
export function dayAtStart(text: string): { day: string; rest: string } | null {
  const found = /^(\d{1,2})(?:st|nd|rd|th)\b/i.exec(text) ?? /^(\d{1,2})(?=\s*[:–—]|\s+-)/.exec(text);
  if (!found?.[1] || Number(found[1]) < 1 || Number(found[1]) > 31) return null;
  return { day: two(found[1]), rest: text.slice(found[0].length).replace(AFTER_DATE, "").trim() };
}

/** The date a text ends with, in brackets or not: "Saw Hamilton w/ Dana, Oct 2019". Without a year it is "10-12", which in numbers may as well be a score. */
export function dateAtEnd(text: string): { date: string; before: string; numbers: boolean } | null {
  const bare = text.replace(/[\s)\].]+$/, "");
  for (const form of FORMS) {
    // The last one of its form is the one at the end.
    for (let from = 0; from < bare.length; ) {
      const found = readForm(form, bare.slice(from), null);
      if (!found) break;
      if (from + found.to === bare.length) {
        const ahead = bare.slice(0, from + found.from);
        // "Watched 1917", "Heat (1995)": a year alone is a date only behind a comma, a dash or "in".
        if (found.date.length === 4 && !/(?:[,–—]|\s-|\bin)\s*$/i.test(ahead)) break;
        return { date: found.date, before: ahead.replace(/[\s([,:–—-]+(?:on|in|back in)?\s*$/i, "").trim(), numbers: !/\p{L}/u.test(bare.slice(from + found.from)) };
      }
      from += Math.max(found.to, 1);
    }
  }
  return null;
}

const DAY_OF_THE_WEEK = "(?:mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?|sun)(?:day)?";
const WEEKDAY_FIRST = new RegExp(`^${DAY_OF_THE_WEEK}\\.?,?\\s+(?=\\S)`, "i");
/** What stands between a date and what is said about it, "(Sunday)" and "—" among it. */
const AFTER_DATE = new RegExp(`^\\s*[)\\]]?(?:\\s*[,(–—-]?\\s*${DAY_OF_THE_WEEK}\\b\\.?\\)?)?\\s*(?:[-–—:|•,.]+\\s*|\\s+|$)`, "i");

/** A line that starts with a date, "Sat 5/11/19 7pm: dinner at Avec", taken apart. */
export interface Lead {
  date: string;
  rest: string;
  loose: boolean;
  /** A dash, a colon or the like stands between the two. */
  apart: boolean;
}

export function leadOf(text: string): Lead | null {
  const bare = text.replace(/^[([]\s*/, "").replace(WEEKDAY_FIRST, "");
  const found = dateAtStart(bare);
  if (!found) return null;
  const after = bare.slice(found.to);
  const cut = AFTER_DATE.exec(after)?.[0];
  if (cut === undefined) return null;
  return { date: found.date, rest: found.loose ? text : after.slice(cut.length).trim(), loose: found.loose, apart: /[-–—:|•]/.test(cut) };
}

/** Whether the numbers in a text put the day before the month: "15/04" can be nothing else. The text comes back the American way round. */
export function monthFirst(text: string): string {
  const days = /(?<![\d/.-])(\d{1,2})([/.-])(\d{1,2})(?=[/.-](?:19|20)?\d{2}(?![\d/])|(?![\d/.-]))/g;
  const pairs = [...text.matchAll(days)].map(([, a, , b]) => [Number(a), Number(b)] as const);
  const turned = pairs.some(([a, b]) => a > 12 && a <= 31 && b >= 1 && b <= 12) && !pairs.some(([a, b]) => b > 12 && b <= 31 && a >= 1 && a <= 12);
  return turned ? text.replace(days, (all, a: string, by: string, b: string) => (Number(a) <= 31 && Number(b) >= 1 && Number(b) <= 12 ? `${b}${by}${a}` : all)) : text;
}

/** One end of some days, with what it leaves for the other end to say: "14" in "Nov 3 to 14, 2018". */
interface End {
  year: string | null;
  month: string | null;
  day: string | null;
}

const DAY_ALONE = new RegExp(`^(?:the\\s+)?${DAY}(?:,?\\s+${YEAR})?$`, "i");
const ONLY_MONTH = new RegExp(`^${MONTH}$`, "i");

function readEnd(text: string): End | null {
  const bare = text.trim().replace(WEEKDAY_FIRST, "");
  const [, day, itsYear] = DAY_ALONE.exec(bare) ?? [];
  if (day) return { year: itsYear ? inFull(itsYear) : null, month: null, day: two(day) };
  const [, month] = ONLY_MONTH.exec(bare) ?? [];
  if (month) return { year: null, month: monthOf(month), day: null };
  const read = takeDate(bare);
  if (read?.rest !== "") return null;
  const parts = read.date.split("-");
  const [year = null, itsMonth = null, itsDay = null] = parts[0]?.length === 4 ? parts : [null, ...parts];
  return { year, month: itsMonth, day: itsDay };
}

/** Whether one end is later in the year than the other. A month alone goes on until its last day. */
const isLater = (one: End, other: End) => `${one.month ?? "00"}${one.day ?? "00"}` > `${other.month ?? "12"}${other.day ?? "99"}`;

function spanOf(first: End, last: End, today: string): Span | null {
  const start = { ...first, month: first.month ?? (first.day ? last.month : null) };
  const end = { ...last, month: last.month ?? (last.day ? start.month : null) };
  if ((start.day && !start.month) || (end.day && !end.month)) return null;
  // "Dec 28 to Jan 4" ends in the year after the one it starts in. "Nov 14 to 3" does not.
  const over = first.month && last.month && isLater(start, end) ? 1 : 0;
  const inYears = (from: number, to: number): Span | null => {
    const its = {
      from: `${from}-${start.month ?? "01"}-${start.day ?? "01"}`,
      to: end.day ? `${to}-${end.month}-${end.day}` : lastOfMonth(`${to}-${end.month ?? "12"}`),
    };
    return isDay(its.from) && isDay(its.to) && its.from <= its.to ? its : null;
  };
  if (start.year || end.year) return inYears(Number(start.year ?? Number(end.year) - over), Number(end.year ?? Number(start.year) + over));
  // The last time they began. A February 29 can be some years ago.
  for (let year = Number(today.slice(0, 4)), tries = 0; tries < 9; year--, tries++) {
    const its = inYears(year, year + over);
    if (its && its.from <= today) return its;
  }
  return null;
}

/** What can stand between the two ends. A dash can also be part of a date, so each is tried. */
const BETWEEN = /\s*(?:\b(?:to|until|till|through|thru)\b|[-–—])\s*/gi;

/**
 * The days that were typed, by the first and the last of them: "Nov 3 to 14, 2018",
 * "Dec 28 to Jan 4, 2019", one day, or all of "November 2018" or "2018". Without a
 * year it is the last time they began. Null when it is anything else.
 */
export function readSpan(text: string, today: string): Span | null {
  const between = /^\s*between\s+/i.test(text);
  const typed = text.replace(/^\s*(?:from|between)\s+/i, "").replace(between ? /\s+and\s+/i : /$^/, " to ").trim();
  const whole = readEnd(typed);
  if (whole) return spanOf(whole, whole, today);
  for (const { index, 0: { length } } of typed.matchAll(BETWEEN)) {
    const [first, last] = [readEnd(typed.slice(0, index)), readEnd(typed.slice(index + length))];
    if (first && last) return spanOf(first, last, today);
  }
  return null;
}
