import type { AnswerDTO, AskedReading, Deed, Progress, Reaction, WorkMedium } from "@clio/schema";
import { eitherOf, formatDate, formatDay, listed, plural } from "./format";

/** Putting an answer about the log into words. */

/** Reads as a question. Some films do too ("When Harry Met Sally"), so the search still runs next to it. */
export const looksLikeQuestion = (text: string) =>
  /\?\s*$/.test(text) || /^\s*(who|what|whats|which|when|whens|where|wheres|how|did|do|does|have|has|had|was|were|am|is|are|show me|list)\b\S*\s+\S+\s+\S+/i.test(text);

/** How long ago something was, as closely as its date is known: "3 days ago", "last month", "7 years ago". */
export function ago(date: string, today: string): string {
  const [year = 0, month, day] = date.split("-").map(Number);
  const [thisYear = 0, thisMonth = 1, thisDay = 1] = today.split("-").map(Number);
  const back = (count: number, unit: string) => `${plural(count, unit, `${unit}s`)} ago`;
  if (day !== undefined) {
    const days = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 86_400_000);
    if (days <= 0) return "today";
    if (days === 1) return "yesterday";
    if (days < 14) return back(days, "day");
    if (days < 60) return back(Math.floor(days / 7), "week");
  }
  if (month === undefined) return thisYear <= year ? "this year" : thisYear === year + 1 ? "last year" : back(thisYear - year, "year");
  const months = (thisYear - year) * 12 + thisMonth - month - (day !== undefined && day > thisDay ? 1 : 0);
  if (months <= 0) return "this month";
  if (months === 1 && day === undefined) return "last month";
  return months < 24 ? back(months, "month") : back(Math.floor(months / 12), "year");
}

/** "Sunday, December 20, 2026", or only the month or year when that is all there is. */
const inFull = (date: string) => (date.length === 10 ? formatDay(date) : formatDate(date));

const WORKS: Record<WorkMedium, [one: string, many: string]> = {
  movie: ["movie", "movies"],
  tv: ["show", "shows"],
  book: ["book", "books"],
  album: ["album", "albums"],
  song: ["song", "songs"],
  podcast: ["podcast", "podcasts"],
  game: ["game", "games"],
  other: ["thing", "things"],
};
const WORKS_BY_DEED: Partial<Record<Deed, [one: string, many: string]>> = {
  watched: ["film or show", "films and shows"],
  read: ["book", "books"],
  played: ["game", "games"],
  listened: ["thing you listened to", "things you listened to"],
};

/** What the answer is made of, counted: "2 people", "12 movies". */
function counted(count: number, { show, workMedium, did }: AnswerDTO["asked"]): string {
  const [one, many] = {
    entries: ["entry", "entries"] as const,
    people: ["person", "people"] as const,
    places: ["place", "places"] as const,
    dishes: did === "ate" ? (["dish", "dishes"] as const) : did === "drank" ? (["drink", "drinks"] as const) : (["dish or drink", "dishes and drinks"] as const),
    works: workMedium ? WORKS[workMedium] : (WORKS_BY_DEED[did] ?? (["book, film or show", "books, films and shows"] as const)),
  }[show];
  return plural(count, one, many);
}

const NONE_WRITTEN: Record<AskedReading["show"], string> = {
  entries: "Nothing in your log fits that",
  people: "It doesn't say who was there",
  places: "It doesn't say where that was",
  dishes: "It doesn't say what you had",
  works: "It doesn't say what it was",
};

const HOW: Record<Reaction, string> = { loved: "You loved it", liked: "You liked it", fine: "It was fine", disliked: "You didn't like it" };

/** The answer in a few words, with a line under it. */
export function headline({ inShort, asked, total, thingTotal }: AnswerDTO, today: string): { over?: string; answer: string; under?: string } {
  const over = asked.want === "first" ? "First time" : "Last time";
  switch (inShort.type) {
    case "nothing":
      return { answer: NONE_WRITTEN.entries, under: "Try it in other words, or search for a name." };
    case "when":
      return { over, answer: inFull(inShort.date), under: ago(inShort.date, today) };
    case "which":
      return { over, answer: listed(inShort.things.map((thing) => thing.name)), under: `${inFull(inShort.date)}, ${ago(inShort.date, today)}` };
    case "count":
      return { answer: asked.show === "entries" ? plural(inShort.count, "time", "times") : counted(inShort.count, asked) };
    case "how":
      return { answer: inShort.reaction ? HOW[inShort.reaction] : "You didn't say how you liked it" };
    case "found": {
      const unknown = asked.names.filter((name) => name.things.length === 0).map((name) => `“${name.name}”`);
      if (unknown.length > 0) return { answer: `Nothing in your log is called ${eitherOf(unknown)}`, under: `But ${total === 1 ? "one entry has" : `${total} entries have`} the words in it.` };
      if (asked.show === "entries") return { answer: counted(total, asked) };
      return thingTotal > 0 ? { answer: counted(thingTotal, asked) } : { answer: NONE_WRITTEN[asked.show], under: "These entries fit the rest of the question." };
    }
  }
}

const DEEDS: Record<Deed, string | null> = {
  saw: "seen in person",
  talked: "talked to",
  called: "called",
  video_called: "video calls",
  messaged: "messages",
  had: "eaten or drunk",
  ate: "eaten",
  drank: "drunk",
  watched: "watched",
  read: "read",
  listened: "listened to",
  played: "played",
  went: "been there",
  anything: null,
};
const REACTIONS: Record<Reaction, string> = { loved: "loved it", liked: "liked it", fine: "found it fine", disliked: "didn't like it" };
const PROGRESS: Record<Progress, string> = { started: "started", continued: "went on with", finished: "finished", abandoned: "gave up on" };

/** How the question was understood, so that a wrong reading shows: "seen in person · Grandma Jo · since Oct 1, 2026". */
export function lookedFor({ did, names, workMedium, reaction, progress, from, to, words }: AnswerDTO["asked"]): string {
  const called = names.map(({ name, things }) => (things.length === 0 || things.length > 3 ? `“${name}”` : eitherOf(things.map((thing) => thing.name))));
  const when = !from ? (to ? `until ${formatDate(to)}` : null) : !to ? `since ${formatDate(from)}` : from === to ? formatDate(from) : `${formatDate(from)} to ${formatDate(to)}`;
  const parts = [
    workMedium ? WORKS[workMedium][1] : null,
    DEEDS[did],
    ...called,
    ...words.map((word) => `“${word}”`),
    progress ? PROGRESS[progress] : null,
    reaction ? REACTIONS[reaction] : null,
    when,
  ].filter((part) => part !== null);
  return parts.length > 0 ? `Looked for: ${parts.join(" · ")}` : "Looked at everything in your log";
}
