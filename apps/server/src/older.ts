import { formatEntryDate, type LinkRole, listed, type olderAnswer, type OlderEntryDTO, type TagLookDTO, type TagManyDTO, type TagValueDTO, tagValueSave, type ThingKind, valueText } from "@forget-me-not/schema";
import { and, asc, eq, inArray, type SQL, sql } from "drizzle-orm";
import type { z } from "zod";
import { decisions } from "./assist/clarify.ts";
import { readDetails, tieDetails, withDetails } from "./assist/details.ts";
import { knownThings, tagsInUse } from "./assist/known.ts";
import { type KnownThing, resolveName, words } from "./assist/match.ts";
import { askingWhile, type Assistant, AssistantProblem, NoLongerThere } from "./assist/provider.ts";
import { isOver, whichFit } from "./assist/tagging.ts";
import type { Db, DbOrTx } from "./db/client.ts";
import { entries, entryLinks, tagLooks, tags, things } from "./db/schema.ts";
import { isOneOf, newestFirst, valuesOf } from "./queries.ts";
import { isOffered, isSettled, listTags, saveValues, startLook, tagEntries } from "./tags.ts";
import { SaveProblem } from "./things.ts";

/**
 * When a tag is new, what was logged before may fit it too. The assistant looks
 * through that entry by entry and shows what it found together, for one yes.
 * Nothing gets the tag without that.
 *
 * The rows of `tag_looks` that wait are the list of work (`startLook` in tags.ts
 * makes them), so a look goes on after a restart where it was.
 */

/** So many are shown at once. The next ones come up when these are answered. */
const MOST_FOUND = 200;
/** An entry this long has said what it is about, and all of it has to fit into what a model takes at once. */
const MOST_TOLD = 12_000;
/** Enough to know an entry again, and to see why it was found. */
const SHOWN = 400;

/** What was done with something, for an entry that has no words for it. */
const DONE: readonly (readonly [LinkRole, string])[] = [
  ["read", "Read"],
  ["watched", "Watched"],
  ["listened", "Listened to"],
  ["played", "Played"],
  ["ate", "Ate"],
  ["drank", "Drank"],
  ["at", "At"],
  ["with", "With"],
];

type Look = typeof tagLooks.$inferSelect;

interface TellingLink {
  role: LinkRole;
  thing: KnownThing;
  creators: string[];
}

type TellingValue = Pick<TagValueDTO, "tag" | "name" | "words" | "thing" | "set">;

/**
 * What an entry tells, for a tag to be held against: its words, and where they
 * do not say so, what was read, eaten and so on, and what the tags it has say
 * more about. One that the assistant made of a note has all of that in the
 * note's own words.
 */
export function toldBy({ title, body, links, values, isNote }: { title: string | null; body: string | null; links: readonly TellingLink[]; values: readonly TellingValue[]; isNote: boolean }): string {
  const own = body && title && (isNote || body.toLowerCase().includes(title.toLowerCase())) ? body : [title, body].filter(Boolean).join("\n");
  if (isNote && own) return own;
  const said = new Set(words(own));
  // "Dana" stands for Dana Whitfield. "The" does not stand for The Bear.
  const isSaid = (name: string, kind?: ThingKind) => (kind === "person" ? words(name).slice(0, 1) : words(name)).every((word) => said.has(word));
  const done = DONE.flatMap(([role, did]) => {
    const its = links.filter((link) => link.role === role && !isSaid(link.thing.name, link.thing.kind));
    return its.length > 0 ? [`${did} ${listed(its.map(({ thing, creators }) => (creators.length > 0 ? `${thing.name} by ${listed(creators)}` : thing.name)))}.`] : [];
  });
  // "gift. What it is: Wool blanket. To: Mom." And the same over again for what else was given.
  const more = values.filter((value) => !isSaid(valueText(value), value.thing?.kind));
  const detailed = [...Map.groupBy(more, ({ tag, set }) => `${set} ${tag}`).values()].map((its) => [its[0]?.tag, ...its.map((value) => `${value.name}: ${valueText(value)}`)].join(". ").concat("."));
  return [own, [...done, ...detailed].join(" ")].filter(Boolean).join("\n");
}

interface Told {
  text: string;
  day: string | null;
  links: TellingLink[];
}

