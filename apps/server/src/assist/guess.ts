import { and, desc, eq, ne, or, sql } from "drizzle-orm";
import type { DbOrTx } from "../db/client.ts";
import { asked, things } from "../db/schema.ts";
import { sameNameThings } from "../things.ts";
import { type BuiltLink, type KnownThing, nameKey, nearlyCalled, nearNames, resolveName, words } from "./match.ts";
import { isNamedIn } from "./mentioned.ts";
import { isFamily } from "./relations.ts";
import { isShortName } from "./shortNames.ts";

/**
 * Who a name in a note means. Of a first name the assistant makes its best
 * guess: whoever that is stands on the entry at once, and you are asked whether
 * it is right when you look back at the day. What you said once is not asked
 * again.
 *
 * Every function here is scoped to one owner. Nothing reads or writes across accounts.
 */

/** You were asked who somebody is, and they are nobody to keep. */
export const LEFT_OUT = "nobody";

/** A name the way a note has it: "Sam" for Sam Okafor, where that is all it says. */
export function asSaid(name: string, mine: readonly KnownThing[], text: string): string {
  if (isNamedIn(text, name)) return name;
  const also = sameNameThings(mine, { kind: "person", name, placeId: null }).flatMap((person) => [person.name, ...person.aliases]);
  const [whole] = also.filter((other) => isNamedIn(text, other)).sort((a, b) => words(b).length - words(a).length);
  return whole ?? (name.split(/\s+/).filter((word) => isNamedIn(text, word)).join(" ") || name);
}

/** What was said about names before, as far as it says whether to ask. */
export interface NamesBefore {
  /** Whom a name was said to be, or was passed over as: the key of the name, and who. */
  settled: ReadonlySet<string>;
  /** Names of nobody to keep, by their keys. */
  leftOut: ReadonlySet<string>;
  /** People the assistant made of a single name, and you have not said who they are. */
  strangers: ReadonlySet<string>;
}

const pair = (key: string, id: string) => `${key} ${id}`;

export async function namesBefore(db: DbOrTx, ownerId: string): Promise<NamesBefore> {
  const rows = await db
    .select({ kind: asked.kind, about: asked.about, state: asked.state, answer: asked.answer, made: asked.made })
    .from(asked)
    .where(and(eq(asked.ownerId, ownerId), ne(asked.state, "open"), or(eq(asked.kind, "who"), and(eq(asked.kind, "which"), sql`${asked.about} -> 'link' ->> 'kind' = 'person'`))))
    .orderBy(desc(asked.updatedAt));
  const [settled, leftOut, said, seen] = [new Set<string>(), new Set<string>(), new Set<string>(), new Set<string>()];
  for (const { kind, about, state, answer, made } of rows) {
    if (kind !== "which") {
      // Whom you named yourself, when you were asked who it was with, needs no asking about.
      if (state === "answered") for (const { thingId } of made) said.add(thingId);
      continue;
    }
    const key = about.link?.key ?? "";
    const who = state === "skipped" ? about.guess : made[0]?.thingId;
    if (who && !about.fromDay) {
      settled.add(pair(key, who));
      said.add(who);
    }
    // The last answer counts: somebody you left out once may be somebody by now.
    if (state === "answered" && !seen.has(key)) {
      seen.add(key);
      if (answer === LEFT_OUT) leftOut.add(key);
    }
  }
  const made = await db
    .select({ id: things.id })
    .from(things)
    .where(
      and(
        eq(things.ownerId, ownerId),
        eq(things.kind, "person"),
        eq(things.source, "note"),
        sql`${things.updatedAt} = ${things.createdAt} and trim(${things.name}) !~ '\\s' and not ${things.data} ?| array['relationship', 'notes', 'public']`,
        sql`not exists (select 1 from thing_ids where thing_id = ${things.id})`,
      ),
    );
  return { settled, leftOut, strangers: new Set(made.map(({ id }) => id).filter((id) => !said.has(id))) };
}

