import { addDays, isDay, monthName, weekdayOf } from "./dates.ts";
import { listed } from "./names.ts";

/** Someone in the log whose birthday is known. */
export interface BirthdayDTO {
  id: string;
  name: string;
  /** "MM-DD", or "YYYY-MM-DD" when the year is known too. */
  birthday: string;
}

/** "March 14", or "March 14, 1950". */
export function birthdayInWords(birthday: string): string {
  const [month = "", day = ""] = birthday.slice(-5).split("-");
  return `${monthName(month)} ${Number(day)}${birthday.length === 10 ? `, ${birthday.slice(0, 4)}` : ""}`;
}

/** The next time it is somebody's birthday. */
export interface NextBirthday {
  date: string;
  /** How many days until then. 0 is today. */
  away: number;
  /** How old they turn. Null when nobody knows the year. */
  turns: number | null;
}

export type ComingBirthday = BirthdayDTO & NextBirthday;

const A_DAY = 86_400_000;

/**
 * From today on, and today counts. Whoever was born on a February 29 has it on
 * the 28th in other years. Null for a day that is on no calendar.
 */
export function nextBirthday(birthday: string, today: string): NextBirthday | null {
  const monthDay = birthday.slice(-5);
  // Any day there is can be found in a leap year.
  if (!isDay(`2024-${monthDay}`)) return null;
  const year = Number(today.slice(0, 4));
  const inYear = (one: number) => (isDay(`${one}-${monthDay}`) ? `${one}-${monthDay}` : `${one}-02-28`);
  const date = inYear(year) >= today ? inYear(year) : inYear(year + 1);
  const turns = birthday.length === 10 ? Number(date.slice(0, 4)) - Number(birthday.slice(0, 4)) : 0;
  return { date, away: Math.round((Date.parse(date) - Date.parse(today)) / A_DAY), turns: turns > 0 ? turns : null };
}

/** Whose birthday is at most so many days away, the nearest first. */
export const comingBirthdays = (people: readonly BirthdayDTO[], today: string, within: number): ComingBirthday[] =>
  people
    .flatMap((person) => {
      const next = nextBirthday(person.birthday, today);
      return next && next.away <= within ? [{ ...person, ...next }] : [];
    })
    .sort((a, b) => a.away - b.away || a.name.localeCompare(b.name));

/** So many days before a birthday the phone says that it is coming. */
const AHEAD = 7;

/** Something for the phone to say about birthdays, and on which day. */
export interface BirthdayReminder {
  on: string;
  title: string;
  body: string;
  /** Whose page a tap opens. Null when it is about several people. */
  personId: string | null;
}

type Due = ComingBirthday & { on: string; today: boolean };

function inWords(date: string): string {
  const [, month, day] = date.split("-");
  return `${weekdayOf(date)}, ${monthName(month)} ${Number(day)}`;
}

/** What is said when it is the only one that day. */
function byItself({ name, date, turns, today }: Due): { title: string; body: string } {
  const more = today ? (turns === null ? "" : `Turning ${turns}. `) : `${turns === null ? "" : `Turning ${turns} on `}${inWords(date)}. `;
  return { title: today ? `Today is ${name}'s birthday` : `${name}'s birthday is in a week`, body: `${more}Tap to open their page.` };
}

const amongOthers = ({ name, date, turns, today }: Due) =>
  `${turns === null ? `${name}'s birthday is` : `${name} turns ${turns}`} ${today ? "today" : `in a week, on ${inWords(date)}`}.`;

/**
 * What the phone says between two days, both included: a week before a
 * birthday, and on the day itself. That is one thing a day at most, however
 * many birthdays there are. Android puts several into a bundle, and a tap on
 * that opens nobody's page.
 */
export function birthdayReminders(people: readonly BirthdayDTO[], from: string, to: string): BirthdayReminder[] {
  const due = people
    .flatMap((person): Due[] => {
      const next = nextBirthday(person.birthday, from);
      if (!next) return [];
      return [
        { ...person, ...next, on: addDays(next.date, -AHEAD), today: false },
        { ...person, ...next, on: next.date, today: true },
      ];
    })
    .filter(({ on }) => on >= from && on <= to)
    .sort((a, b) => a.on.localeCompare(b.on) || Number(b.today) - Number(a.today) || a.name.localeCompare(b.name));
  return [...new Set(due.map(({ on }) => on))].flatMap((on): BirthdayReminder[] => {
    const [first, ...others] = due.filter((one) => one.on === on);
    if (!first) return [];
    if (others.length === 0) return [{ on, ...byItself(first), personId: first.id }];
    const all = [first, ...others];
    return [{ on, title: `Birthdays: ${listed(all.map(({ name }) => name))}`, body: all.map(amongOthers).join("\n"), personId: null }];
  });
}
