import {
  asksAboutNew,
  belongsOn,
  formatEntryDate,
  formatPartialDate,
  type ListDTO,
  type ListItemDTO,
  type ListPageDTO,
  type listItemAdd,
  type listItemChange,
  type listSave,
  parsePartialDate,
  type RankOfferDTO,
  type Reaction,
  type ThingHit,
  type ThingSummary,
  type TickOfferDTO,
} from "@forget-me-not/schema";
import { and, asc, desc, eq, inArray, isNotNull, ne, or, type SQL, sql } from "drizzle-orm";
import { type AnyPgColumn, alias } from "drizzle-orm/pg-core";
import type { z } from "zod";
import type { Db, DbOrTx } from "./db/client.ts";
import { comparisons, entries, entryLinks, listItems, lists, notes, taggings, tags, things } from "./db/schema.ts";
import { settleNotes } from "./placing.ts";
import { countsForItsKind, newestFirst, tagsOfThing, thingHits } from "./queries.ts";
import { type Answer, middleOf, nextAgainst, outdated, type Range, rangeOf } from "./ranking.ts";
import { getTag, tagNamed } from "./tags.ts";
import { addThings, type NamedThing, SaveProblem } from "./things.ts";

/** Lists of things. Every function here is scoped to one owner. Nothing reads or writes across accounts. */

/** More than anyone looks through, and few enough to send in one go. */
const MOST_ITEMS = 1000;

/** How many items to say that one may be compared with, for when you cannot say about the first. */
const MOST_AGAINST = 4;

/** The lists where you are asked what goes where. On one with things still to do, the order is only by hand. */
const ranksByAsking = and(eq(lists.ranked, true), eq(lists.ticksOff, false));

/** Stands in for a thing where a list has only words. */
export const lineAsThing = (itemId: string, line: string | null): ThingSummary => ({ id: itemId, kind: "work", name: line ?? "" });
export const lineAsHit = (itemId: string, line: string | null): ThingHit => ({
  ...lineAsThing(itemId, line),
  place: null,
  last: null,
  times: 0,
  reaction: null,
  progress: null,
  cover: null,
  medium: null,
  lists: [],
});

/** On a list that ticks off, what is done is counted by itself. Elsewhere being done means nothing. */
const isDone = sql`(${lists.ticksOff} and ${listItems.doneOn} is not null)`;

/** How much there is on a list that fills itself: every thing that an entry with its tag tells of, and whatever else has that. */
const TAGGED = sql<number>`(select coalesce(sum(greatest(1, (select count(distinct v."set") from tagging_values as v where v.tag_id = ${taggings.tagId} and v.target_type = ${taggings.targetType} and v.target_id = ${taggings.targetId}))), 0)::int
  from ${taggings} left join ${entries} on ${taggings.targetType} = 'entry' and ${entries.id} = ${taggings.targetId}
  where ${taggings.tagId} = ${lists.tagId} and (${taggings.targetType} = 'thing' or ${entries.status} = 'confirmed'))`;

/** Your lists by name, optionally only the ones that fit. */
export async function listLists(db: DbOrTx, ownerId: string, where?: SQL): Promise<ListDTO[]> {
  const rows = await db
    .select({
      list: lists,
      tag: sql<string | null>`(select ${tags.name} from ${tags} where ${tags.id} = ${lists.tagId})`,
      count: sql<number>`case when ${lists.tagId} is null then (count(${listItems.id}) filter (where not ${isDone}))::int else ${TAGGED} end`,
      done: sql<number>`(count(${listItems.id}) filter (where ${isDone}))::int`,
    })
    .from(lists)
    .leftJoin(listItems, eq(listItems.listId, lists.id))
    .where(and(eq(lists.ownerId, ownerId), where))
    .groupBy(lists.id)
    .orderBy(sql`lower(${lists.name})`);
  return rows.map(({ list, tag, count, done }) => ({
    id: list.id,
    name: list.name,
    description: list.description,
    ranked: list.ranked,
    ticksOff: list.ticksOff,
    suggests: list.suggests,
    tag,
    count,
    done,
  }));
}

/**
 * You were there, ate it, or watched or read it to the end. Reading a chapter
 * does not finish a book, and an episode does not finish a show unless you said so.
 */
const wasDone = and(
  countsForItsKind,
  sql`coalesce(${entryLinks.detail} ->> 'progress', case when ${things.data} ->> 'medium' = 'tv' then 'continued' else 'finished' end) in ('finished', 'abandoned')`,
);

