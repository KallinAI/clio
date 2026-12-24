import type { CheckedEntry, CheckedReply, ExtractedLink, Extraction, ThingKind } from "@forget-me-not/schema";
import { addFromCalendar } from "./fromCalendar.ts";
import { addFromPhotos, BLANK, isAnswered, meant, type Named, namesOf } from "./fromPhotos.ts";
import { literally, norm, SMALL, words } from "./match.ts";
import type { DayMaterial } from "./prompt.ts";
import { isOfTheFood, reactionSaid } from "./reaction.ts";

/**
 * What happens to a model's reply before anything is made of it: it is kept
 * within what an entry can hold, what says nothing is dropped, a name the model
 * had no way of knowing is put back to what you said, and what the photos and
 * the calendar show is added.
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

/** Everything of the day that came from you: what you told, the quick notes, and your answers. */
const toldOn = (material: DayMaterial) =>
  [material.journal, ...material.notes.map((note) => note.words), ...material.asked.map((question) => question.answer ?? "")].join("\n");

/** The words of the entries already saved for the day. Whoever is in one of those may well be in the next. */
function savedOn(material: DayMaterial): Set<string> {
  return new Set(material.saved.flatMap((entry) => words([entry.title ?? "", entry.body ?? "", ...entry.links.map((link) => link.thing.name)].join("\n"))));
}

/** True for two spellings of one name, the way a transcript or a hurried hand gets it wrong: "Pria" for "Priya". */
export const alike = (a: string, b: string): boolean => a.length >= 3 && b.length >= 3 && (a.slice(0, 3) === b.slice(0, 3) || isNearly(a, b));

