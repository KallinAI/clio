import { addDays, lastOfMonth } from "./dates.ts";

/** A holiday in one year. */
export interface Holiday {
  name: string;
  /** The day it is called after. */
  date: string;
  /** The first and the last day of it: Christmas begins on the 24th, and New Year's Eve is over in the morning. */
  from: string;
  to: string;
}

/** A holiday that is coming, with what the log has of the last one. */
export interface HolidayDTO extends Holiday {
  last: {
    /** Of the holiday. New Year's Eve of 2025 may have its only entry in 2026. */
    year: number;
    /** The day in the log to look at. */
    date: string;
    /** What a few of its entries are called, and how many there are besides. */
    said: string[];
    more: number;
  };
}

const two = (value: number) => String(value).padStart(2, "0");
const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();
const [SUNDAY, MONDAY, THURSDAY] = [0, 1, 4];

/** The second Sunday of May is `the(2, SUNDAY, 5)`. */
const the = (which: number, day: number, month: number) => (year: number) => {
  const first = `${year}-${two(month)}-01`;
  return addDays(first, ((day - weekday(first) + 7) % 7) + (which - 1) * 7);
};
const lastMonday = (month: number) => (year: number) => {
  const end = lastOfMonth(`${year}-${two(month)}`);
  return addDays(end, -((weekday(end) - MONDAY + 7) % 7));
};
const always = (monthDay: string) => (year: number) => `${year}-${monthDay}`;

/** The Sunday after the first full moon of spring, by the rule of the calendar we use. */
function easter(year: number): string {
  const [golden, century] = [year % 19, Math.floor(year / 100)];
  const leap = Math.floor(century / 4);
  const epact = (19 * golden + century - leap - Math.floor((century - Math.floor((century + 8) / 25) + 1) / 3) + 15) % 30;
  const [quarter, rest] = [Math.floor((year % 100) / 4), year % 4];
  const toSunday = (32 + 2 * (century % 4) + 2 * quarter - epact - rest) % 7;
  const late = Math.floor((golden + 11 * epact + 22 * toSunday) / 451);
  const all = epact + toSunday - 7 * late + 114;
  return `${year}-${two(Math.floor(all / 31))}-${two((all % 31) + 1)}`;
}

/** The ones that people in the United States do something on, in the order they come, and how many days before and after the day itself belong to it. */
const HOLIDAYS: readonly { name: string; on: (year: number) => string; before?: number; after?: number }[] = [
  { name: "Valentine's Day", on: always("02-14") },
  { name: "St. Patrick's Day", on: always("03-17") },
  { name: "Easter", on: easter },
  { name: "Mother's Day", on: the(2, SUNDAY, 5) },
  { name: "Memorial Day", on: lastMonday(5), before: 2 },
  { name: "Father's Day", on: the(3, SUNDAY, 6) },
  { name: "Fourth of July", on: always("07-04") },
  { name: "Labor Day", on: the(1, MONDAY, 9), before: 2 },
  { name: "Halloween", on: always("10-31") },
  { name: "Thanksgiving", on: the(4, THURSDAY, 11) },
  { name: "Christmas", on: always("12-25"), before: 1 },
  { name: "New Year's Eve", on: always("12-31"), after: 1 },
];

/** All of them in one year, in the order they come. */
export const holidaysIn = (year: number): Holiday[] =>
  HOLIDAYS.map(({ name, on, before = 0, after = 0 }) => {
    const date = on(year);
    return { name, date, from: addDays(date, -before), to: addDays(date, after) };
  });

/** Those at most so many days away, the nearest first. Today counts. */
export function comingHolidays(today: string, within: number): Holiday[] {
  const [year, until] = [Number(today.slice(0, 4)), addDays(today, within)];
  return [...holidaysIn(year), ...holidaysIn(year + 1)].filter(({ date }) => date >= today && date <= until);
}

/** "Last year: Dinner at Grandma's · 2 more", or "In 2019: …". */
export const lastTimeInWords = ({ date, last }: Pick<HolidayDTO, "date" | "last">): string =>
  `${last.year === Number(date.slice(0, 4)) - 1 ? "Last year" : `In ${last.year}`}: ${[...last.said, ...(last.more > 0 ? [`${last.more} more`] : [])].join(" · ")}`;