/** Entries that may have finished something on a list that ticks off, since it was put there. The latest entry of each comes first. */
function mayHaveDone(ownerId: string, where: SQL | undefined) {
  return and(
    eq(lists.ownerId, ownerId),
    eq(lists.ticksOff, true),
    sql`${listItems.doneOn} is null`,
    eq(entries.status, "confirmed"),
    sql`${entries.createdAt} > ${listItems.createdAt}`,
    sql`${entries.id} <> all(${listItems.notBy})`,
    wasDone,
    where,
  );
}

/** What the entries of a day may have finished, to ask about. Nothing is ticked off on its own. */
export async function tickOffers(db: Db, ownerId: string, day: string): Promise<TickOfferDTO[]> {
  const rows = await db
    .selectDistinctOn([listItems.id], {
      itemId: listItems.id,
      listId: lists.id,
      listName: lists.name,
      thingId: things.id,
      kind: things.kind,
      name: things.name,
      entryId: entries.id,
    })
    .from(listItems)
    .innerJoin(lists, eq(lists.id, listItems.listId))
    .innerJoin(things, eq(things.id, listItems.thingId))
    .innerJoin(entryLinks, eq(entryLinks.thingId, things.id))
    .innerJoin(entries, eq(entries.id, entryLinks.entryId))
    .where(mayHaveDone(ownerId, and(eq(entries.day, day), eq(entries.datePrecision, "day"))))
    .orderBy(listItems.id, ...newestFirst);
  return rows
    .map((row) => ({
      list: { id: row.listId, name: row.listName },
      itemId: row.itemId,
      thing: { id: row.thingId, kind: row.kind, name: row.name },
      entryId: row.entryId,
    }))
    .sort((a, b) => a.thing.name.localeCompare(b.thing.name) || a.list.name.localeCompare(b.list.name));
}

/**
 * What to ask on a day about your ranked lists: where something from that day
 * goes, and whether what is there already should move now that you did it again.
 * On a day with neither, now and then, one question about a provisional place.
 */
export async function rankOffers(db: Db, ownerId: string, day: string): Promise<RankOfferDTO[]> {
  const rows = await db
    .selectDistinctOn([lists.id, things.id], {
      listId: lists.id,
      listName: lists.name,
      suggests: lists.suggests,
      itemId: listItems.id,
      thingId: things.id,
      kind: things.kind,
      name: things.name,
      data: things.data,
      tags: tagsOfThing,
      entryId: entries.id,
      reaction: sql<Reaction | null>`${entryLinks.detail} ->> 'reaction'`,
      had: sql<boolean>`exists (select 1 from entry_links as had where had.entry_id = ${entries.id} and had.role in ('ate', 'drank'))`,
    })
    .from(entries)
    .innerJoin(entryLinks, eq(entryLinks.entryId, entries.id))
    .innerJoin(things, eq(things.id, entryLinks.thingId))
    .innerJoin(lists, eq(lists.ownerId, entries.ownerId))
    .leftJoin(listItems, and(eq(listItems.listId, lists.id), eq(listItems.thingId, things.id)))
    .where(
      and(
        eq(entries.ownerId, ownerId),
        eq(entries.day, day),
        eq(entries.datePrecision, "day"),
        eq(entries.status, "confirmed"),
        ranksByAsking,
        ne(things.kind, "person"),
        sql`${things.data} -> 'routine' is distinct from 'true'`,
        wasDone,
        // Compared here, where the times keep their full precision.
        or(
          and(sql`${listItems.id} is null`, sql`${entries.createdAt} > ${lists.createdAt}`, sql`${things.id} <> all(${lists.leaveOut})`),
          and(
            sql`${entries.createdAt} > ${listItems.placedAt}`,
            sql`exists (select 1 from ${listItems} as other where other.list_id = ${lists.id} and other.thing_id <> ${things.id})`,
          ),
        ),
      ),
    )
    .orderBy(lists.id, things.id, ...newestFirst);

  const offers = rows
    .filter(({ itemId, suggests, kind, name, data, tags, had }) => {
      if (itemId) return true;
      if (!asksAboutNew(suggests)) return false;
      // Somewhere of no known kind is taken for a restaurant only when you had something there.
      if (suggests.category && !data.category && !had) return false;
      return belongsOn(suggests, { kind, name, data, tags });
    })
    .map(
      (row): RankOfferDTO => ({
        list: { id: row.listId, name: row.listName },
        thing: { id: row.thingId, kind: row.kind, name: row.name },
        why: row.itemId ? "again" : "new",
        itemId: row.itemId,
        entryId: row.entryId,
        reaction: row.reaction,
      }),
    )
    .sort((a, b) => a.thing.name.localeCompare(b.thing.name) || a.list.name.localeCompare(b.list.name));
  if (offers.length > 0) return offers;
  const unsettled = await toSettle(db, ownerId, day);
  return unsettled ? [unsettled] : [];
}

