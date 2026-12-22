import { addDays, type AskedName, type AskedReading, askedReading, type Deed, isDay, type Progress, type Reaction, type ThingKind, type WorkMedium } from "@clio/schema";
import { type AskedLists, listsAsked } from "./askedLists.ts";
import { SMALL, words } from "./match.ts";
import { type Assistant, AssistantProblem, type AssistantRequest } from "./provider.ts";
import type { KnownList } from "./wishes.ts";

/**
 * Has a model read a question about the log and say what to look for. It does
 * not see the log and does not answer: the database does that, from confirmed
 * entries. So a model can misread a question, which shows on the page, but it
 * cannot make up an answer.
 */

export const QUESTION_INSTRUCTIONS = `You help one person look things up in Clio, their private life log. You do not answer their question, and you do not know what is in the log. You only fill in what to look for, and the app looks it up.

The log is a list of entries. Each has a date and says who they were with, where they were, what they ate and drank, what they watched, read, listened to or played, and how they liked it.

Fill in every field:

- want: what they want to know. "last" for when something last happened, whether it ever happened, or how they liked something. "first" for when it first happened or began. "count" for how often or how many. "list" for anything else: which, what, who or where.
- show: what the answer is made of. "people" for who. "places" for where. "dishes" for food and drink. "works" for films, shows, books, music, podcasts and games. "entries" for when, how often, what they did and what happened.
- did: what they did. "saw": met, visited or spent time with someone. "talked": spoke with someone, in whatever way. "called", "video_called", "messaged": when the question says which. "ate", "drank", or "had" for food and drink when it does not say which. "watched", "read", "listened", "played". "went": was at a place or went there. "anything" when the question does not say, as in "what did I do" and "what happened".
- names: every person, place, dish, film, show, book or game the question names, spelled as in the question. A kind of food, like "pizza", is a dish. Never "I", "we", "food", "movie" or "restaurant".
- workMedium: movie, tv, book, album, song, podcast or game, when they ask for that sort of thing. Otherwise null.
- reaction: loved, liked, fine or disliked, when they ask for what they found so. Null when they ask how they liked something.
- progress: started, continued, finished or abandoned, when they ask for that. Otherwise null.
- from and to: the first and the last day they ask about, copied from the list of dates. Null when they do not say. "The last time" and "ever" are not dates.
- words: other words to look for in an entry, like "birthday", "hiking" or "concert". Only what no field above covers. Usually none.

Examples, on Wednesday 2024-03-13:

"When was I last in Boston with Tom?"
{"want":"last","show":"entries","did":"went","names":[{"name":"Boston","kind":"place"},{"name":"Tom","kind":"person"}],"workMedium":null,"reaction":null,"progress":null,"from":null,"to":null,"words":[]}

"which podcasts did i like last month"
{"want":"list","show":"works","did":"listened","names":[],"workMedium":"podcast","reaction":"liked","progress":null,"from":"2024-02-01","to":"2024-02-29","words":[]}

"Who came to the picnic in 2022?"
{"want":"list","show":"people","did":"saw","names":[],"workMedium":null,"reaction":null,"progress":null,"from":"2022-01-01","to":"2022-12-31","words":["picnic"]}`;

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const weekdayOf = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();
const lastOfMonth = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
const two = (value: number) => String(value).padStart(2, "0");

/** The fourth Thursday of November. */
const thanksgiving = (year: number) => {
  const first = weekdayOf(`${year}-11-01`);
  return `${year}-11-${two(1 + ((11 - first) % 7) + 21)}`;
};

/** The latest of each, which is the one people mean until the next has come. */
function holidays(today: string): [name: string, day: string][] {
  const year = Number(today.slice(0, 4));
  const on = (monthDay: string) => (`${year}-${monthDay}` <= today ? `${year}-${monthDay}` : `${year - 1}-${monthDay}`);
  return [
    ["New Year's Day", on("01-01")],
    ["Valentine's Day", on("02-14")],
    ["Fourth of July", on("07-04")],
    ["Halloween", on("10-31")],
    ["Thanksgiving", thanksgiving(year) <= today ? thanksgiving(year) : thanksgiving(year - 1)],
    ["Christmas", on("12-25")],
    ["New Year's Eve", on("12-31")],
  ];
}

