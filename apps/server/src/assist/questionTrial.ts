import type { AskedReading, ThingKind } from "@clio/schema";
import { words } from "./match.ts";
import type { NamedInLog } from "./question.ts";

/**
 * Made-up questions for trying a model out, each with the reading that finds
 * the right answer. `model:try --questions` runs them and counts.
 */

export const TRIAL_TODAY = "2026-12-22";

export const TRIAL_LOG: NamedInLog[] = [
  { kind: "person", name: "Grandma Jo", aliases: ["Grandma"] },
  { kind: "person", name: "Sam Okafor", aliases: [] },
  { kind: "person", name: "Sam Reyes", aliases: [] },
  { kind: "person", name: "Priya Nair", aliases: [] },
  { kind: "person", name: "Dana Whitfield", aliases: [] },
  { kind: "place", name: "Joe's Diner", aliases: ["Joe's"] },
  { kind: "place", name: "Riverside Park", aliases: [] },
  { kind: "dish", name: "Short rib", aliases: [] },
  { kind: "dish", name: "Tonkotsu ramen", aliases: [] },
  { kind: "work", name: "Arrival", aliases: [] },
  { kind: "work", name: "Medium Raw", aliases: [] },
];

/** What a right reading has. Several values mean that any of them does. A field left out has to be null or empty, unless `any` lists it. */
export interface TrialQuestion {
  question: string;
  want: AskedReading["want"][];
  show: AskedReading["show"][];
  did: AskedReading["did"][];
  names?: `${ThingKind}:${string}`[];
  span?: [from: string | null, to: string | null];
  words?: string[];
  workMedium?: AskedReading["workMedium"];
  reaction?: AskedReading["reaction"];
  progress?: AskedReading["progress"];
  any?: ("names" | "span" | "words" | "workMedium" | "reaction" | "progress")[];
}