/** The provisional place that was left alone the longest. Only for a day that is about now, and not when you were at your rankings a moment ago. */
async function toSettle(db: Db, ownerId: string, day: string): Promise<RankOfferDTO | null> {
  const mine = and(eq(lists.ownerId, ownerId), ranksByAsking);
  const rows = await db
    .select({ itemId: listItems.id, listId: lists.id, listName: lists.name, thingId: things.id, kind: things.kind, name: things.name })
    .from(listItems)
    .innerJoin(lists, eq(lists.id, listItems.listId))
    .innerJoin(things, eq(things.id, listItems.thingId))
    .where(
      and(
        mine,
        eq(listItems.provisional, true),
        sql`${day}::date >= (now() at time zone 'utc')::date - 1`,
        sql`not exists (${db
          .select({ one: sql`1` })
          .from(alias(listItems, "touched"))
          .innerJoin(alias(lists, "its"), sql`its.id = touched.list_id`)
          .where(sql`its.owner_id = ${ownerId} and its.ranked and not its.ticks_off and touched.placed_at > now() - interval '12 hours'`)})`,
      ),
    )
    .orderBy(asc(listItems.placedAt), asc(listItems.id))
    .limit(10);
  const orders = new Map<string, Order>();
  for (const { itemId, listId, listName, thingId, kind, name } of rows) {
    const order = orders.get(listId) ?? (await readOrder(db, ownerId, listId));
    orders.set(listId, order);
    // What was found out since may have settled it.
    if (against(order, thingId).length === 0) continue;
    return { list: { id: listId, name: listName }, thing: { id: thingId, kind, name }, why: "settle", itemId, entryId: null, reaction: null };
  }
  return null;
}

/** A list in its order, with how you found each thing on it, and your answers about which was better, the latest first. */
interface Order {
  /** Plain words have a place as well, but nothing is asked about them. Their `id` is that of the item. */
  items: { itemId: string; id: string; reaction: Reaction | null; isLine: boolean }[];
  answers: { winner: string; loser: string }[];
}

const answersOf = (db: DbOrTx, listId: string) =>
  db
    .select({ winner: comparisons.winnerId, loser: comparisons.loserId })
    .from(comparisons)
    .where(eq(comparisons.listId, listId))
    .orderBy(desc(comparisons.createdAt), desc(comparisons.id));

const inOrder = ({ itemId, thingId }: { itemId: string; thingId: string | null }, reaction: Reaction | null): Order["items"][number] => ({
  itemId,
  id: thingId ?? itemId,
  reaction,
  isLine: thingId === null,
});

async function readOrder(db: DbOrTx, ownerId: string, listId: string): Promise<Order> {
  const rows = await db
    .select({ itemId: listItems.id, thingId: listItems.thingId, reaction: listItems.reaction })
    .from(listItems)
    .where(eq(listItems.listId, listId))
    .orderBy(asc(listItems.position), asc(listItems.id));
  const ids = rows.flatMap(({ thingId }) => thingId ?? []);
  const hits = ids.length > 0 ? await thingHits(db, ownerId, { where: inArray(things.id, ids), limit: ids.length }) : [];
  const said = new Map(hits.map(({ id, reaction }) => [id, reaction]));
  return { items: rows.map((row) => inOrder(row, said.get(row.thingId ?? "") ?? row.reaction)), answers: await answersOf(db, listId) };
}

/** The places something can still take among the others, by how you found it and what you answered. */
function placesFor({ items, answers: all }: Order, thingId: string) {
  const others = items.filter(({ id }) => id !== thingId);
  const answers = all.flatMap(({ winner, loser }): Answer[] =>
    winner === thingId ? [{ other: loser, better: true }] : loser === thingId ? [{ other: winner, better: false }] : [],
  );
  return { others, answers, range: rangeOf(others, items.find(({ id }) => id === thingId)?.reaction ?? null, answers) };
}

