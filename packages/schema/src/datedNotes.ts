import { headingName, inSmallLetters, isHeading, isSentence, NOT_FOR_THE_LOG, type Row, rowsOf, sortIn, useIn, withoutMarks } from "./pastedLines.ts";
import { dateAtEnd, dateIn, dayAtStart, leadOf, monthAtStart, monthFirst } from "./writtenDates.ts";

/**
 * Finds the parts of a pasted note that say when something happened: a line
 * that starts or ends with its date, a day with its date above it, a year with
 * what happened in it. Rules find where each part starts and ends, and what it
 * says is read by a model, one part at a time. Whatever has no date is left for
 * the lists (see pasted.ts).
 */

export interface DatedNote {
  /** Its line in the text, counted from 1. */
  line: number;
  /** As exactly as the note says: "2019-05-12", "2019-05" or "2019". Without a year anywhere it is "05-12" or "05". */
  date: string;
  /** Its year was not written with it, and is the one that fits the dates around it. */
  guessed: boolean;
  /** What it says, in its own words, without the date in front or behind. */
  text: string;
  /** The title it is under: "Japan trip 2018". */
  under: string | null;
}

/** How people start to say what they did. */
const HAPPENED =
  /^(?:(?:i|we)\s+)?(?:just\s+|finally\s+|quick\s+|late\s+|early\s+|first\s+|last\s+)?(?:saw|met|went|had|ate|drank|got|took|made|played|watched|read|finished|started|visited|called|talked|texted|hung|moved|flew|drove|left|arrived|landed|stayed|hiked|cooked|celebrated|ran into|caught|tried|listened|bought|quit|graduated|back|home|dinner|lunch|brunch|breakfast|supper|coffee|drinks|party|birthday|trip|hike|concert|wedding|funeral|visit|date|call|movie|game night|surgery|appointment)\b/i;
const WITH_SOMEONE = /(?:^|\s)(?:w\/|with|and i|&)\s*\S/i;
const wordsIn = (text: string) => text.match(/[\p{L}\p{N}]+/gu)?.length ?? 0;
/** Whether it tells of something that happened, rather than being only a name or a title. */
const tells = (text: string) =>
  text.split(/[.!?;,]\s+|\s[-–—]\s/).some((part) => HAPPENED.test(part)) || WITH_SOMEONE.test(text) || isSentence(text) || wordsIn(text) >= 8 || (wordsIn(text) >= 4 && inSmallLetters(text) >= 0.5);

const hasDay = (date: string) => /\d{2}-\d{2}$/.test(date) && date.length !== 7;
const hasYear = (date: string) => /^\d{4}/.test(date);

interface Piece extends DatedNote {
  indent: number;
  bullet: boolean;
  /** Its date stands above it, so everything up to the next one is part of it. */
  whole: boolean;
  /** Its year is the one in the title it is under. */
  titled: boolean;
}

