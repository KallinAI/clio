import { z } from "zod";

/** How exactly a date is known. "2014" is a year, "2014-06" a month, "2014-06-21" a day. */
export const DATE_PRECISIONS = ["day", "month", "year"] as const;
export type DatePrecision = (typeof DATE_PRECISIONS)[number];
export const datePrecision = z.enum(DATE_PRECISIONS);

export interface PartialDate {
  /** Full ISO date. For month and year precision this is the first day of the period. */
  date: string;
  precision: DatePrecision;
}

const PARTIAL_DATE_RE = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/;

export function parsePartialDate(input: string): PartialDate | null {
  const m = PARTIAL_DATE_RE.exec(input);
  if (!m) return null;
  const y = m[1];
  const mo = m[2];
  const d = m[3];
  if (y === undefined) return null;
  const year = Number(y);
  if (year < 1000) return null;
  if (mo === undefined) return { date: `${y}-01-01`, precision: "year" };
  const month = Number(mo);
  if (month < 1 || month > 12) return null;
  if (d === undefined) return { date: `${y}-${mo}-01`, precision: "month" };
  const day = Number(d);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day < 1 || day > daysInMonth) return null;
  return { date: `${y}-${mo}-${d}`, precision: "day" };
}

/** Inverse of parsePartialDate: never shows more precision than is known. */
export function formatPartialDate(date: string, precision: DatePrecision): string {
  if (precision === "year") return date.slice(0, 4);
  if (precision === "month") return date.slice(0, 7);
  return date.slice(0, 10);
}

const HOW_WRITTEN = "Expected YYYY, YYYY-MM or YYYY-MM-DD";
export const partialDate = z.string().refine((s) => parsePartialDate(s) !== null, { message: HOW_WRITTEN });

/**
 * An entry can also be about something you did without knowing when: a book you
 * read years ago. It has no day at all then, and comes last wherever things go
 * by date. It still counts as done.
 */
export const ENTRY_PRECISIONS = [...DATE_PRECISIONS, "unknown"] as const;
export type EntryPrecision = (typeof ENTRY_PRECISIONS)[number];

/** Stands in the place of a date nobody knows. */
export const UNKNOWN_DATE = "unknown";

/** When an entry was, the way it is kept. */
export type EntryDay = { day: string; datePrecision: DatePrecision } | { day: null; datePrecision: "unknown" };

export function parseEntryDate(input: string): EntryDay | null {
  if (input === UNKNOWN_DATE) return { day: null, datePrecision: "unknown" };
  const known = parsePartialDate(input);
  return known && { day: known.date, datePrecision: known.precision };
}

/** Inverse of parseEntryDate. */
export function formatEntryDate(day: string | null, precision: EntryPrecision): string {
  return day === null || precision === "unknown" ? UNKNOWN_DATE : formatPartialDate(day, precision);
}

export const entryDate = z.string().refine((s) => parseEntryDate(s) !== null, { message: `${HOW_WRITTEN}, or "${UNKNOWN_DATE}"` });

export const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
export const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;

/** True for a full date such as "2026-12-21" that exists on the calendar. */
export function isDay(input: string): boolean {
  return parsePartialDate(input)?.precision === "day";
}

/**
 * The calendar date at a moment, in a timezone, as YYYY-MM-DD. This is the day
 * it was where you were, which is what a day in the log means. A timezone name
 * nobody recognizes falls back to UTC rather than failing.
 */
export function localDay(instant: Date, timezone: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(instant);
    const part = (type: string) => parts.find((p) => p.type === type)?.value;
    const year = part("year");
    const month = part("month");
    const day = part("day");
    if (year && month && day) return `${year.padStart(4, "0")}-${month}-${day}`;
  } catch {
    // Unknown timezone name.
  }
  return instant.toISOString().slice(0, 10);
}

/** A day lasts until you are asleep, not until midnight: up to this hour the next morning. */
const DAY_ENDS_HOUR = 4;

/** Whether a day is over where you are. */
export const dayIsOver = (day: string, timezone: string, now: Date): boolean => localDay(new Date(now.getTime() - DAY_ENDS_HOUR * 3_600_000), timezone) > day;

/** The date a number of days after (or, with a negative number, before) a full date. */
export function addDays(day: string, count: number): string {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, (date ?? 1) + count)).toISOString().slice(0, 10);
}