/** The items to compare something with, the most telling first. */
function against(order: Order, thingId: string): string[] {
  const { others, range } = placesFor(order, thingId);
  const itemOf = new Map(others.filter(({ isLine }) => !isLine).map(({ id, itemId }) => [id, itemId]));
  return nextAgainst(others, range).flatMap((id) => itemOf.get(id) ?? []);
}

/** One list with everything on it, in its order. */
export async function getList(db: Db, ownerId: string, listId: string): Promise<ListPageDTO | null> {
  const [list] = await listLists(db, ownerId, eq(lists.id, listId));
  if (!list) return null;
  if (list.tag !== null) return { ...list, items: [], tagged: await getTag(db, ownerId, list.tag) };

  const friend = alias(things, "friend");
  const rows = await db
    .select({
      item: listItems,
      data: things.data,
      tags: tagsOfThing,
      friendId: friend.id,
      friendName: friend.name,
      entryDay: entries.day,
      entryPrecision: entries.datePrecision,
    })
    .from(listItems)
    .leftJoin(things, eq(things.id, listItems.thingId))
    .leftJoin(friend, eq(friend.id, listItems.suggestedBy))
    .leftJoin(entries, eq(entries.id, listItems.doneEntryId))
    .where(eq(listItems.listId, listId))
    .orderBy(asc(listItems.position), asc(listItems.id))
    .limit(MOST_ITEMS);
  if (rows.length === 0) return { ...list, items: [], tagged: null };

  const thingIds = rows.flatMap(({ item }) => item.thingId ?? []);
  const asks = list.ranked && !list.ticksOff;
  const [hits, answers, maybe] = await Promise.all([
    thingHits(db, ownerId, { where: inArray(things.id, thingIds), limit: MOST_ITEMS }),
    asks && rows.some(({ item }) => item.provisional) ? answersOf(db, listId) : [],
    list.ticksOff
      ? db
          .selectDistinctOn([listItems.id], { itemId: listItems.id, entryId: entries.id, day: entries.day, precision: entries.datePrecision })
          .from(listItems)
          .innerJoin(lists, eq(lists.id, listItems.listId))
          .innerJoin(things, eq(things.id, listItems.thingId))
          .innerJoin(entryLinks, eq(entryLinks.thingId, things.id))
          .innerJoin(entries, eq(entries.id, entryLinks.entryId))
          .where(mayHaveDone(ownerId, eq(lists.id, listId)))
          .orderBy(listItems.id, ...newestFirst)
      : [],
  ]);
  const hitOf = new Map(hits.map((hit) => [hit.id, hit]));
  const maybeOf = new Map(maybe.map((row) => [row.itemId, { date: formatEntryDate(row.day, row.precision), entryId: row.entryId }]));
  const reactionTo = ({ thingId, reaction }: (typeof rows)[number]["item"]) => hitOf.get(thingId ?? "")?.reaction ?? reaction;
  const order: Order = { items: rows.map(({ item }) => inOrder({ itemId: item.id, thingId: item.thingId }, reactionTo(item))), answers };

  const items = rows.flatMap(({ item, data, tags, friendId, friendName, entryDay, entryPrecision }): ListItemDTO[] => {
    const { thingId, line } = item;
    const thing = thingId === null ? lineAsHit(item.id, line) : hitOf.get(thingId);
    if (!thing) return [];
    // The entry may have been moved to another day since. One without a date says nothing about when, so what was put down then stays.
    const [on, precision] = entryDay && entryPrecision && entryPrecision !== "unknown" ? [entryDay, entryPrecision] : [item.doneOn, item.donePrecision];
    return [
      {
        id: item.id,
        line,
        thing,
        data: data ?? {},
        tags,
        note: item.note,
        suggestedBy: friendId && friendName ? { id: friendId, kind: "person", name: friendName } : null,
        addedAt: item.createdAt.toISOString(),
        done: on && precision ? { date: formatPartialDate(on, precision), entryId: item.doneEntryId } : null,
        maybeDone: maybeOf.get(item.id) ?? null,
        reaction: reactionTo(item),
        against: asks && item.provisional && thingId ? against(order, thingId).slice(0, MOST_AGAINST) : [],
      },
    ];
  });
  return { ...list, items, tagged: null };
}

