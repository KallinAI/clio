import { parsePartialDate } from "./dates.ts";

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

/** The first date in a text, the most exact way it can be read. One with no year gets `year`, if that is given. */
function find(text: string, year: string | null): WrittenDate | null {
  for (const [pattern, read] of FORMS) {
    const found = pattern.exec(text);
    if (!found) continue;
    const [its, month, day] = read(found.slice(1));
    const from = found.index;
    const to = from + found[0].length;
    const full = its ?? year;
    // A leap year, for a day whose year nobody wrote down.
    if (parsePartialDate([full ?? "2024", month, day].filter(Boolean).join("-")) === null) continue;
    return { date: [full, month, day].filter(Boolean).join("-"), from, to };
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
