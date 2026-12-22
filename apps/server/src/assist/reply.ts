import type { ExtractedEntry, ExtractedLink, Extraction, ThingKind } from "@clio/schema";
import { norm, words } from "./match.ts";
import type { DayMaterial } from "./prompt.ts";

/**
 * What happens to a model's reply before anything is made of it: it is kept
 * within what an entry can hold, what says nothing is dropped, and a name the
 * model had no way of knowing is put back to what you said.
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
function alike(a: string, b: string): boolean {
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
function judge(link: ExtractedLink, material: DayMaterial, said: ReadonlySet<string>, saved: ReadonlySet<string>): Verdict {
  const kind = kindOf(link);
  const known: Named[] = kind === "person" ? material.people : kind === "place" ? material.places : [];
  const picked = known.filter((thing) => norm(thing.name) === norm(link.name));
  const thing = picked[0];
  if (picked.length !== 1 || !thing) return { as: "written" };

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

/** A season or an episode makes it a show, whatever else the model called it. */
function settleMedium(link: ExtractedLink): ExtractedLink {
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

/** Keeps what a model wrote within what an entry can hold, and drops what is empty or made up of nothing. */
export function tidyReply(reply: Extraction, material: DayMaterial): Extraction {
  const said = saidOn(material);
  const saved = savedOn(material);
  const kept: ExtractedEntry[] = [];
  /** Where each entry of the reply ended up, so the questions still point at the right one. */
  const moved = new Map<number, number>();
  reply.entries.forEach((entry, index) => {
    if (kept.length >= MAX_ENTRIES) return;
    let title = clean(entry.title);
    let body = entry.body?.trim() ? entry.body.trim() : null;
    const links: ExtractedLink[] = [];
    for (const link of entry.links.filter((candidate) => isName(candidate.name)).slice(0, 40).map(settleMedium)) {
      const verdict = judge(link, material, said, saved);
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
    // A tag has to come from the day too. Small models otherwise put "milestone" on a lunch.
    const tags = [...new Set(entry.tags.map((tag) => clean(tag).replace(/^#/, "").slice(0, 60)))].filter((tag) => isSaid(tag, said)).slice(0, 10);
    const numbers = [...new Set(entry.notes.filter((number) => Number.isInteger(number) && number >= 1 && number <= material.notes.length))];
    moved.set(index + 1, kept.length + 1);
    kept.push({ title, body, tags, notes: numbers, links });
  });
  const questions = reply.questions
    .map((question) => ({
      text: clean(question.text).slice(0, 300),
      entry: question.entry === null ? null : (moved.get(question.entry) ?? null),
      choices: [...new Set(question.choices.map((choice) => clean(choice).slice(0, 80)).filter(Boolean))].slice(0, 6),
    }))
    .filter((question) => question.text !== "")
    .slice(0, MAX_MODEL_QUESTIONS);
  return { entries: kept, questions };
}
