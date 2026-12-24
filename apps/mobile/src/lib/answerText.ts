import { type AnswerDTO, type AskedReading, type Deed, type EntryDTO, type FoundOnList, type FromLists, type FromTag, type PlaceData, type Progress, type Reaction, taggedLine, UNKNOWN_DATE, valueText, type WorkMedium } from "@forget-me-not/schema";
import { dateOf, eitherOf, formatDate, formatDay, listed, NOT_ALL_OF_IT, plural } from "./format";

/** Putting an answer about the log into words. */

/**
 * Reads as a question, or as something to ask about the lists: "my reading
 * list", "Sam's recommendations". Some films do too ("When Harry Met Sally"),
 * so the search still runs next to it.
 */
export const looksLikeQuestion = (text: string) =>
  /\?\s*$/.test(text) ||
  /^\s*(who|what|whats|which|when|whens|where|wheres|how|did|do|does|have|has|had|was|were|am|is|are|show me|list)\b\S*\s+\S+\s+\S+/i.test(text) ||
  /\S\s*lists?\b|\b(recommend|suggest)|\bto (watch|read|try|visit|see|play|eat)\b|\b(favou?rite|best|top)\s+\S/i.test(text);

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

export const WORKS: Record<WorkMedium, [one: string, many: string]> = {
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

/** That you did it, for when the log does not say when. */
const YOU_DID: Record<Deed, string> = {
  saw: "You saw each other",
  talked: "You talked",
  called: "You called",
  video_called: "You had a video call",
  messaged: "You wrote",
  had: "You had it",
  ate: "You ate it",
  drank: "You drank it",
  watched: "You watched it",
  read: "You read it",
  listened: "You listened to it",
  played: "You played it",
  went: "You were there",
  anything: "It is in your log",
};

/** The same for something you did not get to the end of: "You gave up on it". */
function howFar(entry: EntryDTO | undefined): string | null {
  const progress = entry?.links.find((link) => link.detail.progress)?.detail.progress;
  const partly = progress && NOT_ALL_OF_IT[progress];
  return partly ? `You ${partly}` : null;
}

const HOW: Record<Reaction, string> = { loved: "You loved it", liked: "You liked it", fine: "It was fine", disliked: "You didn't like it" };

/** The answer in a few words, with a line over it that says what of, and one under it. */
export interface Headline {
  over?: string;
  answer: string;
  under?: string;
}

/** The answer from the log. */
export function headline({ inShort, asked, entries, total, thingTotal }: AnswerDTO, today: string): Headline {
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
      // It was asked when, and nothing that was found has a date.
      const undated = asked.want === "list" ? {} : { under: `${asked.show === "entries" && total > 1 ? `${total} times. ` : ""}Your log doesn't say when.` };
      if (asked.show === "entries") return { answer: asked.want === "list" ? counted(total, asked) : howFar(entries[0]) ?? YOU_DID[asked.did], ...undated };
      return thingTotal > 0 ? { answer: counted(thingTotal, asked), ...undated } : { answer: NONE_WRITTEN[asked.show], under: "These entries fit the rest of the question." };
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

/** "since Oct 1, 2026", "Oct 1, 2026 to Oct 31, 2026". Null when no time was named. */
const spanned = (from: string | null, to: string | null): string | null =>
  !from ? (to ? `until ${formatDate(to)}` : null) : !to ? `since ${formatDate(from)}` : from === to ? formatDate(from) : `${formatDate(from)} to ${formatDate(to)}`;

/** How the question was understood, so that a wrong reading shows: "seen in person · Grandma Jo · since Oct 1, 2026". */
export function lookedFor({ did, names, workMedium, reaction, progress, from, to, words }: AnswerDTO["asked"]): string {
  const called = names.map(({ name, things }) => (things.length === 0 || things.length > 3 ? `“${name}”` : eitherOf(things.map((thing) => thing.name))));
  const parts = [
    workMedium ? WORKS[workMedium][1] : null,
    DEEDS[did],
    ...called,
    ...words.map((word) => `“${word}”`),
    progress ? PROGRESS[progress] : null,
    reaction ? REACTIONS[reaction] : null,
    spanned(from, to),
  ].filter((part) => part !== null);
  return parts.length > 0 ? `Looked for: ${parts.join(" · ")}` : "Looked at everything in your log";
}

const quoted = (names: readonly string[]) => names.map((name) => `“${name}”`);

const startingBig = (words: string) => `${words[0]?.toUpperCase() ?? ""}${words.slice(1)}`;
/** Whoever writes is "me" in an entry, and "you" to an answer. */
const toYou = (said: string) => (/^me$/i.test(said) ? "you" : /^us$/i.test(said) ? "you, together" : said);
/** So many can be said in one line. Of more, the first ones are, and how many there are besides. */
const SAID = 3;

/** The answer to a question about what a tag says more about: "Dana Whitfield", for who the teapot is from. */
export function headlineFromTag({ tag, after, wanted, only, details, unsaid, found, total, lines }: FromTag, today: string): Headline {
  const [latest] = found;
  if (!latest) return { answer: NONE_WRITTEN.entries };
  const { name } = taggedLine(latest, details);
  const dated = latest.date !== UNKNOWN_DATE;
  if (unsaid.length > 0) return { answer: `Nothing with #${tag} says ${eitherOf(quoted(unsaid))}`, under: `${total === 1 ? "This entry fits" : `These ${total} entries fit`} the rest of the question.` };

  switch (after) {
    case "what": {
      const said = found.flatMap(({ values }) => values.filter((value) => value.name === wanted).map((value) => toYou(valueText(value))));
      const all = said.filter((one, at) => said.findIndex((other) => other.toLowerCase() === one.toLowerCase()) === at);
      if (all.length === 0) return { answer: "Your log doesn't say", under: `Nothing is filled in for “${wanted}” ${total === 1 ? "there" : `in these ${total} entries`}.` };
      const answer = startingBig(all.length > SAID + 1 ? `${all.slice(0, SAID).join(", ")} and ${all.length - SAID} more` : listed(all));
      // What it is called says itself what it is. "$64" does not, so that is said over it, and what it is of under it.
      const isName = wanted === details[0]?.name;
      const when = dated ? `${formatDate(latest.date)}, ${ago(latest.date, today)}` : "Your log doesn't say when.";
      const under = total > 1 ? `${total} entries, the newest first` : isName ? when : dated ? `${name}, ${formatDate(latest.date)}` : name;
      return { ...(isName ? {} : { over: wanted ?? "" }), answer, under };
    }
    case "when": {
      const over = total === 1 && only === null ? name : only === "first" ? "First time" : "Last time";
      return dated ? { over, answer: inFull(latest.date), under: `${ago(latest.date, today)}${total > 1 ? `, and ${total} times in all` : ""}` } : { over, answer: "Your log doesn't say when" };
    }
    case "whether":
      return { answer: "Yes", under: total === 1 ? (dated ? `${name}, ${formatDate(latest.date)}` : name) : `${total} times${dated ? `, the last on ${formatDate(latest.date)}` : ""}` };
    case "count":
      return lines > total ? { answer: String(lines), under: `In ${plural(total, "entry", "entries")} with the tag #${tag}` } : { answer: String(total), under: `${total === 1 ? "Entry" : "Entries"} with the tag #${tag}` };
    case "all":
      return { answer: plural(total, "entry", "entries") };
  }
}

/** How such a question was understood: "Looked for: #gift · From: Dana Whitfield · To: me · Jan 1, 2025 to Dec 31, 2025". */
export const lookedInTag = ({ asked: { from, to } }: AnswerDTO, { tag, known, besides, only }: FromTag): string =>
  `Looked for: ${[`#${tag}`, ...known.map(({ detail, said }) => `${detail}: ${said}`), ...quoted(besides), only && `only the ${only}`, spanned(from, to)].filter(Boolean).join(" · ")}`;

/** What was found on lists, counted by what it is: "3 books", "2 restaurants", "5 things". */
function countedOnLists(found: readonly FoundOnList[], total: number): string {
  const sorts = new Set(
    found.map(({ item: { line, thing, data } }) => {
      if (line !== null) return "thing,things";
      if (thing.kind === "work") return WORKS[thing.medium ?? "other"].join();
      if (thing.kind === "place") return (data as PlaceData).category === "restaurant" ? "restaurant,restaurants" : "place,places";
      return thing.kind === "dish" ? "dish,dishes" : "person,people";
    }),
  );
  const [one = "thing", many = "things"] = sorts.size === 1 ? ([...sorts][0] ?? "").split(",") : [];
  return plural(total, one, many);
}

/** The answer from your lists. */
export function headlineFromLists({ asked, inShort }: AnswerDTO, { after, lists, missing, by, done, top, unsaid, found, total }: FromLists, today: string): Headline {
  if (missing) return { answer: `You have no list called “${missing}”` };
  if (lists.length === 0) return { answer: done ? "You have no lists that tick off" : "You have no lists yet" };
  const names = quoted(lists.map((list) => list.name));
  const on = names.length > 2 ? "your lists" : listed(names);
  const listOf = ({ listId }: FoundOnList) => `“${lists.find(({ id }) => id === listId)?.name ?? ""}”`;
  const [first] = found;
  const people = asked.names.filter(({ things }) => things.length > 0 && things.every(({ kind }) => kind === "person"));
  const titles = asked.names.filter((name) => !people.includes(name)).map(({ name, things }) => (things.length === 1 && things[0] ? things[0].name : `“${name}”`));
  const title = listed(titles);
  const isNotOn = `${title} ${titles.length > 1 ? "are" : "is"} ${names.length > 2 ? "on none of your lists" : `not on ${eitherOf(names)}`}`;
  const state = ({ item }: FoundOnList) => (item.done ? ` You ticked it off ${item.done.date.length === 10 ? "on" : "in"} ${formatDate(item.done.date)}.` : "");
  const allOn = listed([...new Set(found.map(listOf))]);

  if (!first) {
    if (after === "whether" && title) return { answer: "No", under: by ? `Nothing on ${on} says so.` : `${isNotOn}.` };
    if (after !== "what" && title) return { answer: isNotOn };
    const narrowed = asked.names.length + asked.words.length > 0 || asked.workMedium !== null || asked.from !== null || asked.to !== null || by;
    if (narrowed) return { answer: `Nothing on ${on} fits that` };
    return { answer: done === true ? `Nothing on ${on} is ticked off` : lists.every((list) => list.ticksOff) ? `Nothing is left on ${on}` : `There is nothing on ${on} yet` };
  }
  if (after === "whether") {
    if (found.length > 1) return { answer: "Yes", under: `${countedOnLists(found, total)} on ${on}.` };
    const { suggestedBy } = first.item;
    return { answer: "Yes", under: `${first.item.thing.name} is on ${listOf(first)}.${suggestedBy ? ` ${suggestedBy.name} suggested it.` : ""}${state(first)}` };
  }
  if (after === "where") return { over: title, answer: allOn, ...(found.length === 1 && first.item.done ? { under: state(first).trim() } : {}) };
  if (after === "who") {
    const who = [...new Set(found.flatMap(({ item }) => item.suggestedBy?.name ?? []))];
    if (who.length > 0 && who.length <= 3) return { over: found.length === 1 ? `Suggested ${first.item.thing.name}` : "Suggested by", answer: listed(who), under: `On ${allOn}.` };
    if (who.length === 0) return { answer: "You didn’t write down who", under: found.length === 1 ? `${first.item.thing.name} is on ${allOn}.` : `${countedOnLists(found, total)} on ${on}.` };
  }
  if (after === "when" && found.length === 1) {
    const date = done && first.item.done ? first.item.done.date : dateOf(first.item.addedAt);
    return { over: `${first.item.thing.name}, ${done ? `ticked off ${listOf(first)}` : `put on ${listOf(first)}`}`, answer: inFull(date), under: ago(date, today) };
  }
  const under = unsaid.length > 0 ? { under: `Nothing there says ${eitherOf(quoted(unsaid))}, so this is all of it.` } : {};
  if (top === 1 && found.length === 1) {
    const { rank, item } = first;
    const ranked = rank !== null && !lists.find(({ id }) => id === first.listId)?.ticksOff;
    return { over: `${ranked ? (rank === 1 ? "First" : "Highest") : done ? "Last" : "Next"} on ${listOf(first)}`, answer: item.thing.name, ...(ranked && rank > 1 ? { under: `Number ${rank} on the list` } : under) };
  }
  const whose = by && people.length > 0 ? `Suggested by ${eitherOf(people.flatMap(({ things }) => things.map(({ name }) => name)))}` : by ? "Suggested by someone" : done ? `Ticked off ${on}` : `On ${on}`;
  if (top !== null && inShort.type !== "count") return { over: whose, answer: total < top ? `All ${total} there are` : `The first ${top}`, ...under };
  return { over: whose, answer: countedOnLists(found, total), ...under };
}

/** How a question about lists was understood: "Looked on: “To read” · suggested by Sam Rivera · books". */
export function lookedOnLists({ asked: { names, words, workMedium, from, to } }: AnswerDTO, { lists, by, done, missing }: FromLists): string | null {
  if (missing || lists.length === 0) return null;
  const isPerson = ({ things }: (typeof names)[number]) => things.length > 0 && things.every(({ kind }) => kind === "person");
  const called = ({ name, things }: (typeof names)[number]) => (things.length === 0 || things.length > 3 ? `“${name}”` : eitherOf(things.map((thing) => thing.name)));
  const people = names.filter(isPerson).map(called);
  const parts = [
    lists.length > 3 ? "all your lists" : listed(quoted(lists.map(({ name }) => name))),
    by ? `suggested by ${people.length > 0 ? listed(people) : "someone"}` : listed(people),
    ...names.filter((name) => !isPerson(name)).map(called),
    workMedium ? WORKS[workMedium][1] : null,
    ...quoted(words),
    done === null || !lists.some((list) => list.ticksOff) ? null : done ? "ticked off" : "not done yet",
    spanned(from, to),
  ].filter(Boolean);
  return `Looked on: ${parts.join(" · ")}`;
}
