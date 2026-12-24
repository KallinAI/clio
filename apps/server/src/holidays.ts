import { addDays, comingHolidays, type EntryDTO, firstWords, type HolidayDTO, holidaysIn, type Span } from "@forget-me-not/schema";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { Db } from "./db/client.ts";
import { entries } from "./db/schema.ts";
import { inShort } from "./import/said.ts";
import { hydrateEntries } from "./queries.ts";

/** In days. The phone plans its reminders three months ahead, each a week before the holiday. */
export const HOLIDAYS_AHEAD = 100;
/** Further back than this the last one is not looked for. */
const YEARS_BACK = 40;
/** So many of the things you did are named. The rest is counted. */
const MOST_SAID = 2;

function daysOf({ from, to }: Span): string[] {
  const days: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  return days;
}
const calledIn = (name: string, year: number) => holidaysIn(year).filter((holiday) => holiday.name === name);

const isHoliday = ({ tags }: EntryDTO) => tags.some((tag) => tag.toLowerCase() === "holiday");
/** A book finished on Thanksgiving, with nobody and nowhere, is not what anybody means by the last one. */
const isOnlyAWork = (entry: EntryDTO) => !isHoliday(entry) && entry.links.length > 0 && entry.links.every(({ thing }) => thing.kind === "work");
const company = ({ links }: EntryDTO) => links.filter(({ role }) => role === "with").length;
const called = ({ title, body, links }: EntryDTO) =>
  title ?? (body ? firstWords(body.replace(/\s+/g, " ").trim()) : null) ?? inShort(links.map(({ role, thing }) => ({ role, name: thing.name }))) ?? "An entry without words";

/**
 * The holidays of the next days, each with what the log has of the last one,
 * however long ago that was. One that it has nothing about is left out.
 */
export async function lastHolidays(db: Db, ownerId: string, today: string, within: number): Promise<HolidayDTO[]> {
  const coming = comingHolidays(today, within).map((holiday) => {
    const year = Number(holiday.date.slice(0, 4));
    return { holiday, before: Array.from({ length: YEARS_BACK }, (_, back) => calledIn(holiday.name, year - 1 - back)).flat() };
  });
  const days = coming.flatMap(({ before }) => before.flatMap(daysOf));
  if (days.length === 0) return [];
  const rows = await db
    .select()
    .from(entries)
    .where(and(eq(entries.ownerId, ownerId), eq(entries.status, "confirmed"), eq(entries.datePrecision, "day"), inArray(entries.day, days)))
    .orderBy(asc(entries.day), asc(entries.createdAt), asc(entries.id));
  const known = (await hydrateEntries(db, ownerId, rows)).filter((entry) => !isOnlyAWork(entry));
  return coming.flatMap(({ holiday, before }): HolidayDTO[] => {
    for (const one of before) {
      const its = known.filter(({ date }) => date >= one.from && date <= one.to);
      if (its.length === 0) continue;
      // What says most about it comes first, and otherwise it stays in the order of the day.
      const told = [...its].sort((a, b) => Number(isHoliday(b)) - Number(isHoliday(a)) || company(b) - company(a));
      const date = its.some((entry) => entry.date === one.date) ? one.date : (told[0]?.date ?? one.date);
      return [{ ...holiday, last: { year: Number(one.date.slice(0, 4)), date, said: told.slice(0, MOST_SAID).map(called), more: Math.max(0, told.length - MOST_SAID) } }];
    }
    return [];
  });
}