/** Saves a list's name and how it behaves. What is on it stays. The app makes up the id, so this can be sent again. `noteId` is the note that asked for it. */
export async function saveList(db: DbOrTx, ownerId: string, listId: string, input: z.output<typeof listSave>, noteId: string | null = null): Promise<void> {
  await db.transaction(async (tx) => {
    const [twin] = await tx
      .select({ name: lists.name })
      .from(lists)
      .where(and(eq(lists.ownerId, ownerId), ne(lists.id, listId), sql`lower(${lists.name}) = lower(${input.name})`));
    if (twin) throw new SaveProblem(409, `You already have a list called "${twin.name}".`);
    const [before] = await tx.select({ tagId: lists.tagId, items: sql<number>`(select count(*)::int from ${listItems} where ${listItems.listId} = ${listId})` }).from(lists).where(and(eq(lists.id, listId), eq(lists.ownerId, ownerId)));
    if (input.tag !== undefined && before && before.items > 0) throw new SaveProblem(409, `There are things on "${input.name}" already. Make a new list for what is tagged #${input.tag}.`);
    const tagId = input.tag === undefined ? (before?.tagId ?? null) : (await tagNamed(tx, ownerId, input.tag)).id;
    // One that fills itself has no order of its own, and nothing on it to tick off.
    const how = tagId === null ? { ranked: input.ranked, ticksOff: input.ticksOff, suggests: input.suggests ?? null } : { ranked: false, ticksOff: false, suggests: null };
    const fields = { name: input.name, description: input.description || null, tagId, ...how };
    const made = await tx.insert(lists).values({ id: listId, ownerId, noteId, ...fields }).onConflictDoNothing({ target: lists.id }).returning({ id: lists.id });
    if (made[0]) return;
    const changed = await tx
      .update(lists)
      .set(fields)
      .where(and(eq(lists.id, listId), eq(lists.ownerId, ownerId)))
      .returning({ id: lists.id });
    if (!changed[0]) throw new SaveProblem(404, "No such list.");
  });
}

/** Remembers that something does not go on a list, so that it is not offered for it again. */
export async function leaveOut(db: Db, ownerId: string, listId: string, thingId: string): Promise<void> {
  const changed = await db
    .update(lists)
    .set({ leaveOut: sql`array_append(array_remove(${lists.leaveOut}, ${thingId}), ${thingId})` })
    .where(and(eq(lists.id, listId), eq(lists.ownerId, ownerId)))
    .returning({ id: lists.id });
  if (!changed[0]) throw new SaveProblem(404, "No such list.");
}

/** Deletes a list. What was on it stays in the log. */
export async function deleteList(db: Db, ownerId: string, listId: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const asking = await notesAsking(tx, ownerId, eq(listItems.listId, listId), listId);
    const gone = await tx.delete(lists).where(and(eq(lists.id, listId), eq(lists.ownerId, ownerId))).returning({ id: lists.id });
    await settleNotes(tx, ownerId, asking, "dismiss");
    return gone.length > 0;
  });
}

/**
 * The notes that put something on a list, or asked for the list itself. One
 * that asked for nothing else has nothing left to say once that is gone, and
 * goes with it. The notes are taken before the list, in the order that reading
 * a note takes them too.
 */
async function notesAsking(tx: DbOrTx, ownerId: string, items: SQL, listId?: string): Promise<string[]> {
  const forItems = inArray(notes.id, tx.select({ id: listItems.noteId }).from(listItems).where(items));
  const rows = await tx
    .select({ id: notes.id })
    .from(notes)
    .where(and(eq(notes.ownerId, ownerId), listId ? or(forItems, inArray(notes.id, tx.select({ id: lists.noteId }).from(lists).where(eq(lists.id, listId)))) : forItems))
    .orderBy(asc(notes.id))
    .for("update");
  return rows.map(({ id }) => id);
}

/** Changes to one list go one after the other, so that no two of them work out positions at once. */
async function lockList(tx: DbOrTx, ownerId: string, listId: string) {
  const [list] = await tx
    .select({ id: lists.id, name: lists.name, ranked: lists.ranked, tagId: lists.tagId, asks: sql<boolean>`${ranksByAsking}` })
    .from(lists)
    .where(and(eq(lists.id, listId), eq(lists.ownerId, ownerId)))
    .for("update");
  if (!list) throw new SaveProblem(404, "No such list.");
  return list;
}

/** The same words are on a list once, whether by themselves or as the name of something. */
async function checkLine(tx: DbOrTx, listId: string, itemId: string, line: string): Promise<void> {
  const [there] = await tx
    .select({ words: sql<string>`coalesce(${listItems.line}, ${things.name})` })
    .from(listItems)
    .leftJoin(things, eq(things.id, listItems.thingId))
    .where(and(eq(listItems.listId, listId), ne(listItems.id, itemId), sql`lower(coalesce(${listItems.line}, ${things.name})) = lower(${line})`))
    .limit(1);
  if (there) throw new SaveProblem(409, `"${there.words}" is already on this list.`);
}

