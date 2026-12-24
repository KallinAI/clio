import { addDays, dayInWords, daysBetween, isDay, monthName } from "./dates.ts";
import { type HolidayDTO, lastTimeInWords } from "./holidays.ts";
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
  return { date, away: daysBetween(today, date), turns: turns > 0 ? turns : null };
}

/** Whose birthday is at most so many days away, the nearest first. */
export const comingBirthdays = (people: readonly BirthdayDTO[], today: string, within: number): ComingBirthday[] =>
  people
    .flatMap((person) => {
      const next = nextBirthday(person.birthday, today);
      return next && next.away <= within ? [{ ...person, ...next }] : [];
    })
    .sort((a, b) => a.away - b.away || a.name.localeCompare(b.name));

/** So many days before a birthday or a holiday the phone says that it is coming. */
const AHEAD = 7;

/** Something for the phone to say about birthdays and holidays, and on which day. */
export interface ComingReminder {
  on: string;
  title: string;
  body: string;
  /** Whose page a tap opens. Null when it is about several people, or none. */
  personId: string | null;
  /** The day a tap opens: the last time this holiday came around. Null when it is about anything else too. */
  day: string | null;
}

type Due = ComingBirthday & { on: string; today: boolean };

/** What is said when it is the only one that day. */
function byItself({ name, date, turns, today }: Due): { title: string; body: string } {
  const more = today ? (turns === null ? "" : `Turning ${turns}. `) : `${turns === null ? "" : `Turning ${turns} on `}${dayInWords(date)}. `;
  return { title: today ? `Today is ${name}'s birthday` : `${name}'s birthday is in a week`, body: `${more}Tap to open their page.` };
}

const amongOthers = ({ name, date, turns, today }: Due) =>
  `${turns === null ? `${name}'s birthday is` : `${name} turns ${turns}`} ${today ? "today" : `in a week, on ${dayInWords(date)}`}.`;

/**
 * What the phone says between two days, both included: a week before a
 * birthday, and on the day itself, and a week before a holiday that the log has
 * something of. That is one thing a day at most, however many there are.
 * Android puts several into a bundle, and a tap on that opens nobody's page.
 */
export function comingReminders(people: readonly BirthdayDTO[], holidays: readonly HolidayDTO[], from: string, to: string): ComingReminder[] {
  const isWithin = ({ on }: { on: string }) => on >= from && on <= to;
  const due = people
    .flatMap((person): Due[] => {
      const next = nextBirthday(person.birthday, from);
      if (!next) return [];
      return [
        { ...person, ...next, on: addDays(next.date, -AHEAD), today: false },
        { ...person, ...next, on: next.date, today: true },
      ];
    })
    .filter(isWithin)
    .sort((a, b) => Number(b.today) - Number(a.today) || a.name.localeCompare(b.name));
  const ahead = holidays.map((holiday) => ({ ...holiday, on: addDays(holiday.date, -AHEAD) })).filter(isWithin);
  return [...new Set([...due, ...ahead].map(({ on }) => on))].sort().map((on): ComingReminder => {
    const [births, days] = [due.filter((one) => one.on === on), ahead.filter((one) => one.on === on)];
    const [person, holiday] = [births[0], days[0]];
    if (person && births.length + days.length === 1) return { on, ...byItself(person), personId: person.id, day: null };
    if (holiday && births.length + days.length === 1) {
      return { on, title: `${holiday.name} is in a week`, body: `${dayInWords(holiday.date)}. ${lastTimeInWords(holiday)}`, personId: null, day: holiday.last.date };
    }
    const names = births.map(({ name }) => name);
    const title = days.length === 0 ? `Birthdays: ${listed(names)}` : `Coming up: ${listed([...names.map((name) => `${name}'s birthday`), ...days.map(({ name }) => name)])}`;
    return { on, title, body: [...births.map(amongOthers), ...days.map(({ name, date }) => `${name} is in a week, on ${dayInWords(date)}.`)].join("\n"), personId: null, day: null };
  });
}