export const TRIAL_QUESTIONS: TrialQuestion[] = [
  { question: "When did I last see Grandma?", want: ["last"], show: ["entries"], did: ["saw"], names: ["person:Grandma"] },
  { question: "When did I last talk to Grandma?", want: ["last"], show: ["entries"], did: ["talked"], names: ["person:Grandma"] },
  { question: "when did i last call priya", want: ["last"], show: ["entries"], did: ["called"], names: ["person:Priya"] },
  { question: "When did I last text Sam?", want: ["last"], show: ["entries"], did: ["messaged"], names: ["person:Sam"] },
  { question: "What did I eat at Joe's?", want: ["list"], show: ["dishes"], did: ["ate"], names: ["place:Joe's"] },
  { question: "Where have I had ramen?", want: ["list"], show: ["places"], did: ["had"], names: ["dish:ramen"] },
  { question: "Did I like the short rib at Joe's?", want: ["last"], show: ["entries", "dishes"], did: ["had"], names: ["dish:short rib", "place:Joe's"] },
  { question: "How many times did I see Sam this year?", want: ["count"], show: ["entries"], did: ["saw"], names: ["person:Sam"], span: ["2026-01-01", "2026-12-22"] },
  { question: "What did I do last weekend?", want: ["list"], show: ["entries"], did: ["anything"], span: ["2026-12-19", "2026-12-20"] },
  { question: "Who did I see last week?", want: ["list"], show: ["people"], did: ["saw"], span: ["2026-12-14", "2026-12-20"] },
  { question: "What movies did I watch in November?", want: ["list"], show: ["works"], did: ["watched"], workMedium: "movie", span: ["2026-11-01", "2026-11-30"] },
  { question: "Which books did I finish this year?", want: ["list"], show: ["works"], did: ["read"], workMedium: "book", progress: "finished", span: ["2026-01-01", "2026-12-22"] },
  { question: "When was the first time I went to Joe's?", want: ["first"], show: ["entries"], did: ["went"], names: ["place:Joe's"] },
  { question: "What did I watch with Dana?", want: ["list"], show: ["works"], did: ["watched"], names: ["person:Dana"] },
  { question: "How often do I go to Riverside Park?", want: ["count"], show: ["entries"], did: ["went"], names: ["place:Riverside Park"] },
  { question: "What was the last movie I saw?", want: ["last"], show: ["works"], did: ["watched"], workMedium: "movie" },
  { question: "What happened on December 3rd?", want: ["list"], show: ["entries"], did: ["anything"], span: ["2026-12-03", "2026-12-03"] },
  { question: "Where did I eat with Sam last summer?", want: ["list"], show: ["places"], did: ["ate"], names: ["person:Sam"], span: ["2026-06-01", "2026-08-31"] },
  { question: "What food did I love in 2025?", want: ["list"], show: ["dishes"], did: ["ate", "had"], reaction: "loved", span: ["2025-01-01", "2025-12-31"] },
  { question: "When did I start reading Medium Raw?", want: ["first", "last"], show: ["entries"], did: ["read"], names: ["work:Medium Raw"], progress: "started", any: ["workMedium"] },
  { question: "Have I ever been to Chicago?", want: ["last", "first"], show: ["entries"], did: ["went"], words: ["chicago"] },
  { question: "What did we do for Priya's birthday?", want: ["list"], show: ["entries"], did: ["anything"], names: ["person:Priya"], words: ["birthday"] },
  { question: "how many books have i read", want: ["count"], show: ["works", "entries"], did: ["read"], workMedium: "book" },
  { question: "Show me everything with Dana", want: ["list"], show: ["entries"], did: ["anything", "saw"], names: ["person:Dana"] },
  { question: "What did I drink at the Blue Door?", want: ["list"], show: ["dishes"], did: ["drank"], words: ["blue", "door"] },
  { question: "What was the best pizza I've had?", want: ["list", "last"], show: ["dishes"], did: ["had"], words: ["pizza"], any: ["reaction"] },
  { question: "Where was I on May 14, 2024?", want: ["list"], show: ["places"], did: ["went", "anything"], span: ["2024-05-14", "2024-05-14"] },
  { question: "What did I listen to yesterday?", want: ["list"], show: ["works"], did: ["listened"], span: ["2026-12-21", "2026-12-21"] },
  { question: "Who did I go hiking with?", want: ["list"], show: ["people"], did: ["saw", "went", "anything"], words: ["hiking"] },
  { question: "when's the last time i had coffee with dana", want: ["last"], show: ["entries"], did: ["had", "saw"], names: ["person:Dana"], words: ["coffee"] },
  { question: "What games have I played this month?", want: ["list"], show: ["works"], did: ["played"], workMedium: "game", span: ["2026-12-01", "2026-12-22"] },
  { question: "Did Grandma and I ever eat at Joe's together?", want: ["last", "first"], show: ["entries"], did: ["ate"], names: ["person:Grandma", "place:Joe's"] },
  { question: "How many times have I eaten ramen since October?", want: ["count"], show: ["entries"], did: ["ate"], names: ["dish:ramen"], span: ["2026-10-01", null] },
  { question: "What shows did I give up on?", want: ["list"], show: ["works"], did: ["watched"], workMedium: "tv", progress: "abandoned" },
  { question: "Where did I go in March 2023?", want: ["list"], show: ["places"], did: ["went"], span: ["2023-03-01", "2023-03-31"] },
  { question: "What did Sam and I do last Friday?", want: ["list"], show: ["entries"], did: ["anything", "saw"], names: ["person:Sam"], span: ["2026-12-18", "2026-12-18"] },
  { question: "When did I last have the short rib?", want: ["last"], show: ["entries"], did: ["had"], names: ["dish:short rib"] },
  { question: "Which places didn't I like?", want: ["list"], show: ["places"], did: ["went", "ate", "had", "anything"], reaction: "disliked" },
  { question: "What was I reading last year?", want: ["list"], show: ["works"], did: ["read"], span: ["2025-01-01", "2025-12-31"], any: ["workMedium"] },
  { question: "Have I seen Arrival?", want: ["last", "first"], show: ["entries", "works"], did: ["watched"], names: ["work:Arrival"], any: ["workMedium"] },
  { question: "how did I like Medium Raw", want: ["last"], show: ["entries", "works"], did: ["read", "anything"], names: ["work:Medium Raw"], any: ["workMedium"] },
  { question: "Who was at the concert in October?", want: ["list"], show: ["people"], did: ["saw", "went", "anything"], words: ["concert"], span: ["2026-10-01", "2026-10-31"] },
];