/** Whether one word becomes the other with a slip of the pen, or two in a longer one. */
export function isNearly(a: string, b: string): boolean {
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
export function isSaid(text: string, said: ReadonlySet<string>): boolean {
  const own = words(text);
  return own.length > 0 && own.every((word) => said.has(word) || [...said].some((other) => alike(word, other)));
}

/**
 * A tag is yours to make: it is kept when it is in use in the log and the day
 * says it too, or when you wrote it with a # in front. Models would otherwise
 * put "dinner" on every dinner.
 */
function tagsOf(given: readonly string[], material: DayMaterial, said: ReadonlySet<string>): string[] {
  const written = new Map([...toldOn(material).matchAll(/#([\p{L}\p{N}_-]{1,60})/gu)].map(([, tag = ""]) => [norm(tag), tag]));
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

/** Coming and going, sleeping and working: with nothing else in it, that is no entry. */
const ROUTINE = new Set([
  "go", "going", "got", "get", "return", "returned", "arrived", "came", "come", "back", "home", "drove", "drive", "headed", "left", "stay", "stayed",
  "bed", "sleep", "slept", "woke", "wake", "rest", "rested", "work", "worked", "workday", "normal", "usual", "quiet", "regular", "routine", "early", "late", "around",
  "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "am", "pm",
]);

/** "Return home. Got home around nine." is told in the day, but there is nothing in it to find again. */
function isRoutine(entry: Pick<CheckedEntry, "title" | "body" | "notes" | "links">): boolean {
  if (entry.notes.length > 0 || entry.links.length > 0) return false;
  return words(`${entry.title}\n${entry.body ?? ""}`).every((word) => ROUTINE.has(word) || SMALL.has(word) || /^\d+$/.test(word));
}

/** Whether a text says anything beyond the title and the links: "Finished Piranesi." under "Finished Piranesi" does not. */
export function addsTo(body: string, title: string, links: readonly Pick<ExtractedLink, "name">[]): boolean {
  const there = words([title, ...links.map((link) => link.name)].join("\n"));
  return words(body).some((word) => !SMALL.has(word) && !there.some((other) => other === word || alike(word, other)));
}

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

/** What people eat, the same way: "tonkotsu ramen", "key lime pie". */
const FOODS = new Set([
  "ramen", "pho", "udon", "soba", "noodle", "pasta", "spaghetti", "lasagna", "ravioli", "gnocchi", "risotto", "paella", "rice", "curry", "stew", "soup", "chili",
  "pizza", "burger", "cheeseburger", "sandwich", "wrap", "burrito", "taco", "quesadilla", "enchilada", "nacho", "tamale", "salad", "bowl",
  "steak", "rib", "brisket", "barbecue", "bbq", "chicken", "beef", "pork", "lamb", "duck", "turkey", "ham", "bacon", "sausage", "meatball", "wing",
  "fish", "salmon", "trout", "tuna", "cod", "shrimp", "lobster", "crab", "oyster", "mussel", "sushi", "sashimi", "roll", "dumpling", "gyoza", "bao",
  "tofu", "falafel", "hummus", "kebab", "gyro", "shawarma", "fries", "potato", "egg", "omelet", "omelette", "pancake", "waffle", "toast", "bagel", "croissant", "bread",
  "cake", "cheesecake", "pie", "cookie", "brownie", "donut", "doughnut", "pastry", "gelato", "cheese", "yogurt", "oatmeal", "cereal",
]);

/** Whether the last word of a name is one of these, in the singular or not. */
function endsIn(name: string, kinds: ReadonlySet<string>): boolean {
  const last = words(name).at(-1) ?? "";
  return kinds.has(last) || kinds.has(last.replace(/s$/, "")) || kinds.has(last.replace(/es$/, ""));
}

/**
 * Puts right what a small model mixes up about a link: coffee is not eaten and
 * ramen is not drunk, a book is not watched, and a season or an episode makes
 * something a show.
 */
function settleKind(link: ExtractedLink): ExtractedLink {
  if (link.role === "ate" && endsIn(link.name, DRINKS)) return { ...link, role: "drank" };
  if (link.role === "drank" && endsIn(link.name, FOODS)) return { ...link, role: "ate" };
  if (link.role === "watched" && link.workMedium === "book") return { ...link, role: "read" };
  // "Watched Arrival at home": where it was is no part of the title.
  if (link.role === "watched" && / at home$/.test(link.name)) return settleKind({ ...link, name: link.name.replace(/ at home$/, "") });
  const season = link.season !== null && Number.isInteger(link.season) && link.season > 0;
  const inParts = link.role === "watched" && (season || clean(link.episodes ?? "") !== "");
  return inParts && (link.workMedium === null || link.workMedium === "movie") ? { ...link, workMedium: "tv" } : link;
}


/** Puts another name in a title or a text wherever this one stands. */
function swap(text: string, from: string, to: string): string {
  return text.replace(new RegExp(literally(from), "gi"), () => to);
}

/** Takes a name out of a title or a text, with the "with" or "at" that leads up to it. */
function takeOut(text: string, name: string): string {
  return text.replace(new RegExp(`(?:\\s*(?:,|&|\\band\\b|\\bwith\\b|\\bat\\b))*\\s*${literally(name)}`, "gi"), "").trim();
}

/** The name after "at" in a title: "Tatsuya" in "Ramen at Tatsuya with Sam". Nothing for "Dinner at home". */
const AT_NAME = /\bat (?:the )?((?:\p{Lu}|\d)[^\s,;:()]*(?: (?:(?:of|the|de|la|and|&) )?(?!(?:With|For|After|Before|In|On|To|From|By|And)\b)\p{Lu}[^\s,;:()]*)*)/u;
const NOT_PLACES = new Set(["home", "work", "school", "night", "noon", "midnight", "breakfast", "brunch", "lunch", "dinner", "supper", "last", "once"]);

/** Where it was, going by the title: a small model now and then writes it there and forgets it among the links. */
function placeInTitle(title: string, links: readonly ExtractedLink[], material: DayMaterial, said: ReadonlySet<string>): ExtractedLink[] {
  const name = AT_NAME.exec(title)?.[1]?.replace(/[.!?]+$/, "") ?? "";
  if (!name || links.some((link) => link.role === "at" || norm(link.name) === norm(name)) || !isSaid(name, said)) return [];
  if (/^\d[\d:.]*( ?[ap]\.?m)?$/i.test(name) || words(name).every((word) => NOT_PLACES.has(word))) return [];
  // "Dinner at Dana's" is at the home of someone, which is not a place with a name.
  if (meant(name, material.places).length === 0 && meant(name, material.people).length > 0) return [];
  return [{ ...BLANK, role: "at", name }];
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

/** What you can like or not. */
const JUDGED_ROLES: readonly ExtractedLink["role"][] = ["at", "ate", "drank", "watched", "read", "listened", "played"];

/** Adds how you found something where the model left it out though you said so, and drops a mention of who was there anyway. */
function complete(links: readonly ExtractedLink[], told: string, names: readonly string[]): ExtractedLink[] {
  const same = (a: ExtractedLink, b: ExtractedLink) => norm(a.name) === norm(b.name);
  return links
    .filter((link) => link.role !== "mentioned" || !links.some((other) => other.role !== "mentioned" && same(link, other)))
    .map((link) => {
      if (link.reaction !== null || !JUDGED_ROLES.includes(link.role)) return link;
      if (link.role === "at" && isOfTheFood(link.name, told, links.filter(({ role }) => role === "ate" || role === "drank").map(({ name }) => name))) return link;
      return { ...link, reaction: reactionSaid(link.name, told, names.filter((name) => norm(name) !== norm(link.name))) };
    });
}

/** Someone you had lunch with was also there in person for the rest of the outing, unless the day says otherwise. */
function inPersonAllDay(entries: readonly CheckedEntry[]): CheckedEntry[] {
  const people = (entry: CheckedEntry) => entry.links.filter((link) => link.role === "with");
  const seen = new Set(entries.flatMap(people).filter((link) => link.medium === "in_person").map((link) => norm(link.name)));
  return entries.map((entry) =>
    entry.links.some((link) => link.role === "at")
      ? { ...entry, links: entry.links.map((link) => (link.role === "with" && link.medium === null && seen.has(norm(link.name)) ? { ...link, medium: "in_person" } : link)) }
      : entry,
  );
}

/** The answers to pick from, without the names a model made up: "Dr. Smith" when no doctor was named. */
function choicesOf(given: readonly string[], material: DayMaterial, said: ReadonlySet<string>): string[] {
  const known = new Set([...material.people, ...material.places].flatMap(namesOf).flatMap(words));
  const isBacked = (text: string) => words(text).every((word) => known.has(word) || said.has(word));
  const isReal = (choice: string) => choice.split(" ").slice(1).every((part) => !/^\p{Lu}/u.test(part) || isBacked(part));
  const choices = [...new Set(given.map((choice) => clean(choice).slice(0, 80)).filter((choice) => choice !== "" && isReal(choice)))];
  // A single one is a guess, so it has to be somebody or something the day or the log knows.
  return choices.length > 1 || choices.every(isBacked) ? choices.slice(0, 6) : [];
}

/** Keeps what a model wrote within what an entry can hold, and drops what is empty or made up of nothing. */
export function tidyReply(reply: Extraction, material: DayMaterial): CheckedReply {
  const said = new Set(words(toldOn(material)));
  const saved = savedOn(material);
  const shown = shownOn(material);
  const kept: CheckedEntry[] = [];
  const told = toldOn(material);
  /** Whoever and whatever has a name in the day, places aside: "the short rib at Joe's was amazing" is about the short rib. */
  const names = [
    ...reply.entries.flatMap((entry) => entry.links).filter((link) => link.role !== "at").map((link) => clean(link.name)),
    ...material.people.flatMap(namesOf).flatMap((name) => name.split(" ")),
  ].filter((name) => name.length > 2);
  /** Where each entry of the reply ended up, so the questions still point at the right one. */
  const moved = new Map<number, number>();
  reply.entries.forEach((entry, index) => {
    if (kept.length >= MAX_ENTRIES) return;
    let title = clean(entry.title);
    let body = entry.body?.trim() ? entry.body.trim() : null;
    const links: ExtractedLink[] = [];
    for (const link of entry.links.filter((candidate) => isName(candidate.name)).slice(0, 40).map(settleKind)) {
      // Coffee that was said to be eaten and drunk was only drunk, and once.
      if (links.some((other) => other.role === link.role && norm(other.name) === norm(link.name))) continue;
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
    links.unshift(...placeInTitle(title, links, material, said));
    title = title.slice(0, 300);
    body = body === null || !addsTo(body, title, links) ? null : body.slice(0, 50_000);
    if (!title && !body && links.length === 0) return;
    // Photos of something you did not tell about never make an entry: the day page offers those by itself.
    const about = words(title).filter((word) => !SAYS_NOTHING.has(word) && !shown.has(word));
    if (entry.photos.length > 0 && entry.notes.length === 0 && links.length === 0 && !about.some((word) => isSaid(word, said))) return;
    const numbers = [...new Set(entry.notes.filter((number) => Number.isInteger(number) && number >= 1 && number <= material.notes.length))];
    if (isRoutine({ title, body, notes: numbers, links })) return;
    moved.set(index + 1, kept.length + 1);
    kept.push({ title, body, tags: tagsOf(entry.tags, material, said), notes: numbers, photos: entry.photos, links: complete(links, told, names) });
  });
  const entries = inPersonAllDay(addFromCalendar(addFromPhotos(kept, material), material, told));
  const questions = reply.questions
    .map((question) => ({
      text: clean(question.text).slice(0, 300),
      entry: question.entry === null ? null : (moved.get(question.entry) ?? null),
      choices: choicesOf(question.choices, material, said),
    }))
    .filter((question) => question.text !== "" && !(question.entry !== null && isAnswered(question.text, entries[question.entry - 1])))
    // A model that was asked a second time for what it left out may put the same question again.
    .filter((question, index, all) => all.findIndex((other) => other.entry === question.entry && norm(other.text) === norm(question.text)) === index)
    .slice(0, MAX_MODEL_QUESTIONS);
  return { entries, questions: [...questions, ...askWhere(entries, material, questions)].slice(0, MAX_MODEL_QUESTIONS) };
}