/** You said of a name that it is nobody to keep, and nobody in the log goes by it since. */
export function isLeftOut(name: string, mine: readonly KnownThing[], decided: Readonly<Record<string, string>>, before: NamesBefore): boolean {
  const want = { kind: "person" as const, name, placeId: null };
  const key = nameKey(want);
  return decided[key] === LEFT_OUT || (before.leftOut.has(key) && resolveName(mine, want, undefined).type === "new");
}

/** What an entry says besides a name, to tell who that is. */
interface Beside {
  day: string;
  /** Who else is on it, and where it was. */
  thingIds: readonly string[];
}

/** Links that are only a guess for now: `entry thing`. */
export const isGuessed = (link: { entryId: unknown; thingId: unknown }) => sql`exists (
  select 1 from ${asked} as a join entry_sources as its on its.note_id = a.note_id
  where a.state = 'open' and a.about ->> 'guess' = (${link.thingId})::text and its.entry_id = ${link.entryId})`;

/** Those a name could mean, the likeliest first: whoever has the most to do with the others on the entry, then whoever the log has the most of lately. */
async function likeliest(db: DbOrTx, ownerId: string, among: readonly KnownThing[], { day, thingIds }: Beside): Promise<KnownThing[]> {
  if (among.length < 2) return [...among];
  const { rows } = await db.execute<{ id: string; shared: number; lately: number; times: number; last: string | null }>(sql`
    select l.thing_id::text as id,
      count(distinct l.entry_id) filter (where exists (select 1 from entry_links as b where b.entry_id = l.entry_id and b.thing_id = any(${sql.param([...thingIds])}::uuid[])))::int as shared,
      count(distinct l.entry_id) filter (where e.day between ${day}::date - 365 and ${day}::date + 31)::int as lately,
      count(distinct l.entry_id)::int as times, max(e.day)::text as last
    from entry_links as l join entries as e on e.id = l.entry_id
    where e.owner_id = ${ownerId} and e.status = 'confirmed' and l.thing_id = any(${sql.param(among.map(({ id }) => id))}::uuid[]) and not ${isGuessed({ entryId: sql`l.entry_id`, thingId: sql`l.thing_id` })}
    group by l.thing_id`);
  const of = ({ id }: KnownThing) => rows.find((row) => row.id === id) ?? { shared: 0, lately: 0, times: 0, last: null };
  return [...among].sort((a, b) => {
    const [mine, theirs] = [of(a), of(b)];
    return theirs.shared - mine.shared || theirs.lately - mine.lately || theirs.times - mine.times || (theirs.last ?? "").localeCompare(mine.last ?? "");
  });
}

interface Open {
  among: KnownThing[];
  nearly?: true;
  fresh?: true;
}

/** What there is to guess about a name, or null when it is clear whose it is. */
function openIn(one: BuiltLink, mine: readonly KnownThing[], decided: Readonly<Record<string, string>>, before: NamesBefore): Open | null {
  const { said, key, isPublic, relationship, candidates, link } = one;
  const { thing } = link;
  if (thing.kind !== "person" || decided[key] !== undefined) return null;
  if (candidates) return { among: candidates };
  const want = { kind: "person" as const, name: said, placeId: null, isPublic };
  // "My cousin Thaddeus" says who that is, and nobody asks who Mom is. A whole name needs no asking either.
  const saysWho = isPublic || relationship !== undefined || isFamily(said);
  if (thing.fresh) {
    if (thing.fresh.allowSameName) return null;
    const nearly = nearlyCalled(mine, want);
    // A slip in the name of an author is nothing to bother anyone with.
    if (nearly.length > 0) return { among: nearly, nearly: true };
    return saysWho || words(said).length > 1 ? null : { among: [], fresh: true };
  }
  const known = mine.find(({ id }) => id === thing.id);
  if (!known) return null;
  if (sameNameThings([known], want).length > 0) {
    // One goes by just "Sam", and there is a Sam Okafor too.
    const others = words(said).length > 1 || saysWho ? [] : nearNames(mine, want).filter((other) => other.id !== known.id);
    if (others.length > 0) return { among: [known, ...others] };
    return before.strangers.has(known.id) && !saysWho ? { among: [], fresh: true } : null;
  }
  return known.isPublic || before.settled.has(pair(key, known.id)) ? null : { among: [known] };
}