function checkFriend(byId: Map<string, NamedThing>, id: string | null | undefined): void {
  if (id && byId.get(id)?.kind !== "person") throw new SaveProblem(400, "suggestedBy: that is not a person in your log");
}

/** When something was done, as the columns have it. The date of the entry that did it counts more than one that was typed, if it has one. */
async function doneFields(tx: DbOrTx, ownerId: string, done: { entryId?: string | undefined; date: string } | null) {
  if (!done) return { doneOn: null, donePrecision: null, doneEntryId: null };
  if (done.entryId) {
    const [entry] = await tx
      .select({ day: entries.day, precision: entries.datePrecision })
      .from(entries)
      .where(and(eq(entries.id, done.entryId), eq(entries.ownerId, ownerId), eq(entries.status, "confirmed")));
    if (!entry) throw new SaveProblem(400, "done: that is not one of your entries");
    if (entry.day && entry.precision !== "unknown") return { doneOn: entry.day, donePrecision: entry.precision, doneEntryId: done.entryId };
  }
  const date = parsePartialDate(done.date);
  if (!date) throw new SaveProblem(400, "done: Expected YYYY, YYYY-MM or YYYY-MM-DD");
  return { doneOn: date.date, donePrecision: date.precision, doneEntryId: done.entryId ?? null };
}

/** Puts something at a place among the others: before the one that is there now. */
async function moveTo(tx: DbOrTx, listId: string, itemId: string, placeAmong: (others: string[]) => number): Promise<void> {
  const rows = await tx.select({ id: listItems.id }).from(listItems).where(eq(listItems.listId, listId)).orderBy(asc(listItems.position), asc(listItems.id));
  const order = rows.map(({ id }) => id).filter((id) => id !== itemId);
  order.splice(placeAmong(order), 0, itemId);
  await tx.execute(sql`update ${listItems} set position = wanted.at from unnest(${sql.param(order)}::uuid[]) with ordinality as wanted(id, at)
    where ${listItems.id} = wanted.id and ${listItems.position} <> wanted.at`);
}

const markPlaced = (tx: DbOrTx, itemId: string, provisional: boolean) =>
  tx
    .update(listItems)
    .set({ provisional, placedAt: sql`now()` })
    .where(eq(listItems.id, itemId));

/**
 * Gives something the best place that agrees with what is known about it, and
 * marks it provisional when others would agree as well. By default that is the
 * middle of them.
 */
async function placeByAnswers(
  tx: DbOrTx,
  ownerId: string,
  listId: string,
  item: { id: string; thingId: string },
  best: ((range: Range) => number) | null = middleOf,
): Promise<void> {
  const { range } = placesFor(await readOrder(tx, ownerId, listId), item.thingId);
  if (best) await moveTo(tx, listId, item.id, () => best(range));
  await markPlaced(tx, item.id, range.from < range.to);
}

/** Forgets what you answered about something and others on the list: about all of them, or only these. */
const forgetAnswers = (tx: DbOrTx, listId: string, thingId: string, others?: string[]) => {
  const { winnerId, loserId } = comparisons;
  const among = (id: AnyPgColumn) => (others ? inArray(id, others) : undefined);
  return tx.delete(comparisons).where(and(eq(comparisons.listId, listId), or(and(eq(winnerId, thingId), among(loserId)), and(eq(loserId, thingId), among(winnerId)))));
};

/**
 * Keeps how you found something: with the item, and in the entry it was said
 * about. Said last, it counts more than answers that put it elsewhere.
 */
async function keepReaction(
  tx: DbOrTx,
  ownerId: string,
  listId: string,
  item: { id: string; thingId: string },
  { reaction, entryId }: { reaction: Reaction; entryId?: string | undefined },
): Promise<void> {
  await tx.update(listItems).set({ reaction }).where(eq(listItems.id, item.id));
  const { others, answers } = placesFor(await readOrder(tx, ownerId, listId), item.thingId);
  const gone = outdated(others, reaction, answers).map(({ other }) => other);
  if (gone.length > 0) await forgetAnswers(tx, listId, item.thingId, gone);
  if (!entryId) return;
  const [entry] = await tx
    .update(entries)
    .set({ updatedAt: new Date() })
    .where(and(eq(entries.id, entryId), eq(entries.ownerId, ownerId), eq(entries.status, "confirmed")))
    .returning({ id: entries.id });
  if (!entry) throw new SaveProblem(400, "found: that is not one of your entries");
  await tx
    .update(entryLinks)
    .set({ detail: sql`${entryLinks.detail} || ${JSON.stringify({ reaction })}::jsonb` })
    .where(and(eq(entryLinks.entryId, entryId), eq(entryLinks.thingId, item.thingId), ne(entryLinks.role, "mentioned")));
}