async function toldIn(db: DbOrTx, ownerId: string, ids: readonly string[]): Promise<Map<string, Told>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({ id: entries.id, title: entries.title, body: entries.body, day: entries.day, isNote: sql<boolean>`exists (select 1 from entry_sources as s where s.entry_id = entries.id and s.note_id is not null)` })
    .from(entries)
    .where(and(eq(entries.ownerId, ownerId), isOneOf(entries.id, ids)));
  const links = await db
    .select({ entryId: entryLinks.entryId, role: entryLinks.role, id: things.id, kind: things.kind, name: things.name, aliases: things.aliases, placeId: things.placeId, data: things.data })
    .from(entryLinks)
    .innerJoin(things, and(eq(things.id, entryLinks.thingId), eq(things.ownerId, ownerId)))
    .where(isOneOf(entryLinks.entryId, ids))
    .orderBy(asc(entryLinks.position), asc(entryLinks.id));
  const its = Map.groupBy(links, ({ entryId }) => entryId);
  const values = await valuesOf(db, ids);
  return new Map(
    rows.map(({ id, day, ...row }) => {
      const told = (its.get(id) ?? []).map(
        ({ entryId: _, role, data, ...thing }): TellingLink => ({ role, thing: { ...thing, located: false, medium: null, hint: null }, creators: Array.isArray(data.creators) ? data.creators.map(String) : [] }),
      );
      return [id, { text: toldBy({ ...row, links: told, values: values.get(id) ?? [] }), day, links: told }];
    }),
  );
}

// ---------------------------------------------------------------------------
// Looking
// ---------------------------------------------------------------------------

/** It fits all the same when nothing can be made of what it says for the details. */
const orNoDetails = (problem: unknown) => {
  if (problem instanceof AssistantProblem && !problem.away) return [];
  throw problem;
};

/** Says of the looks that are through that they are. */
const finishLooks = (db: DbOrTx) =>
  db.execute(sql`
    update tags as t set looked_at = now()
    where t.looked_at is null and t.look_of > 0 and not exists (select 1 from tag_looks as l where l.tag_id = t.id and l.state = 'waiting')`);

/**
 * Looks at one entry that waits, for all the tags it is to be held against.
 * One the model can make nothing of does not fit.
 *
 * Like `readNext`, this takes the next one whoever owns it. Everything after
 * that names the owner.
 */
export async function lookNext(db: Db, assistant: Assistant): Promise<"nothing" | "done" | "away"> {
  const next = await db.execute<{ entry_id: string; owner_id: string }>(sql`
    select l.entry_id, l.owner_id from tag_looks as l join entries as e on e.id = l.entry_id
    where l.state = 'waiting' order by e.day desc nulls last, e.id limit 1`);
  const [row] = next.rows;
  if (!row) {
    // The last one of a look may have been deleted.
    await finishLooks(db);
    return "nothing";
  }
  const { entry_id: entryId, owner_id: ownerId } = row;
  const waiting = and(eq(tagLooks.entryId, entryId), eq(tagLooks.state, "waiting"));
  // Its note may have been read since, with the tag among those there are.
  await db.delete(tagLooks).where(and(waiting, sql`exists (select 1 from tags as t where t.id = tag_looks.tag_id and ${isSettled("t", "tag_looks.entry_id")})`));
  const asked = await db.select({ id: tags.id, name: tags.name, about: tags.about }).from(tagLooks).innerJoin(tags, and(eq(tags.id, tagLooks.tagId), eq(tags.ownerId, ownerId))).where(waiting);
  const fitting = new Map<string, Awaited<ReturnType<typeof readDetails>>>();
  // Deleted while it is being looked at, it goes no further.
  const asking = askingWhile(assistant, async () => (await db.$count(entries, and(eq(entries.id, entryId), eq(entries.ownerId, ownerId)))) > 0);
  try {
    const told = (await toldIn(db, ownerId, [entryId])).get(entryId);
    const text = told?.text.slice(0, MOST_TOLD) ?? "";
    if (text !== "" && asked.length > 0) {
      const names = asked.map(({ name }) => name);
      const own = await tagsInUse(db, ownerId, names);
      for (const name of await whichFit(asking, text, names, own, { isTitled: told?.links.some(({ thing }) => thing.kind === "work") })) {
        const its = withDetails(name, own);
        fitting.set(name, its ? await readDetails(asking, text, its).catch(orNoDetails) : []);
      }
    }
  } catch (error) {
    if (error instanceof AssistantProblem && error.away) return "away";
    // Never what the entry says.
    if (!(error instanceof NoLongerThere)) console.error("an older entry could not be held against a tag:", error instanceof AssistantProblem ? (error.detail ?? error.message) : error);
  }
  for (const { id, name, about } of asked) {
    const says = fitting.get(name)?.map(({ tag: _, ...said }) => said);
    // When the tag says something else by now, it is another question, and this one still waits for its answer.
    const still = and(waiting, eq(tagLooks.tagId, id), sql`exists (select 1 from tags where tags.id = ${id} and tags.about is not distinct from ${about})`);
    await (says ? db.update(tagLooks).set({ state: "fits", says }).where(still) : db.delete(tagLooks).where(still));
  }
  await finishLooks(db);
  return "done";
}