/** The dates people name in a question, worked out here so that the model only has to copy them. */
export function datesNear(today: string): string {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const monday = addDays(today, -((weekdayOf(today) + 6) % 7));
  // On a Saturday or Sunday "last weekend" is the one before this one.
  const saturday = addDays(monday, -2);
  const span = (from: string, to: string) => `${from} to ${to}`;
  const wholeMonth = (y: number, m: number) => span(`${y}-${two(m)}-01`, lastOfMonth(y, m));
  /** "last summer" is the latest one that is over. The one going on now is "this winter". */
  const season = (name: string, firstMonth: number): string[] => {
    const from = (y: number) => `${y}-${two(firstMonth)}-01`;
    const until = (y: number) => (firstMonth === 12 ? lastOfMonth(y + 1, 2) : lastOfMonth(y, firstMonth + 2));
    const latest = [year, year - 1, year - 2].find((y) => until(y) < today) ?? year - 1;
    const going = [year, year - 1].find((y) => from(y) <= today && today <= until(y));
    return [`last ${name}: ${span(from(latest), until(latest))}`, ...(going === undefined ? [] : [`this ${name}: ${span(from(going), today)}`])];
  };
  const lines = [
    `today: ${WEEKDAYS[weekdayOf(today)]} ${today}`,
    `yesterday: ${WEEKDAYS[weekdayOf(addDays(today, -1))]} ${addDays(today, -1)}`,
    ...[2, 3, 4, 5, 6, 7].map((ago) => `last ${WEEKDAYS[weekdayOf(addDays(today, -ago))]}: ${addDays(today, -ago)}`),
    `this week: ${span(monday, today)}`,
    `last week: ${span(addDays(monday, -7), addDays(monday, -1))}`,
    `last weekend: ${span(saturday, addDays(saturday, 1))}`,
    ...MONTHS.map((name, index) => {
      const at = index + 1 <= month ? year : year - 1;
      const called = index + 1 === month ? `${name}, this month` : at * 12 + index + 2 === year * 12 + month ? `${name}, last month` : name;
      return `${called}: ${index + 1 === month ? span(`${year}-${two(month)}-01`, today) : wholeMonth(at, index + 1)}`;
    }),
    ...season("spring", 3),
    ...season("summer", 6),
    ...season("fall", 9),
    ...season("winter", 12),
    ...holidays(today).map(([name, day]) => `${name}: ${day}`),
    `this year: ${span(`${year}-01-01`, today)}`,
    `last year: ${span(`${year - 1}-01-01`, `${year - 1}-12-31`)}`,
    // On 29 February there is no such day a year earlier.
    `this time last year: ${isDay(`${year - 1}${today.slice(4)}`) ? `${year - 1}${today.slice(4)}` : `${year - 1}-02-28`}`,
  ];
  return lines.join("\n");
}

/** Every word of the one is in the other, so "Joe's" is in "Joe's Diner". */
export const within = (inner: readonly string[], outer: readonly string[]) => inner.length > 0 && inner.every((word) => outer.includes(word));

/** Something in the log that the question may be about. */
export interface NamedInLog {
  kind: ThingKind;
  name: string;
  aliases: string[];
}

export interface QuestionMaterial {
  question: string;
  today: string;
  /** Names in the log that share a word with the question. */
  known: NamedInLog[];
  /** The lists there are. The model is not told about them. */
  lists: KnownList[];
}

export function questionRequest({ question, today, known }: Omit<QuestionMaterial, "lists">): AssistantRequest {
  const names = known.map((thing) => `- ${thing.name} (${thing.kind}${thing.aliases.length > 0 ? `, also: ${thing.aliases.join(", ")}` : ""})`);
  return {
    shape: "question",
    instructions: QUESTION_INSTRUCTIONS,
    text: [
      `<dates>\n${datesNear(today)}\n</dates>`,
      ...(names.length > 0 ? [`<in_the_log>\n${names.join("\n")}\n</in_the_log>`] : []),
      `<question>\n${question.replace(/\s+/g, " ").trim()}\n</question>`,
    ].join("\n\n"),
  };
}