export function splitDated(written: string): { dated: DatedNote[]; rest: string } {
  const text = monthFirst(written);
  const rows = rowsOf(text).map((row) => ({ ...row, text: withoutMarks(row.text) }));
  const leads = rows.map((row) => leadOf(row.text));
  const ends = rows.map((row) => dateAtEnd(row.text));
  /** Among lines that say what happened, "Grandma's 80th birthday - June 2, 2018" does so too. */
  const endsTell = ends.filter((end) => end && tells(end.before)).length * 2 >= ends.filter(Boolean).length;
  /** "10/12" is a day where every line ends like that. Scores are all out of the same number. */
  const inNumbers = ends.flatMap((end) => (end?.numbers && !hasYear(end.date) ? [end.date.slice(-2)] : []));
  const endInDays = inNumbers.length >= 3 && inNumbers.length * 2 > rows.length && new Set(inNumbers).size > 1;
  const pieces: Piece[] = [];
  const taken = new Set<number>();
  /** "2019", "2019-05" or only "05": what the heading above says of everything under it. */
  let period: string | null = null;
  let under: string | null = null;
  let open: Piece | null = null;
  /** The list this is in, and whether things on it are done, so that a date is no surprise. */
  let list: { did: boolean } | null = null;

  /** The lines that follow, up to the next empty one, or the next few where each has an empty one before it. */
  const block = (at: number): Row[] => {
    const end = rows.findIndex((row, index) => index > at + 1 && row.gap);
    return rows.slice(at + 1, end < 0 ? undefined : end === at + 2 ? at + 6 : end);
  };
  const saysWhen = (at: number, told: string) => {
    const lead = leads[at];
    // In a list of films seen, a day in front is no surprise.
    if (lead) return lead.rest === "" || tells(lead.rest) || (!list && lead.date.length !== 4);
    return monthAtStart(told) !== null || dayAtStart(told) !== null || tells(told);
  };

  /** A heading of a list, unless what is under it are days: "Dinners 2019". */
  function listAt(at: number): { did: boolean } | null {
    const row = rows[at];
    const lead = leads[at];
    // "2023 books" may be one, "5/12/19 dinner at Joe's" is none.
    if (!row || !isHeading(rows, at) || (lead && (lead.rest === "" || lead.date.length !== 4)) || hasDay(ends[at]?.date ?? "")) return null;
    const name = headingName(row.text);
    const sort = sortIn(name);
    const use = useIn(name, sort);
    if (NOT_FOR_THE_LOG.test(name)) return { did: false };
    if ((!sort && !use) || (use === null && WITH_SOMEONE.test(name)) || tells(dateAtEnd(name)?.before ?? "")) return null;
    // Inside the story of a day, "Dinner:" is no list.
    if (open?.whole && !(row.gap && use)) return null;
    const its = block(at).map((_, index) => at + 1 + index);
    const dated = its.filter((index) => leads[index]);
    if (use !== "todo" && dated.length * 2 > its.length && dated.filter((index) => tells(leads[index]?.rest ?? "")).length * 2 >= dated.length) return null;
    return { did: use === "did" || use === "log" };
  }

  function start(row: Row, date: string, says: string, whole = false): void {
    const isShort = !hasYear(date) && period !== null && hasYear(period);
    const full = isShort && period ? `${period.slice(0, 4)}-${date}` : date;
    open = { line: row.line, date: full, guessed: false, text: says, under, indent: row.indent, bullet: row.bullet, whole, titled: isShort && under !== null };
    pieces.push(open);
    taken.add(row.line);
    if (period && hasYear(period) && hasYear(date) && date.slice(0, 4) !== period.slice(0, 4)) period = null;
  }

  rows.forEach((row, at) => {
    const lead = leads[at];
    const next = rows[at + 1];
    const isOnlyDate = lead !== null && lead !== undefined && lead.rest === "" && !lead.loose;

    // "May 12, 2019" above what happened that day.
    if (isOnlyDate && hasDay(lead.date) && (!row.bullet || (next && next.indent > row.indent))) {
      list = null;
      start(row, lead.date, "", true);
      return;
    }
    // "2019" above what happened that year, "May" above what happened in it.
    const month = lead ? null : monthAtStart(row.text);
    const its = month && (period && hasYear(period) ? `${period.slice(0, 4)}-${month.month}` : month.month);
    const above = isOnlyDate ? lead.date : month?.rest === "" ? its : null;
    if (above && !row.bullet && (!list || row.gap) && next && block(at).some((_, index) => saysWhen(at + 1 + index, rows[at + 1 + index]?.text ?? ""))) {
      list = null;
      open = null;
      period = above;
      taken.add(row.line);
      return;
    }

    const isList = listAt(at);
    if (isList) {
      [list, open, period, under] = [isList, null, null, null];
      return;
    }
    // "Japan trip 2018" above its days.
    const opens = !lead && !row.bullet && (row.level > 0 || at === 0 || row.gap) && row.text.split(/\s+/).length <= 8 && !/[.!?]$/.test(row.text) && leads[at + 1];
    if (opens && (row.level > 0 || dateIn(row.text) || /['’]\d{2}$/.test(row.text) || (!open?.whole && !tells(row.text)))) {
      list = null;
      open = null;
      under = headingName(row.text);
      period = dateIn(row.text)?.date.slice(0, 7) ?? /['’](\d{2})$/.exec(row.text)?.[0].replace(/^./, "20") ?? null;
      taken.add(row.line);
      return;
    }

    // "5/12/19 - dinner with Sam"
    const isYear = lead?.date.length === 4;
    const leaves = !list || ((row.gap || !list.did) && lead !== null && lead !== undefined && !isYear && tells(lead.rest));
    if (lead && !isOnlyDate && leaves && (!isYear || lead.loose || (lead.apart && tells(lead.rest)))) {
      list = null;
      start(row, lead.date, lead.rest);
      return;
    }
    if (month && its && !list && (period || tells(month.rest))) {
      start(row, its, month.rest);
      return;
    }
    // "3rd: dinner with Sam", under its month.
    const nth = !lead && !list && period && period.length !== 4 ? dayAtStart(row.text) : null;
    if (nth?.rest) {
      start(row, `${period}-${nth.day}`, nth.rest);
      return;
    }

    if (open && !list) {
      const goesOn = open.whole || row.indent > open.indent || (!row.bullet && !ends[at] && (!row.gap || isSentence(row.text) || wordsIn(row.text) >= 8));
      if (goesOn) {
        open.text += `${open.text === "" ? "" : row.gap ? "\n\n" : "\n"}${row.text}`;
        taken.add(row.line);
        return;
      }
    }
    if (list) return;

    // "Saw Hamilton with Dana, Oct 2019"
    const end = ends[at];
    if (end?.before && (endsTell || tells(end.before)) && (hasYear(end.date) || (end.numbers ? endInDays : tells(end.before)))) {
      start(row, end.date, end.before);
      return;
    }
    if (period) {
      start(row, period, row.text);
      return;
    }
    open = null;
  });

  const dated = pieces.filter((piece) => piece.text.trim() !== "");
  // A list of names with days is birthdays, whatever it is called.
  if (dated.length > 0 && dated.every((piece) => !hasYear(piece.date) && !tells(piece.text) && wordsIn(piece.text) <= 3)) return { dated: [], rest: written };
  goOver(dated);
  giveYears(dated);
  return {
    dated: dated.map(({ line, date, guessed, text: says, under: title }) => ({ line, date, guessed, text: says.trim(), under: title })),
    rest: written.split(/\r?\n/).map((line, index) => (taken.has(index + 1) ? "" : line)).join("\n"),
  };
}

// ---------------------------------------------------------------------------
// Days without their year
// ---------------------------------------------------------------------------

/** A month of slack, because notes are not always written down in their order. */
const SLACK = 31;
const dayNumber = (date: string) => Date.parse(`${date.padEnd(10, "-01").replace(/^(\d{4})-01-01-01$/, "$1-01-01")}T00:00:00Z`) / 86_400_000;
/** How far it is from one day of a year to another, the short way round. */
function apart(from: string, to: string): number {
  const days = dayNumber(`2024-${to}`) - dayNumber(`2024-${from}`);
  return days > 183 ? days - 366 : days < -183 ? days + 366 : days;
}

/** "Winter trip 2018" goes on into January 2019, unless the newest stands on top. */
function goOver(pieces: readonly Piece[]): void {
  for (const title of new Set(pieces.filter(({ titled }) => titled).map(({ under }) => under))) {
    const its = pieces.filter((piece) => piece.titled && piece.under === title && hasDay(piece.date));
    const isDown = its.length > 2 && its.every((piece, at) => at === 0 || piece.date <= (its[at - 1]?.date ?? ""));
    if (isDown) continue;
    let years = 0;
    let last = "";
    for (const piece of its) {
      const month = piece.date.slice(5, 7);
      if (last >= "10" && month <= "03") years++;
      last = month;
      if (years === 0) continue;
      piece.date = `${Number(piece.date.slice(0, 4)) + years}${piece.date.slice(4)}`;
      piece.guessed = true;
    }
  }
}

/** Days that have no year anywhere, once you said which one the first of them is in. */
export function inYear(dated: readonly DatedNote[], year: number): DatedNote[] {
  const pieces = dated.map((piece) => ({ ...piece }));
  const [first] = pieces;
  if (first && !hasYear(first.date)) first.date = `${year}-${first.date}`;
  giveYears(pieces);
  return pieces;
}

/** Gives days without a year the one that fits the dated ones around them, going by whether the newest stands on top. */
function giveYears(pieces: DatedNote[]): void {
  const first = pieces.findIndex(({ date }) => hasYear(date));
  if (first < 0) return;
  const steps = (dates: string[], step: (a: string, b: string) => number) => dates.slice(1).reduce((sum, date, at) => sum + Math.sign(step(dates[at] ?? date, date)), 0);
  const byYears = steps(pieces.filter(({ date }) => hasYear(date)).map(({ date }) => date), (a, b) => dayNumber(b) - dayNumber(a));
  const byDays = steps(pieces.filter(({ date }) => hasDay(date)).map(({ date }) => date.slice(-5)), apart);
  const up = (byYears || byDays) >= 0;

  function give(piece: DatedNote, beside: DatedNote, later: boolean) {
    const year = Number(beside.date.slice(0, 4));
    const its = [year - 1, year, year + 1].map((one) => `${one}-${piece.date}`);
    const from = dayNumber(beside.date);
    const fits = later ? its.find((date) => dayNumber(date) >= from - SLACK) : its.findLast((date) => dayNumber(date) <= from + SLACK);
    piece.date = fits ?? `${year}-${piece.date}`;
    piece.guessed = true;
  }
  pieces.forEach((piece, at) => {
    const beside = pieces[at - 1];
    if (at > first && beside && !hasYear(piece.date)) give(piece, beside, up);
  });
  for (let at = first - 1; at >= 0; at--) {
    const [piece, beside] = [pieces[at], pieces[at + 1]];
    if (piece && beside) give(piece, beside, !up);
  }
}