/** "Margaret and Maggie came over": where Margaret is there herself, Maggie is not short for her. */
function besides(open: Open | null, { said }: BuiltLink, there: readonly string[]): Open | null {
  if (!open?.nearly) return open;
  const among = open.among.filter(({ id, name }) => !there.includes(id) || !isShortName(words(said)[0] ?? "", words(name)[0] ?? ""));
  if (among.length > 0) return { ...open, among };
  return words(said).length > 1 ? null : { among, fresh: true };
}

/**
 * The people on an entry, each with the assistant's best guess where the name
 * alone does not say who that is. A guess is asked about, and it is on the
 * entry until then.
 */
export async function withGuesses(db: DbOrTx, ownerId: string, links: readonly BuiltLink[], mine: readonly KnownThing[], decided: Readonly<Record<string, string>>, before: NamesBefore, day: string): Promise<BuiltLink[]> {
  const all: BuiltLink[] = [];
  const there = links.flatMap(({ link: { thing } }) => (thing.fresh ? [] : [thing.id]));
  const open = links.map((one) => besides(openIn(one, mine, decided, before), one, there));
  const clear = links.flatMap(({ link }, at) => (open[at] || link.thing.fresh ? [] : [link.thing.id]));
  for (const [at, one] of links.entries()) {
    const guess = open[at];
    if (!guess) {
      all.push(one);
      continue;
    }
    const { among, ...how } = guess;
    const [best, ...others] = await likeliest(db, ownerId, among, { day, thingIds: clear });
    const thing = best ? { id: best.id, kind: best.kind, name: best.name } : one.link.thing;
    const isAuthor = best?.isPublic === true && one.isPublic === true;
    if (all.some(({ link }) => link.role === one.link.role && link.thing.id === thing.id)) continue;
    all.push({ ...one, link: { ...one.link, thing }, candidates: null, ...(isAuthor ? {} : { guess: { others, ...how } }) });
  }
  // "Lunch with Mom": the log has her by her name, and she is not mentioned as well.
  const isThere = (id: string) => all.some(({ link }) => link.role !== "mentioned" && link.thing.id === id);
  return all.filter(({ link }) => link.role !== "mentioned" || !isThere(link.thing.id));
}

/** Somebody who has been on an entry for a while, with what there is to ask about them. They stay who they are until you say something else. */
export function asGuessed(one: BuiltLink, mine: readonly KnownThing[], decided: Readonly<Record<string, string>>, before: NamesBefore): BuiltLink {
  const open = openIn(one, mine, decided, before);
  if (!open) return one;
  const { among, ...how } = open;
  const could = open.fresh ? [] : [...among, ...nearNames(mine, { kind: "person", name: one.said, placeId: null })];
  return { ...one, guess: { others: [...new Map(could.map((other) => [other.id, other])).values()].filter(({ id }) => id !== one.link.thing.id), ...how } };
}

/** Who somebody is to you, where a note says so of someone the assistant knows only by name. That is no change of yours. */
export async function learnWho(tx: DbOrTx, links: readonly BuiltLink[]): Promise<void> {
  for (const { link, relationship, guess } of links) {
    if (!relationship || guess || link.thing.fresh) continue;
    await tx
      .update(things)
      .set({ data: sql`${things.data} || jsonb_build_object('relationship', ${relationship}::text)`, updatedAt: sql`${things.updatedAt}` })
      .where(and(eq(things.id, link.thing.id), eq(things.source, "note"), sql`not ${things.data} ?| array['relationship', 'public']`));
  }
}