/**
 * Puts something on a list, making it first if the log does not know it yet.
 * The newest goes on top, except on a ranked list. There it goes to the end, or
 * to where the things are that you found the same, when you say how you found it.
 */
export async function addItem(
  db: DbOrTx,
  ownerId: string,
  listId: string,
  itemId: string,
  input: z.output<typeof listItemAdd>,
  by: "manual" | "note" = "manual",
): Promise<void> {
  await db.transaction(async (tx) => {
    const list = await lockList(tx, ownerId, listId);
    if (list.tagId !== null) throw new SaveProblem(400, `"${list.name}" fills itself from a tag. Whatever you tag with it is on the list.`);
    const byId = await addThings(tx, ownerId, input.newThings, by);
    const { thingId = null, line = null } = input;
    const thing = thingId === null ? null : byId.get(thingId);
    if (thing === undefined) throw new SaveProblem(400, "thingId: that is not in your log");
    checkFriend(byId, input.suggestedBy);
    const used = new Set([thingId, input.suggestedBy, ...input.newThings.map((one) => one.placeId)]);
    const unused = input.newThings.find((one) => !used.has(one.id));
    if (unused) throw new SaveProblem(400, `newThings: "${unused.name}" is not used here`);

    const [there] = await tx
      .select({ id: listItems.id })
      .from(listItems)
      .where(and(eq(listItems.listId, listId), or(eq(listItems.id, itemId), thingId === null ? undefined : eq(listItems.thingId, thingId))))
      .orderBy(sql`${listItems.id} = ${itemId} desc`);
    // The same request again, because its answer got lost on the way.
    if (there?.id === itemId) return;
    if (there) throw new SaveProblem(409, `"${thing?.name}" is already on this list.`);
    let before: Partial<Pick<typeof listItems.$inferSelect, "note" | "suggestedBy">> = {};
    if (line !== null) {
      // Milk again: the one that was ticked off gives way to it.
      const [done] = await tx
        .delete(listItems)
        .where(and(eq(listItems.listId, listId), sql`lower(${listItems.line}) = lower(${line})`, isNotNull(listItems.doneOn)))
        .returning({ note: listItems.note, suggestedBy: listItems.suggestedBy });
      before = done ?? {};
      await checkLine(tx, listId, itemId, line);
    }

    const position = list.ranked ? sql`coalesce(max(${listItems.position}), 0) + 1` : sql`coalesce(min(${listItems.position}), 0) - 1`;
    const [at] = await tx.select({ position: sql<number>`(${position})::int` }).from(listItems).where(eq(listItems.listId, listId));
    const made = await tx
      .insert(listItems)
      .values({
        id: itemId,
        listId,
        thingId,
        line,
        position: at?.position ?? 0,
        note: input.note || (before.note ?? null),
        suggestedBy: input.suggestedBy ?? before.suggestedBy ?? null,
        noteId: input.noteId ? await useNote(tx, ownerId, input.noteId) : null,
        ...(await doneFields(tx, ownerId, input.done ?? null)),
      })
      .onConflictDoNothing({ target: listItems.id })
      .returning({ id: listItems.id });
    if (!made[0]) throw new SaveProblem(409, "That could not be saved. Please try again.");
    if (input.found && list.asks && thingId !== null) {
      const item = { id: itemId, thingId };
      await keepReaction(tx, ownerId, listId, item, input.found);
      await placeByAnswers(tx, ownerId, listId, item);
    }
  });
}

/** Marks the quick note that asked for something as used. It stays so when that is taken off the list again. */
async function useNote(tx: DbOrTx, ownerId: string, noteId: string): Promise<string> {
  const mine = and(eq(notes.id, noteId), eq(notes.ownerId, ownerId));
  const [note] = await tx.select({ id: notes.id }).from(notes).where(mine);
  if (!note) throw new SaveProblem(400, "noteId: that is not one of your notes");
  await tx.update(notes).set({ status: "used" }).where(and(mine, eq(notes.status, "inbox")));
  return note.id;
}

