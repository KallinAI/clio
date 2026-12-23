import type { AskedKind, ThingKind } from "@clio/schema";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { distance, SAME_SPOT_M } from "../connect/stops.ts";
import type { DbOrTx } from "../db/client.ts";
import { asked, type AskedAbout, entries, entryLinks, things } from "../db/schema.ts";
import { MOST_QUESTIONS } from "./change.ts";
import { type BuiltLink, type KnownThing, placeIn } from "./match.ts";
import type { NotePart } from "./readNote.ts";

/**
 * What Clio is not sure about in a note, and how it asks. Rules decide what
 * that is, never the model. What becomes of the answers is in clarify.ts.
 */

/** Something to ask, before it is kept. */
export interface Doubt {
  kind: AskedKind;
  entryId: string | null;
  text: string;
  choices: { value: string; label: string }[];
  about: AskedAbout;
}

const NEW_WORDS: Record<ThingKind, string> = { person: "Someone new", place: "A new place", dish: "A new dish", work: "Something new" };
const MEDIUM_CHOICES = [
  { value: "in_person", label: "In person" },
  { value: "call", label: "Call" },
  { value: "video", label: "Video call" },
  { value: "message", label: "Message" },
  { value: "mentioned", label: "Only talked about" },
  { value: "unknown", label: "Not sure" },
];
const REACTION_CHOICES = [
  { value: "loved", label: "Loved it" },
  { value: "liked", label: "Liked it" },
  { value: "fine", label: "It was fine" },
  { value: "disliked", label: "Didn't like it" },
];
export const NOBODY = { value: "nobody", label: "Nobody to name" };

const labelOf = (thing: KnownThing) => (thing.hint ? `${thing.name} (${thing.hint})` : thing.name);

export function listNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "them";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** Which one a name means, when it could be several, or is nearly that of one. */
export function askWhich(entryId: string | null, about: AskedAbout & Required<Pick<AskedAbout, "link">>, candidates: readonly KnownThing[]): Doubt {
  const { name, kind } = about.link;
  const [only] = candidates;
  const someoneNew = { value: "new", label: NEW_WORDS[kind] };
  const base = { kind: "which" as const, entryId, about };
  if (about.nearly && only && candidates.length === 1) {
    return { ...base, text: `Is "${name}" ${only.name}?`, choices: [{ value: only.id, label: `Yes, ${only.name}` }, someoneNew] };
  }
  return {
    ...base,
    text: kind === "person" ? `Which ${name} do you mean?` : `Which "${name}" do you mean?`,
    choices: [...candidates.slice(0, 6).map((thing) => ({ value: thing.id, label: labelOf(thing) })), someoneNew],
  };
}

export const askMedium = (entryId: string, people: readonly { id: string; name: string }[]): Doubt => ({
  kind: "medium",
  entryId,
  text: `How were you with ${listNames(people.map(({ name }) => name))}?`,
  choices: MEDIUM_CHOICES,
  about: { thingIds: people.map(({ id }) => id) },
});

const MEAL = /\b(breakfast|brunch|lunch|dinner|supper|coffee|drinks)\b/i;
const WE = /\b(?:we|us|our|ours|together)\b/i;
/** Company without a name. Asking who that was helps nobody find it again. */
const COMPANY =
  /\b(?:family|friends?|everyone|everybody|team|crew|gang|group|kids|children|parents|coworkers|colleagues|neighbou?rs?|guests?|cousins?|siblings|roommates?|husband|wife|partner|boyfriend|girlfriend|fianc[eé]e?|brothers?|sisters?|sons?|daughters?|baby|dog|office|class|club)\b/i;

/** Who a meal or an outing was with, when the note only says "we". */
function askWho({ entryId, part, links }: Filled, often: readonly KnownThing[]): Doubt[] {
  const roles = links.map(({ link }) => link.role);
  const isOuting = roles.some((role) => role === "at" || role === "ate" || role === "drank") || MEAL.test(part.words);
  if (!isOuting || roles.includes("with") || roles.includes("mentioned") || !WE.test(part.words) || COMPANY.test(part.words)) return [];
  const place = placeIn(links)?.link.thing.name;
  const town = links.find(({ link }) => link.role === "at")?.link.thing.name;
  const meal = MEAL.exec(part.words)?.[1]?.toLowerCase();
  const text = place ? `Who were you with at ${place}?` : meal ? `Who was the ${meal} with?` : town ? `Who were you with in ${town}?` : "Who were you with?";
  return [{ kind: "who", entryId, text, choices: [...often.map((person) => ({ value: person.id, label: person.name })), NOBODY], about: {} }];
}