/**
 * The names in the log that have a word in common with the question, for the
 * model to tell a dish from a place by. The ones it has in full come first.
 */
export function knownIn<T extends NamedInLog>(question: string, log: readonly T[]): T[] {
  const said = words(question).filter((word) => !SMALL.has(word));
  const fits = (thing: T) =>
    Math.max(...[thing.name, ...thing.aliases].map(words).map((name) => (within(name, said) ? 1 + name.length : name.some((word) => said.includes(word)) ? 1 : 0)));
  return log
    .map((thing) => ({ thing, fit: fits(thing) }))
    .filter(({ fit }) => fit > 0)
    .sort((a, b) => b.fit - a.fit)
    .slice(0, 20)
    .map(({ thing }) => thing);
}

const NOT_NAMES = new Set([
  ...SMALL,
  "i", "you", "everyone", "everybody", "anyone", "someone", "people", "friend", "friends", "family", "place", "places", "restaurant", "restaurants", "somewhere",
  "food", "foods", "dish", "dishes", "meal", "drink", "drinks", "movie", "movies", "film", "films", "show", "shows", "series", "book", "books", "game", "games",
  "music", "song", "songs", "album", "albums", "podcast", "podcasts", "time", "times", "thing", "things", "everything", "anything", "something",
]);

/** Words for when something was. A name or a word to look for is never one of these. */
const WHEN =
  /\b(\d{4}|january|february|march|april|may \d|in may|last may|this may|june|july|august|september|october|november|december|(mon|tues|wednes|thurs|fri|satur|sun)days?|today|yesterday|tonight|(this|last|past|next|previous) (few |couple of )?(night|week|weekend|month|year|spring|summer|fall|autumn|winter|decade)s?|spring|summer|autumn|winter|weekend|since|before|ago|recently|lately|halloween|thanksgiving|christmas|new year|fourth of july|valentine|holidays?)\b/i;

const SAID: [RegExp, Deed][] = [
  [/\b(video[ -]?call(ed)?|facetimed?)\b/i, "video_called"],
  // Not "a place called The Blue Door".
  [/\b(i|we|last|ever|first|did|never) (call(ed)?|phoned?)\b/i, "called"],
  [/\b(text(ed)?|messaged?)\b/i, "messaged"],
  [/\b(talk(ed)?|spoken?|speak)\b/i, "talked"],
  [/\b(eat|ate|eaten|eating)\b/i, "ate"],
  [/\b(drink|drank|drunk|drinking)\b/i, "drank"],
  [/\bwatch(ed|ing)?\b/i, "watched"],
  [/\b(read|reading)\b/i, "read"],
  [/\blisten(ed|ing)?\b/i, "listened"],
];

const MEDIA_SAID: [RegExp, WorkMedium][] = [
  [/\b(movies?|films?)\b/i, "movie"],
  [/\b(tv|shows|(a|the|which|what|every|new|first|last) show|series|episodes?)\b/i, "tv"],
  [/\b(books?|novels?|audiobooks?)\b/i, "book"],
  [/\balbums?\b/i, "album"],
  [/\bsongs?\b/i, "song"],
  [/\bpodcasts?\b/i, "podcast"],
  [/\b(games|(a|the|which|what|every|new|first|last|video) game)\b/i, "game"],
];

const DONE_WITH: Record<WorkMedium, Deed> = {
  movie: "watched", tv: "watched", book: "read", album: "listened", song: "listened", podcast: "listened", game: "played", other: "anything",
};
const DONE_WITH_WORKS: readonly Deed[] = ["watched", "read", "listened"];

