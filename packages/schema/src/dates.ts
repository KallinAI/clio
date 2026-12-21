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

export const partialDate = z
  .string()
  .refine((s) => parsePartialDate(s) !== null, { message: "Expected YYYY, YYYY-MM or YYYY-MM-DD" });
