import type { CheckedEntry, CheckedReply, ExtractedLink, Extraction, ThingKind } from "@clio/schema";
import { addFromPhotos, answeredByPhotos } from "./fromPhotos.ts";
import { norm, words } from "./match.ts";
import type { DayMaterial } from "./prompt.ts";

/**
 * What happens to a model's reply before anything is made of it: it is kept
 * within what an entry can hold, what says nothing is dropped, a name the model
 * had no way of knowing is put back to what you said, and what the photos show
 * is added.
 */

const MAX_ENTRIES = 20;
export const MAX_MODEL_QUESTIONS = 3;

const clean = (text: string) => text.replace(/\s+/g, " ").trim();

/** What models write in a name when there is none to give, and yourself, who is in every entry anyway. */
const NOT_NAMES = new Set([
  "null", "none", "unknown", "undefined", "unspecified", "not specified", "not mentioned", "n/a", "na",
  "nobody", "no one", "nowhere", "somebody", "someone", "somewhere", "me", "myself", "i", "you", "self", "user",
]);

const isName = (name: string) => clean(name) !== "" && !NOT_NAMES.has(norm(name));

function kindOf(link: ExtractedLink): ThingKind | null {
  if (link.role === "with") return "person";
  if (link.role === "at") return "place";
  return link.role === "mentioned" ? link.kind : null;
}

type Named = { name: string; aliases: string[] };

/** Every word of the day that came from you: what you told, the quick notes, and your answers. */
function saidOn(material: DayMaterial): Set<string> {
  return new Set(words([material.journal, ...material.notes.map((note) => note.words), ...material.asked.map((question) => question.answer ?? "")].join("\n")));
}

/** The words of the entries already saved for the day. Whoever is in one of those may well be in the next. */
function savedOn(material: DayMaterial): Set<string> {
  return new Set(material.saved.flatMap((entry) => words([entry.title ?? "", entry.body ?? "", ...entry.links.map((link) => link.thing.name)].join("\n"))));
}

const namesOf = (thing: Named) => [thing.name, ...thing.aliases];

/** True for two spellings of one name, the way a transcript or a hurried hand gets it wrong: "Pria" for "Priya". */
export function alike(a: string, b: string): boolean {
  if (a.length < 3 || b.length < 3) return false;
  if (a.slice(0, 3) === b.slice(0, 3)) return true;
  const allowed = Math.min(a.length, b.length) >= 6 ? 2 : 1;
  if (Math.abs(a.length - b.length) > allowed) return false;
  let row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next.push(Math.min((row[j] ?? 0) + 1, (next[j - 1] ?? 0) + 1, (row[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1)));
    }
    row = next;
  }
  return (row[b.length] ?? 0) <= allowed;
}

/** True when every word of it was said, give or take the spelling or the ending: "hike" for "hiking" fits. */
function isSaid(text: string, said: ReadonlySet<string>): boolean {
  const own = words(text);
  return own.length > 0 && own.every((word) => said.has(word) || [...said].some((other) => alike(word, other)));
}

/**
 * A tag is yours to make: it is kept when it is in use in the log and the day
 * says it too, or when you wrote it with a # in front. Models would otherwise
 * put "dinner" on every dinner.
 */