/** Kept apart: written before the rules were tried on them, to see how the reading does on questions nobody tuned it for. */
export const UNSEEN_QUESTIONS: TrialQuestion[] = [
  { question: "whats that place i went to with dana in september", want: ["list", "last"], show: ["places"], did: ["went"], names: ["person:Dana"], span: ["2026-09-01", "2026-09-30"] },
  { question: "how long has it been since i saw grandma", want: ["last"], show: ["entries"], did: ["saw"], names: ["person:Grandma"] },
  { question: "Did I see Priya over the summer?", want: ["last", "list"], show: ["entries"], did: ["saw"], names: ["person:Priya"], span: ["2026-06-01", "2026-08-31"] },
  { question: "What did I have for dinner on Sunday", want: ["list", "last"], show: ["dishes"], did: ["had"], span: ["2026-12-20", "2026-12-20"], any: ["words"] },
  { question: "Which restaurant did I take Grandma to for her birthday?", want: ["list", "last"], show: ["places"], did: ["went", "had", "saw", "anything"], names: ["person:Grandma"], words: ["birthday"] },
  { question: "how many times did we eat at joe's last year", want: ["count"], show: ["entries"], did: ["ate"], names: ["place:Joe's"], span: ["2025-01-01", "2025-12-31"] },
  { question: "What have I read so far this year?", want: ["list"], show: ["works"], did: ["read"], span: ["2026-01-01", null], any: ["workMedium"] },
  { question: "Who have I called this week?", want: ["list"], show: ["people"], did: ["called"], span: ["2026-12-21", null] },
  { question: "When did Sam and I go to the park?", want: ["last"], show: ["entries"], did: ["went"], any: ["names", "words"] },
  { question: "Did I finish Medium Raw?", want: ["last"], show: ["entries", "works"], did: ["read", "anything"], names: ["work:Medium Raw"], progress: "finished", any: ["workMedium"] },
  { question: "What was I doing this time last year?", want: ["list"], show: ["entries"], did: ["anything"], span: ["2025-12-22", "2025-12-22"] },
  { question: "movies I loved", want: ["list"], show: ["works"], did: ["watched"], workMedium: "movie", reaction: "loved" },
  { question: "everything I drank in November", want: ["list"], show: ["dishes"], did: ["drank"], span: ["2026-11-01", "2026-11-30"] },
  { question: "Where did we go for Thanksgiving?", want: ["list", "last"], show: ["places"], did: ["went"], span: ["2026-11-26", "2026-11-26"] },
  { question: "Have Dana and Priya ever met?", want: ["last", "first"], show: ["entries", "people"], did: ["saw", "anything"], names: ["person:Dana", "person:Priya"] },
  { question: "When was the last time I went hiking?", want: ["last"], show: ["entries"], did: ["went", "anything"], words: ["hiking"] },
  { question: "What song did I like in October?", want: ["list"], show: ["works"], did: ["listened"], workMedium: "song", reaction: "liked", span: ["2026-10-01", "2026-10-31"] },
  { question: "How often do I talk to Sam?", want: ["count"], show: ["entries"], did: ["talked"], names: ["person:Sam"] },
  { question: "When did I first try the ramen?", want: ["first"], show: ["entries"], did: ["had"], names: ["dish:ramen"] },
  { question: "what did i do the day after christmas last year", want: ["list"], show: ["entries"], did: ["anything"], span: ["2025-12-26", "2025-12-26"] },
];

/** What a reading has wrong for a question. Empty when it finds the right answer. */
export function wrongIn(reading: AskedReading, right: TrialQuestion): string[] {
  const free = new Set(right.any ?? []);
  const wrong: string[] = [];
  const said = (value: unknown) => JSON.stringify(value);
  if (!right.want.includes(reading.want)) wrong.push(`want ${said(reading.want)}`);
  if (!right.show.includes(reading.show)) wrong.push(`show ${said(reading.show)}`);
  if (!right.did.includes(reading.did)) wrong.push(`did ${said(reading.did)}`);
  for (const field of ["workMedium", "reaction", "progress"] as const) {
    if (!free.has(field) && reading[field] !== (right[field] ?? null)) wrong.push(`${field} ${said(reading[field])}`);
  }
  const plain = (kind: string, name: string) => `${kind}:${words(name).join(" ")}`;
  const names = reading.names.map((name) => plain(name.kind, name.name)).sort();
  if (!free.has("names") && names.join("|") !== (right.names ?? []).map((name) => plain(name.slice(0, name.indexOf(":")), name.slice(name.indexOf(":") + 1))).sort().join("|")) wrong.push(`names ${said(names)}`);
  const others = reading.words.map((word) => word.toLowerCase()).sort();
  if (!free.has("words") && others.join("|") !== [...(right.words ?? [])].sort().join("|")) wrong.push(`words ${said(others)}`);
  // Nothing in the log is from after today, so an open end, today and the end of the year all come to the same.
  const open = (to: string | null) => (to === null || to >= TRIAL_TODAY ? "open" : to);
  const [from, to] = right.span ?? [null, null];
  if (!free.has("span") && (reading.from !== from || open(reading.to) !== open(to))) wrong.push(`dates ${said([reading.from, reading.to])}`);
  return wrong;
}