// ---------------------------------------------------------------------------
// What came of it
// ---------------------------------------------------------------------------

const tagCalled = async (db: DbOrTx, ownerId: string, name: string) =>
  (await db.select({ id: tags.id, name: tags.name, about: tags.about, byHand: tags.byHand, lookOf: tags.lookOf, lookedAt: tags.lookedAt }).from(tags).where(and(eq(tags.ownerId, ownerId), sql`lower(${tags.name}) = lower(${name})`)))[0];

/** One that is left to you is not looked for, and "Japan 2018" takes nothing new, unless you say what it is for. */
const canLook = (tag: { name: string; about: string | null; byHand: boolean }) => !tag.byHand && (tag.about !== null || !isOver(tag));

/** How far the assistant is with looking for older entries that a tag fits, and what it found. Null when there is no such tag. */
export async function lookFor(db: Db, ownerId: string, name: string): Promise<TagLookDTO | null> {
  const tag = await tagCalled(db, ownerId, name);
  if (!tag) return null;
  const its = (state: SQL) => and(eq(tagLooks.tagId, tag.id), state);
  const [waiting, offered] = [its(eq(tagLooks.state, "waiting")), its(isOffered)];
  const [left, all, rows] = await Promise.all([
    db.$count(tagLooks, waiting),
    db.$count(tagLooks, offered),
    db
      .select({ id: entries.id, day: entries.day, precision: entries.datePrecision, says: tagLooks.says })
      .from(tagLooks)
      .innerJoin(entries, eq(entries.id, tagLooks.entryId))
      .where(offered)
      .orderBy(...newestFirst)
      .limit(MOST_FOUND),
  ]);
  const told = await toldIn(db, ownerId, rows.map(({ id }) => id));
  return {
    can: canLook(tag),
    of: tag.lookOf,
    seen: tag.lookOf - left,
    lookedAt: tag.lookedAt?.toISOString() ?? null,
    found: rows.map(({ id, day, precision, says }): OlderEntryDTO => ({ id, date: formatEntryDate(day, precision), precision, says: (told.get(id)?.text ?? "").slice(0, SHOWN), details: says.map(({ detail, words: said, set = 0 }) => ({ name: detail, words: said, set })) })),
    more: all - rows.length,
  };
}

/** The tags with older entries to say yes or no to, once the assistant is through with looking for them. */
export const olderOffers = async (db: Db, ownerId: string): Promise<{ tag: string; entries: number }[]> =>
  (await listTags(db, ownerId, sql`tags.looked_at is not null and exists (select 1 from tag_looks where tag_looks.tag_id = tags.id and ${isOffered})`)).map(({ name, older }) => ({ tag: name, entries: older }));

/** Has the assistant look through what was logged so far, because you ask for it. While it is at it, asking again changes nothing. */
export const lookAgain = (db: Db, ownerId: string, name: string): Promise<boolean> =>
  db.transaction(async (tx) => {
    const tag = await tagCalled(tx, ownerId, name);
    if (!tag) return false;
    if (!canLook(tag)) throw new SaveProblem(409, tag.byHand ? "Only you put this tag on, so it is not looked for." : "Say what this tag is for first. Then it can be looked for.");
    if ((await tx.$count(tagLooks, and(eq(tagLooks.tagId, tag.id), eq(tagLooks.state, "waiting")))) === 0) await startLook(tx, tag);
    return true;
  });