function tagsOf(given: readonly string[], material: DayMaterial, said: ReadonlySet<string>): string[] {
  const told = [material.journal, ...material.notes.map((note) => note.words), ...material.asked.map((question) => question.answer ?? "")].join("\n");
  const written = new Map([...told.matchAll(/#([\p{L}\p{N}_-]{1,60})/gu)].map(([, tag = ""]) => [norm(tag), tag]));
  const inUse = new Map(material.tags.filter((tag) => isSaid(tag, said)).map((tag) => [norm(tag), tag]));
  const kept = given.map((tag) => norm(tag.replace(/^\s*#/, ""))).flatMap((tag) => inUse.get(tag) ?? written.get(tag) ?? []);
  return [...new Set(kept)].slice(0, 10);
}

/** Words in a title that say nothing about what happened. */
const SAYS_NOTHING = new Set([
  "a", "an", "and", "at", "by", "for", "from", "in", "my", "of", "on", "our", "to", "with",
  "photo", "photos", "picture", "pictures", "video", "videos", "time", "moment", "moments", "day", "morning", "afternoon", "evening", "night",
  "visit", "trip", "outing", "stop", "together",
]);

/** The words the day's photos bring along: people, places and towns. */
function shownOn(material: DayMaterial): Set<string> {
  return new Set(material.photos.flatMap((group) => words([group.area ?? "", ...group.places, ...group.people].join("\n"))));
}

type Verdict = { as: "written" } | { as: "said"; name: string } | { as: "made up" };

/**
 * Whether the day backs up a name the model took from the log.
 *
 * Nothing in the day points to it: it is made up, and it goes. A wrong person
 * in the log is worse than a missing one, because "when did I last see
 * Grandma" rests on it. A person's name may be misspelled in the day; a place
 * has to be there by at least one of its words, since "dinner" is too close to
 * "Diner".
 *
 * Something points to it, but to another just as well: with two Sams in the
 * log and only "Sam" in the day, "Sam Okafor" is a guess. The name goes back to
 * what was said, which makes the app ask which one.
 */
function judge(link: ExtractedLink, material: DayMaterial, { said, saved, shown }: Record<"said" | "saved" | "shown", ReadonlySet<string>>): Verdict {
  const kind = kindOf(link);
  const known: Named[] = kind === "person" ? material.people : kind === "place" ? material.places : [];
  const picked = known.filter((thing) => norm(thing.name) === norm(link.name));
  const thing = picked[0];
  if (picked.length !== 1 || !thing) {
    // A name that is not in the log is yours to give. A town or a face you never spoke of was copied from the photos.
    const own = words(link.name);
    return own.length > 0 && own.every((word) => shown.has(word)) && !isSaid(link.name, said) ? { as: "made up" } : { as: "written" };
  }

  const heard = (one: Named) => namesOf(one).flatMap(words).filter((word) => said.has(word));
  const mine = heard(thing);
  if (mine.length === 0) {
    const own = namesOf(thing).flatMap(words);
    const nearly = kind === "person" && own.some((word) => [...said].some((other) => alike(word, other)));
    return nearly || own.some((word) => saved.has(word)) ? { as: "written" } : { as: "made up" };
  }

  if (!known.some((other) => other !== thing && mine.every((word) => heard(other).includes(word)))) return { as: "written" };
  const ownWords = clean(thing.name).split(" ").filter((part) => words(part).some((word) => said.has(word)));
  const shorter = ownWords.length > 0 ? ownWords.join(" ") : thing.aliases.find((alias) => words(alias).every((word) => said.has(word)));
  return shorter && norm(shorter) !== norm(link.name) ? { as: "said", name: shorter } : { as: "written" };
}

/** What people drink, by the last word of its name: "iced coffee", "glass of red wine". */
const DRINKS = new Set([
  "coffee", "espresso", "cortado", "latte", "cappuccino", "americano", "macchiato", "mocha", "tea", "chai", "matcha", "kombucha",
  "beer", "ale", "ipa", "lager", "stout", "cider", "wine", "champagne", "prosecco", "sake", "whiskey", "whisky", "bourbon", "gin", "vodka", "rum", "tequila",
  "cocktail", "margarita", "martini", "mojito", "negroni", "spritz", "soda", "coke", "cola", "juice", "lemonade", "smoothie", "milkshake", "water",
]);

/**
 * Puts right what a small model mixes up about a link: coffee is not eaten, a
 * book is not watched, and a season or an episode makes something a show.
 */
function settleKind(link: ExtractedLink): ExtractedLink {
  if (link.role === "ate" && DRINKS.has(words(link.name).at(-1)?.replace(/s$/, "") ?? "")) return { ...link, role: "drank" };
  if (link.role === "watched" && link.workMedium === "book") return { ...link, role: "read" };
  const season = link.season !== null && Number.isInteger(link.season) && link.season > 0;
  const inParts = link.role === "watched" && (season || clean(link.episodes ?? "") !== "");
  return inParts && (link.workMedium === null || link.workMedium === "movie") ? { ...link, workMedium: "tv" } : link;
}

const literally = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Puts another name in a title or a text wherever this one stands. */
function swap(text: string, from: string, to: string): string {
  return text.replace(new RegExp(literally(from), "gi"), () => to);
}

/** Takes a name out of a title or a text, with the "with" or "at" that leads up to it. */
function takeOut(text: string, name: string): string {
  return text.replace(new RegExp(`(?:\\s*(?:,|&|\\band\\b|\\bwith\\b|\\bat\\b))*\\s*${literally(name)}`, "gi"), "").trim();
}

const MEALS = /\b(breakfast|brunch|lunch|dinner|supper|coffee|drinks)\b/i;
const WENT_OUT = /\b(went|go|going|been|were|was|are|ate|eat) out\b|\bout (for|to)\b|\b(restaurant|reservation|grabbed)\b/i;

/**
 * Where a meal out was, when you did not say. "Where have I eaten" is one of
 * the two things the log is for, and small models hardly ever ask by themselves.
 */
function askWhere(entries: readonly CheckedEntry[], material: DayMaterial, asked: CheckedReply["questions"]): CheckedReply["questions"] {
  if (!WENT_OUT.test(material.journal)) return [];
  return entries.flatMap((entry, index) => {
    const meal = MEALS.exec(entry.title)?.[1]?.toLowerCase();
    const eaten = entry.links.some((link) => link.role === "ate" || link.role === "drank");
    if (!(meal || eaten) || entry.links.some((link) => link.role === "at")) return [];
    if (asked.some((question) => question.entry === index + 1 && /\b(where|place|restaurant)\b/i.test(question.text))) return [];
    return [{ text: meal ? `Where was the ${meal}?` : "Where did you eat?", entry: index + 1, choices: [] }];
  });
}

/** Keeps what a model wrote within what an entry can hold, and drops what is empty or made up of nothing. */
export function tidyReply(reply: Extraction, material: DayMaterial): CheckedReply {
  const said = saidOn(material);
  const saved = savedOn(material);
  const shown = shownOn(material);
  const kept: CheckedEntry[] = [];
  /** Where each entry of the reply ended up, so the questions still point at the right one. */
  const moved = new Map<number, number>();
  reply.entries.forEach((entry, index) => {
    if (kept.length >= MAX_ENTRIES) return;
    let title = clean(entry.title);
    let body = entry.body?.trim() ? entry.body.trim() : null;
    const links: ExtractedLink[] = [];
    for (const link of entry.links.filter((candidate) => isName(candidate.name)).slice(0, 40).map(settleKind)) {
      const verdict = judge(link, material, { said, saved, shown });
      if (verdict.as === "written") {
        links.push(link);
        continue;
      }
      const put = (text: string) => (verdict.as === "said" ? swap(text, clean(link.name), verdict.name) : takeOut(text, clean(link.name)));
      title = put(title);
      body = body === null ? null : put(body) || null;
      if (verdict.as === "said") links.push({ ...link, name: verdict.name });
    }
    title = title.slice(0, 300);
    body = body === null ? null : body.slice(0, 50_000);
    if (!title && !body && links.length === 0) return;
    // Photos of something you did not tell about never make an entry: the day page offers those by itself.
    const about = words(title).filter((word) => !SAYS_NOTHING.has(word) && !shown.has(word));
    if (entry.photos.length > 0 && entry.notes.length === 0 && links.length === 0 && !about.some((word) => isSaid(word, said))) return;
    const numbers = [...new Set(entry.notes.filter((number) => Number.isInteger(number) && number >= 1 && number <= material.notes.length))];
    moved.set(index + 1, kept.length + 1);
    kept.push({ title, body, tags: tagsOf(entry.tags, material, said), notes: numbers, photos: entry.photos, links });
  });
  const entries = addFromPhotos(kept, material);
  const questions = reply.questions
    .map((question) => ({
      text: clean(question.text).slice(0, 300),
      entry: question.entry === null ? null : (moved.get(question.entry) ?? null),
      choices: [...new Set(question.choices.map((choice) => clean(choice).slice(0, 80)).filter(Boolean))].slice(0, 6),
    }))
    .filter((question) => question.text !== "" && !(question.entry !== null && answeredByPhotos(question.text, entries[question.entry - 1])))
    .slice(0, MAX_MODEL_QUESTIONS);
  return { entries, questions: [...questions, ...askWhere(entries, material, questions)].slice(0, MAX_MODEL_QUESTIONS) };
}