/** Changes one thing on a list: its words when it is only that, its note, who suggested it, whether it is done, or its place in the order. */
export async function changeItem(db: DbOrTx, ownerId: string, listId: string, itemId: string, change: z.output<typeof listItemChange>): Promise<void> {
  await db.transaction(async (tx) => {
    const list = await lockList(tx, ownerId, listId);
    const here = and(eq(listItems.id, itemId), eq(listItems.listId, listId));
    const [item] = await tx
      .select({ id: listItems.id, thingId: listItems.thingId, notBy: listItems.notBy, doneEntryId: listItems.doneEntryId })
      .from(listItems)
      .where(here);
    if (!item) throw new SaveProblem(404, "That is not on this list any more.");
    // Put back after an entry ticked it off, so that entry did not do it after all.
    const notBy = change.notBy ?? (change.done === null ? item.doneEntryId : null);

    if (change.suggestedBy) {
      checkFriend(await addThings(tx, ownerId, change.newThings), change.suggestedBy);
    }
    if (change.newThings.some((one) => one.id !== change.suggestedBy)) throw new SaveProblem(400, "newThings: only who suggested it can be new");

    const { thingId } = item;
    if (change.line !== undefined) {
      if (thingId !== null) throw new SaveProblem(400, "line: this is something in your log, and its name is changed on its own page");
      await checkLine(tx, listId, itemId, change.line);
    }

    const fields = {
      ...(change.line === undefined ? {} : { line: change.line }),
      ...(change.note === undefined ? {} : { note: change.note || null }),
      ...(change.suggestedBy === undefined ? {} : { suggestedBy: change.suggestedBy }),
      ...(change.done === undefined ? {} : await doneFields(tx, ownerId, change.done)),
      ...(notBy ? { notBy: [...new Set([...item.notBy, notBy])] } : {}),
    };
    if (Object.keys(fields).length > 0) await tx.update(listItems).set(fields).where(here);

    const moved = () => new SaveProblem(409, "The list has changed since. Look again and try once more.");
    const { before, found, compared, afresh } = change;
    if (before !== undefined && before !== itemId) {
      await moveTo(tx, listId, itemId, (others) => {
        const at = before === null ? others.length : others.indexOf(before);
        if (at < 0) throw moved();
        return at;
      });
      await markPlaced(tx, itemId, false);
    }

    if (found || compared || afresh) {
      if (!list.asks) throw new SaveProblem(409, "This list is not ranked any more.");
      if (thingId === null) throw new SaveProblem(400, "Plain words are moved by hand.");
      const placed = { id: itemId, thingId };
      if (afresh) await forgetAnswers(tx, listId, thingId);
      if (found) await keepReaction(tx, ownerId, listId, placed, found);
      if (compared) {
        const [other] = await tx.select({ thingId: listItems.thingId }).from(listItems).where(and(eq(listItems.id, compared.with), eq(listItems.listId, listId)));
        if (!other?.thingId || compared.with === itemId) throw moved();
        await forgetAnswers(tx, listId, thingId, [other.thingId]);
        if (compared.was !== "same") {
          const [winnerId, loserId] = compared.was === "better" ? [thingId, other.thingId] : [other.thingId, thingId];
          await tx.insert(comparisons).values({ listId, winnerId, loserId });
        }
      }
      if (compared?.was === "same") {
        // Right after it, and that settles it.
        await moveTo(tx, listId, itemId, (others) => others.indexOf(compared.with) + 1);
        await markPlaced(tx, itemId, false);
      } else if (compared && afresh) await placeByAnswers(tx, ownerId, listId, placed, ({ from, to }) => (compared.was === "better" ? to : from));
      else await placeByAnswers(tx, ownerId, listId, placed, found || compared ? middleOf : null);
    }
    if (change.keep) await markPlaced(tx, itemId, false);
    if (change.later) await tx.update(listItems).set({ placedAt: sql`now()` }).where(here);
  });
}

/** Takes something off a list. It stays in the log. True as well when it was off already. */
export async function removeItem(db: Db, ownerId: string, listId: string, itemId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const item = and(eq(listItems.id, itemId), eq(listItems.listId, listId));
    const asking = await notesAsking(tx, ownerId, sql`${item}`);
    await lockList(tx, ownerId, listId);
    await tx.delete(listItems).where(item);
    await settleNotes(tx, ownerId, asking, "dismiss");
  });
}