/**
 * Puts the tag on the ones it fits, with what they say for its details, and
 * remembers the others so that they are not offered again. Or takes that back.
 * The answer names the ones that have the tag because of this, or had it because
 * of what is taken back. Null when there is no such tag.
 */
export const answerOlder = (db: Db, ownerId: string, name: string, said: z.output<typeof olderAnswer>): Promise<TagManyDTO | null> =>
  db.transaction(async (tx) => {
    const tag = await tagCalled(tx, ownerId, name);
    if (!tag) return null;
    const among = (ids: readonly string[], ...states: Look["state"][]) => and(eq(tagLooks.tagId, tag.id), isOneOf(tagLooks.entryId, ids), inArray(tagLooks.state, states));
    const theseOf = (ids: readonly string[], ...states: Look["state"][]) =>
      tx
        .select({ id: tagLooks.entryId, says: tagLooks.says, state: tagLooks.state, isOffered: sql<boolean>`${isOffered}`, hasIt: sql<boolean>`exists (select 1 from taggings as g where g.tag_id = tag_looks.tag_id and g.target_type = 'entry' and g.target_id = tag_looks.entry_id)` })
        .from(tagLooks)
        .where(among(ids, ...states));

    if ("back" in said) {
      const rows = await theseOf(said.back, "yes", "no");
      // One that you said no to and then tagged yourself stays that way.
      const ids = rows.filter(({ state, hasIt }) => state === "yes" || !hasIt).map(({ id }) => id);
      if (ids.length > 0) await tagEntries(tx, ownerId, tag.name, { entries: ids, on: false }, { asBefore: true });
      await tx.update(tagLooks).set({ state: "fits" }).where(among(ids, "yes", "no"));
      return { name: tag.name, changed: rows.filter(({ state }) => state === "yes").map(({ id }) => id) };
    }

    const left = (await theseOf(said.leave, "fits")).filter((row) => row.isOffered).map(({ id }) => id);
    if (left.length > 0) await tagEntries(tx, ownerId, tag.name, { entries: left, on: false });
    await tx.update(tagLooks).set({ state: "no" }).where(among(left, "fits"));

    const offered = await theseOf(said.put, "fits");
    const got = offered.length > 0 ? ((await tagEntries(tx, ownerId, tag.name, { entries: offered.map(({ id }) => id), on: true }))?.changed ?? []) : [];
    await tx.update(tagLooks).set({ state: "yes" }).where(among(got, "fits"));
    await sayDetails(tx, ownerId, tag, offered.filter(({ id, says }) => got.includes(id) && says.length > 0));
    // The same answer once more, because the first one was lost on its way, says the same.
    const on = await theseOf(said.put, "yes");
    return { name: tag.name, changed: on.map(({ id }) => id) };
  });

/** Fills in what entries say for the details of the tag they just got. A name is whoever goes by it on that entry, or else in the log. */
async function sayDetails(tx: DbOrTx, ownerId: string, tag: { id: string; name: string }, saying: readonly { id: string; says: Look["says"] }[]): Promise<void> {
  if (saying.length === 0) return;
  const mine = await knownThings(tx, ownerId);
  const byId = new Map(mine.map((thing) => [thing.id, thing]));
  const told = await toldIn(tx, ownerId, saying.map(({ id }) => id));
  for (const { id, says } of saying) {
    const its = told.get(id);
    const linked = (its?.links ?? []).map(({ thing }) => thing);
    const decided = its?.day ? await decisions(tx, ownerId, its.day) : {};
    const values = says.flatMap((one) => {
      const { detail, kind, words: name, set = 0 } = one;
      const on = kind === "words" ? null : resolveName(linked, { kind, name, placeId: null }, undefined);
      return on?.type === "known" ? [{ tag: tag.name, detail, thingId: on.thing.id, set }] : tieDetails([{ ...one, tag: tag.name }], [], mine, decided);
    });
    await saveValues(tx, ownerId, id, values.map((value) => tagValueSave.parse(value)), byId, tag.id);
  }
}