/** How something was that you had, saw or read for the first time, when the note says nothing of the sort. */
function askReaction({ entryId, part, links }: Filled): Doubt[] {
  if (links.some(({ link }) => link.detail.reaction)) return [];
  // "How was Denver?" asks for more than an answer to tap.
  const fresh = links.filter(({ isTown }) => !isTown).map(({ link }) => link).filter(({ thing }) => thing.fresh);
  const work = fresh.find(({ role, detail }) => (role === "watched" || role === "read" || role === "played" || role === "listened") && (!detail.progress || detail.progress === "finished"));
  const hadSomething = links.some(({ link }) => link.role === "ate" || link.role === "drank") || MEAL.test(part.words);
  const place = hadSomething ? fresh.find(({ role }) => role === "at") : undefined;
  const isOut = links.some(({ link }) => link.role === "at");
  const dish = isOut ? fresh.find(({ role }) => role === "ate") : undefined;
  const about = work ?? place ?? dish;
  if (!about) return [];
  const name = about === dish ? `the ${about.thing.name.replace(/^\p{Lu}(?=\p{Ll})/u, (letter) => letter.toLowerCase())}` : about.thing.name;
  return [{ kind: "reaction", entryId, text: `How was ${name}?`, choices: REACTION_CHOICES, about: { thingIds: [about.thing.id] } }];
}

/** An entry as it was filled in. */
export interface Filled {
  entryId: string;
  part: NotePart;
  links: BuiltLink[];
}

/** What a filled-in entry leaves open: at most one of who, where and how it was. */
export function askGaps(filled: Filled, near: { often: readonly KnownThing[]; places: readonly KnownThing[] }): Doubt[] {
  const { entryId, part } = filled;
  const where: Doubt[] = part.where ? [{ kind: "where", entryId, text: part.where, choices: near.places.map((place) => ({ value: place.id, label: labelOf(place) })), about: {} }] : [];
  return [...askWho(filled, near.often), ...where, ...askReaction(filled)].slice(0, 1);
}

/** Whom you are with the most, lately. */
export async function oftenWith(db: DbOrTx, ownerId: string, mine: readonly KnownThing[]): Promise<KnownThing[]> {
  const rows = await db
    .select({ id: entryLinks.thingId })
    .from(entryLinks)
    .innerJoin(entries, eq(entries.id, entryLinks.entryId))
    .where(and(eq(entries.ownerId, ownerId), eq(entries.status, "confirmed"), eq(entryLinks.role, "with"), sql`${entryLinks.detail} ->> 'medium' = 'in_person'`, sql`${entries.day} > current_date - 120`))
    .groupBy(entryLinks.thingId)
    .orderBy(desc(sql`count(*)`), asc(entryLinks.thingId))
    .limit(3);
  return rows.flatMap(({ id }) => mine.find((thing) => thing.id === id) ?? []);
}

/** The places you know around where a note was written. */
export async function placesAround(db: DbOrTx, ownerId: string, note: { lat: number | null; lng: number | null }, mine: readonly KnownThing[]): Promise<KnownThing[]> {
  const { lat, lng } = note;
  if (lat === null || lng === null) return [];
  const rows = await db
    .select({ id: things.id, data: things.data })
    .from(things)
    .where(and(eq(things.ownerId, ownerId), eq(things.kind, "place"), sql`${things.data} ? 'latitude'`, sql`${things.data} ->> 'category' is distinct from 'city'`, sql`${things.data} -> 'routine' is distinct from 'true'`));
  return rows
    .flatMap(({ id, data }) => (typeof data.latitude === "number" && typeof data.longitude === "number" ? [{ id, away: distance({ latitude: lat, longitude: lng }, { latitude: data.latitude, longitude: data.longitude }) }] : []))
    .filter(({ away }) => away <= SAME_SPOT_M)
    .sort((a, b) => a.away - b.away)
    .slice(0, 3)
    .flatMap(({ id }) => mine.find((thing) => thing.id === id) ?? []);
}

/** Keeps what to ask about a note. What was asked about it before is not asked again. */
export async function keepDoubts(tx: DbOrTx, ownerId: string, noteId: string, doubts: readonly Doubt[]): Promise<void> {
  const before = await tx.select({ text: asked.text }).from(asked).where(eq(asked.noteId, noteId));
  const known = new Set(before.map(({ text }) => text));
  const fresh = doubts.filter(({ text }, index) => !known.has(text) && doubts.findIndex((other) => other.text === text) === index).slice(0, MOST_QUESTIONS);
  if (fresh.length > 0) await tx.insert(asked).values(fresh.map((doubt, position) => ({ ...doubt, ownerId, noteId, position })));
}