/** What the first words of a question say about what the answer is made of. */
const SHOWN_BY: [RegExp, AskedReading["show"]][] = [
  [/^who\b/i, "people"],
  [/^where\b/i, "places"],
  [/^when\b/i, "entries"],
  [/^(what|which)(['’]?s| was| were| is| are)? (the |my )?(last |first |best |favou?rite )?(movie|film|show|series|book|novel|album|song|podcast|game)s?\b/i, "works"],
];

const PROGRESS_SAID: [RegExp, Progress][] = [
  [/\b(finish(ed)?|completed?)\b/i, "finished"],
  [/\b(start(ed)?|begin|began|begun)\b/i, "started"],
  [/\b(give|gave|given|giving) up\b|\b(abandon(ed)?|quit)\b/i, "abandoned"],
];

const YES_OR_NO = /^(have|has|had|did|do|does|was|were|am|is|are)\b/i;
/** They ask how it was, and not for what was like that. */
const HOW_WAS_IT = /^(did|do|have) (i|we) (really |even |ever )?(like|love|enjoy|hate)|^how (did|do) (i|we) (like|enjoy|find)|^how was/i;

function reactionAsked(question: string, best: boolean): Reaction | null {
  if (best || HOW_WAS_IT.test(question)) return null;
  if (/\b(hated?|disliked?)\b|(n['’]t|\bnot|\bnever)( (i|we))?( really)? (like|love|enjoy)/i.test(question)) return "disliked";
  if (/\bloved?\b/i.test(question)) return "loved";
  return /\b(liked?|enjoy(ed)?)\b/i.test(question) ? "liked" : null;
}

/** They ask for the best there was, so it is a matter of order and not of one reaction. */
const wantsBest = (question: string) => /\b(best|favou?rites?|top)\b/i.test(question);

const first = <T>(list: readonly [RegExp, T][], question: string) => list.find(([said]) => said.test(question))?.[1] ?? null;

/** What counts as many when they ask "how many": times, or different people, places and so on. */
function counted(question: string): AskedReading["show"] {
  const what = /\bhow many (?:different |new )?([a-z]+)/i.exec(question)?.[1]?.toLowerCase() ?? "";
  if (/^(people|friends)$/.test(what)) return "people";
  if (/^(places|restaurants|bars|cafes|cities)$/.test(what)) return "places";
  if (/^(dishes|foods)$/.test(what)) return "dishes";
  return first(MEDIA_SAID, what) ? "works" : "entries";
}

/**
 * The names as the question has them, without what the model added or made up,
 * and with those of the log it passed over. One that nothing in the log goes by
 * is unknown, and its words are looked for like any others.
 */
function namesIn(reading: AskedReading, { question, known }: QuestionMaterial): { names: AskedName[]; unknown: string[] } {
  const said = words(question);
  const names: AskedName[] = [];
  const unknown: string[] = [];
  const add = (name: string, kind: ThingKind | null) => {
    const own = words(name).filter((word) => said.includes(word));
    const covered = [...names.map((other) => other.name), ...unknown].flatMap(words);
    if (own.length === 0 || own.every((word) => NOT_NAMES.has(word)) || WHEN.test(own.join(" ")) || within(own, covered)) return;
    const goBy = known.filter((thing) => [thing.name, ...thing.aliases].some((other) => within(own, words(other))));
    // What the model takes it for counts when the log has one of that kind by this name.
    const as = goBy.some((thing) => thing.kind === kind) ? kind : (goBy[0]?.kind ?? null);
    if (as) names.push({ name: own.join(" "), kind: as });
    else unknown.push(own.filter((word) => !NOT_NAMES.has(word)).join(" "));
  };
  const inFull = known.flatMap((thing) => [thing.name, ...thing.aliases].filter((name) => within(words(name), said)).map((name) => ({ name, kind: thing.kind })));
  for (const { name, kind } of inFull.sort((a, b) => words(b.name).length - words(a.name).length)) add(name, kind);
  for (const { name, kind } of reading.names) add(name, kind);
  return { names, unknown };
}

/** A reading put right, with what the question says that the model is not asked about. */
export interface Asked extends AskedReading {
  /** Names that nothing in the log goes by. Their words are in `words` too. */
  unknown: string[];
  /** They ask for the best there was. */
  best: boolean;
  /** They ask how it was. */
  how: boolean;
  /** Set when it is about lists. The rest is then what the log is asked if the lists turn out to have nothing. */
  lists: AskedLists | null;
}

/**
 * Puts a reading right where the question itself says otherwise. A small model
 * is good at dates and at telling a dish from a place, and careless with the
 * rest, most of which can be read off the question's own words.
 */
export function tidyReading(reading: AskedReading, material: QuestionMaterial): Asked {
  const question = material.question.trim();
  const { names, unknown } = namesIn(reading, material);
  const best = wantsBest(question);
  const workMedium = first(MEDIA_SAID, question);
  const aboutWorks = reading.show === "works" || workMedium !== null || names.some((name) => name.kind === "work");

  const verb = first(SAID, question);
  // With no verb to go by, what is done with a thing of that sort says more than the model's guess.
  const seen = /\b(see|saw|seen)\b/i.test(question);
  let did = verb ?? (DONE_WITH_WORKS.includes(reading.did) ? (workMedium ? DONE_WITH[workMedium] : seen ? "saw" : "anything") : reading.did);
  if (did === "saw" && aboutWorks) did = "watched";
  if ((verb === null && (did === "ate" || did === "drank")) || (names.some((name) => name.kind === "dish") && did !== "ate" && did !== "drank")) did = "had";

  const howMany = /\bhow (many|often)\b/i.test(question);
  // "Did I ever", "how long has it been since" and a plain "when did" are all after the last time, unless it says the first.
  const when = YES_OR_NO.test(question) || /^when\b/i.test(question);
  const want = howMany ? "count" : /\bhow long (ago|since|has it been|is it since)\b/i.test(question) || (when && reading.want === "list") ? "last" : reading.want;
  const show = howMany ? counted(question) : (first(SHOWN_BY, question) ?? reading.show);

  const dated = WHEN.test(question);
  const day = (value: string | null) => (dated && value !== null && isDay(value) ? value : null);
  const [from, to] = [day(reading.from), /\bsince\b/i.test(question) ? null : day(reading.to)];
  const span = from !== null && to !== null && from > to ? { from: null, to: null } : { from, to };

  const said = words(question);
  const taken = names.flatMap((name) => words(name.name));
  const extra = [...unknown, ...reading.words].flatMap(words)
    // What you liked best is a matter of order, and hardly ever says so.
    .filter((word) => said.includes(word) && !taken.includes(word) && !NOT_NAMES.has(word) && !WHEN.test(word) && !first(SAID, word) && !first(PROGRESS_SAID, word) && !wantsBest(word));
  return {
    want, show, did, names, workMedium, ...span,
    reaction: reactionAsked(question, best),
    progress: first(PROGRESS_SAID, question),
    words: [...new Set(extra)],
    unknown, best,
    how: !best && HOW_WAS_IT.test(question),
    lists: listsAsked(question, material.lists, { names, unknown, words: extra, dated }),
  };
}

const UNREADABLE = "The assistant did not understand this question. Try it in other words, or search for a name.";

/** Fails with an AssistantProblem. */
export async function readQuestion(assistant: Assistant, material: QuestionMaterial): Promise<Asked> {
  const request = questionRequest(material);
  const ask = async () => {
    const answer = await assistant.extract(request);
    const checked = askedReading.safeParse(answer.value);
    if (checked.success) return checked.data;
    throw new AssistantProblem(UNREADABLE, { detail: `not in the expected shape: ${checked.error.issues[0]?.message ?? "unknown"}`, invalid: true });
  };
  // An unusable reply is asked for once more. Anything else is not worth repeating.
  const reading = await ask().catch((problem: unknown) => {
    if (problem instanceof AssistantProblem && problem.invalid) return ask();
    throw problem;
  });
  return tidyReading(reading, material);
}
