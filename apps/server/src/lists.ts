import {
  type DatePrecision,
  formatPartialDate,
  type ListDTO,
  type ListItemDTO,
  type ListPageDTO,
  type listItemAdd,
  type listItemChange,
  type listSave,
  parsePartialDate,
  type TickOfferDTO,
} from "@clio/schema";
import { and, asc, eq, inArray, ne, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { z } from "zod";
import type { Db, DbOrTx } from "./db/client.ts";
import { entries, entryLinks, listItems, lists, taggings, tags, things } from "./db/schema.ts";
import { countsForItsKind, newestFirst, thingHits } from "./queries.ts";
import { addThings, type NamedThing, SaveProblem } from "./things.ts";

/** Lists of things. Every function here is scoped to one owner. Nothing reads or writes across accounts. */

/** More than anyone looks through, and few enough to send in one go. */
const MOST_ITEMS = 1000;

/** On a list that ticks off, what is done is counted by itself. Elsewhere being done means nothing. */
const isDone = sql`(${lists.ticksOff} and ${listItems.doneOn} is not null)`;

/** Your lists by name, optionally only the ones that fit. */
export async function listLists(db: DbOrTx, ownerId: string, where?: SQL): Promise<ListDTO[]> {
  const rows = await db
    .select({
      list: lists,
      count: sql<number>`(count(${listItems.id}) filter (where not ${isDone}))::int`,
      done: sql<number>`(count(${listItems.id}) filter (where ${isDone}))::int`,
    })
    .from(lists)
    .leftJoin(listItems, eq(listItems.listId, lists.id))
    .where(and(eq(lists.ownerId, ownerId), where))
    .groupBy(lists.id)
    .orderBy(sql`lower(${lists.name})`);
  return rows.map(({ list, count, done }) => ({
    id: list.id,
    name: list.name,
    description: list.description,
    ranked: list.ranked,
    ticksOff: list.ticksOff,
    suggests: list.suggests,
    count,
    done,
  }));
}

/**
 * Entries that may have finished something on a list that ticks off, since it
 * was put there. Reading a chapter does not finish a book, and an episode does
 * not finish a show unless you said so. The latest entry of each comes first.
 */
function mayHaveDone(ownerId: string, where: SQL | undefined) {
  const progress = sql`coalesce(${entryLinks.detail} ->> 'progress', case when ${things.data} ->> 'medium' = 'tv' then 'continued' else 'finished' end)`;
  return and(
    eq(lists.ownerId, ownerId),
    eq(lists.ticksOff, true),
    sql`${listItems.doneOn} is null`,
    eq(entries.status, "confirmed"),
    sql`${entries.createdAt} > ${listItems.createdAt}`,
    sql`${entries.id} <> all(${listItems.notBy})`,
    countsForItsKind,
    sql`${progress} in ('finished', 'abandoned')`,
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

/** One list with everything on it, in its order. */
export async function getList(db: Db, ownerId: string, listId: string): Promise<ListPageDTO | null> {
  const [list] = await listLists(db, ownerId, eq(lists.id, listId));
  if (!list) return null;

  const friend = alias(things, "friend");
  const rows = await db
    .select({
      item: listItems,
      data: things.data,
      friendId: friend.id,
      friendName: friend.name,
      entryDay: entries.day,
      entryPrecision: entries.datePrecision,
    })
    .from(listItems)
    .innerJoin(things, eq(things.id, listItems.thingId))
    .leftJoin(friend, eq(friend.id, listItems.suggestedBy))
    .leftJoin(entries, eq(entries.id, listItems.doneEntryId))
    .where(eq(listItems.listId, listId))
    .orderBy(asc(listItems.position), asc(listItems.id))
    .limit(MOST_ITEMS);
  if (rows.length === 0) return { ...list, items: [] };

  const thingIds = rows.map(({ item }) => item.thingId);
  const [hits, tagRows, maybe] = await Promise.all([
    thingHits(db, ownerId, { where: inArray(things.id, thingIds), limit: MOST_ITEMS }),
    db
      .select({ thingId: taggings.targetId, name: tags.name })
      .from(taggings)
      .innerJoin(tags, eq(tags.id, taggings.tagId))
      .where(and(eq(tags.ownerId, ownerId), eq(taggings.targetType, "thing"), inArray(taggings.targetId, thingIds)))
      .orderBy(asc(tags.name)),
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
  const maybeOf = new Map(maybe.map((row) => [row.itemId, { date: formatPartialDate(row.day, row.precision), entryId: row.entryId }]));
  const tagsOf = new Map<string, string[]>();
  for (const { thingId, name } of tagRows) tagsOf.set(thingId, [...(tagsOf.get(thingId) ?? []), name]);

  const items = rows.flatMap(({ item, data, friendId, friendName, entryDay, entryPrecision }): ListItemDTO[] => {
    const thing = hitOf.get(item.thingId);
    if (!thing) return [];
    // The entry may have been moved to another day since.
    const [on, precision] = entryDay && entryPrecision ? [entryDay, entryPrecision] : [item.doneOn, item.donePrecision];
    return [
      {
        id: item.id,
        thing,
        data,
        tags: tagsOf.get(item.thingId) ?? [],
        note: item.note,
        suggestedBy: friendId && friendName ? { id: friendId, kind: "person", name: friendName } : null,
        addedAt: item.createdAt.toISOString(),
        done: on && precision ? { date: formatPartialDate(on, precision), entryId: item.doneEntryId } : null,
        maybeDone: maybeOf.get(item.id) ?? null,
      },
    ];
  });
  return { ...list, items };
}

/** Saves a list's name and how it behaves. What is on it stays. The app makes up the id, so this can be sent again. */
export async function saveList(db: Db, ownerId: string, listId: string, input: z.output<typeof listSave>): Promise<void> {
  await db.transaction(async (tx) => {
    const [twin] = await tx
      .select({ name: lists.name })
      .from(lists)
      .where(and(eq(lists.ownerId, ownerId), ne(lists.id, listId), sql`lower(${lists.name}) = lower(${input.name})`));
    if (twin) throw new SaveProblem(409, `You already have a list called "${twin.name}".`);
    const fields = {
      name: input.name,
      description: input.description || null,
      ranked: input.ranked,
      ticksOff: input.ticksOff,
      suggests: input.suggests ?? null,
    };
    const made = await tx.insert(lists).values({ id: listId, ownerId, ...fields }).onConflictDoNothing({ target: lists.id }).returning({ id: lists.id });
    if (made[0]) return;
    const changed = await tx
      .update(lists)
      .set(fields)
      .where(and(eq(lists.id, listId), eq(lists.ownerId, ownerId)))
      .returning({ id: lists.id });
    if (!changed[0]) throw new SaveProblem(404, "No such list.");
  });
}

/** Deletes a list. What was on it stays in the log. */
export async function deleteList(db: Db, ownerId: string, listId: string): Promise<boolean> {
  const gone = await db.delete(lists).where(and(eq(lists.id, listId), eq(lists.ownerId, ownerId))).returning({ id: lists.id });
  return gone.length > 0;
}

/** Changes to one list go one after the other, so that no two of them work out positions at once. */
async function lockList(tx: DbOrTx, ownerId: string, listId: string) {
  const [list] = await tx
    .select({ id: lists.id, ranked: lists.ranked })
    .from(lists)
    .where(and(eq(lists.id, listId), eq(lists.ownerId, ownerId)))
    .for("update");
  if (!list) throw new SaveProblem(404, "No such list.");
  return list;
}

function checkFriend(byId: Map<string, NamedThing>, id: string | null | undefined): void {
  if (id && byId.get(id)?.kind !== "person") throw new SaveProblem(400, "suggestedBy: that is not a person in your log");
}

/** When something was done, as the columns have it. The date of the entry that did it counts more than one that was typed. */
async function doneFields(tx: DbOrTx, ownerId: string, done: { entryId?: string | undefined; date: string } | null) {
  if (!done) return { doneOn: null, donePrecision: null, doneEntryId: null };
  if (done.entryId) {
    const [entry] = await tx
      .select({ day: entries.day, precision: entries.datePrecision })
      .from(entries)
      .where(and(eq(entries.id, done.entryId), eq(entries.ownerId, ownerId), eq(entries.status, "confirmed")));
    if (!entry) throw new SaveProblem(400, "done: that is not one of your entries");
    return { doneOn: entry.day, donePrecision: entry.precision as DatePrecision, doneEntryId: done.entryId };
  }
  const date = parsePartialDate(done.date);
  if (!date) throw new SaveProblem(400, "done: Expected YYYY, YYYY-MM or YYYY-MM-DD");
  return { doneOn: date.date, donePrecision: date.precision, doneEntryId: null };
}

/**
 * Puts something on a list, making it first if the log does not know it yet.
 * The newest goes on top, except on a ranked list, where the top has to be earned.
 */
export async function addItem(db: Db, ownerId: string, listId: string, itemId: string, input: z.output<typeof listItemAdd>): Promise<void> {
  await db.transaction(async (tx) => {
    const list = await lockList(tx, ownerId, listId);
    const byId = await addThings(tx, ownerId, input.newThings);
    const thing = byId.get(input.thingId);
    if (!thing) throw new SaveProblem(400, "thingId: that is not in your log");
    checkFriend(byId, input.suggestedBy);
    const used = new Set([input.thingId, input.suggestedBy, ...input.newThings.map((one) => one.placeId)]);
    const unused = input.newThings.find((one) => !used.has(one.id));
    if (unused) throw new SaveProblem(400, `newThings: "${unused.name}" is not used here`);

    const [there] = await tx
      .select({ id: listItems.id })
      .from(listItems)
      .where(and(eq(listItems.listId, listId), eq(listItems.thingId, input.thingId)));
    // The same request again, because its answer got lost on the way.
    if (there?.id === itemId) return;
    if (there) throw new SaveProblem(409, `"${thing.name}" is already on this list.`);

    const position = list.ranked ? sql`coalesce(max(${listItems.position}), 0) + 1` : sql`coalesce(min(${listItems.position}), 0) - 1`;
    const [at] = await tx.select({ position: sql<number>`(${position})::int` }).from(listItems).where(eq(listItems.listId, listId));
    const made = await tx
      .insert(listItems)
      .values({
        id: itemId,
        listId,
        thingId: input.thingId,
        position: at?.position ?? 0,
        note: input.note || null,
        suggestedBy: input.suggestedBy ?? null,
        ...(await doneFields(tx, ownerId, input.done ?? null)),
      })
      .onConflictDoNothing({ target: listItems.id })
      .returning({ id: listItems.id });
    if (!made[0]) throw new SaveProblem(409, "That could not be saved. Please try again.");
  });
}

/** Changes one thing on a list: its note, who suggested it, whether it is done, or its place in the order. */
export async function changeItem(db: Db, ownerId: string, listId: string, itemId: string, change: z.output<typeof listItemChange>): Promise<void> {
  await db.transaction(async (tx) => {
    await lockList(tx, ownerId, listId);
    const here = and(eq(listItems.id, itemId), eq(listItems.listId, listId));
    const [item] = await tx.select({ notBy: listItems.notBy, doneEntryId: listItems.doneEntryId }).from(listItems).where(here);
    if (!item) throw new SaveProblem(404, "That is not on this list any more.");
    // Put back after an entry ticked it off, so that entry did not do it after all.
    const notBy = change.notBy ?? (change.done === null ? item.doneEntryId : null);

    if (change.suggestedBy) {
      checkFriend(await addThings(tx, ownerId, change.newThings), change.suggestedBy);
    }
    if (change.newThings.some((one) => one.id !== change.suggestedBy)) throw new SaveProblem(400, "newThings: only who suggested it can be new");

    const fields = {
      ...(change.note === undefined ? {} : { note: change.note || null }),
      ...(change.suggestedBy === undefined ? {} : { suggestedBy: change.suggestedBy }),
      ...(change.done === undefined ? {} : await doneFields(tx, ownerId, change.done)),
      ...(notBy ? { notBy: [...new Set([...item.notBy, notBy])] } : {}),
    };
    if (Object.keys(fields).length > 0) await tx.update(listItems).set(fields).where(here);

    if (change.before !== undefined && change.before !== itemId) {
      const order = (
        await tx.select({ id: listItems.id }).from(listItems).where(eq(listItems.listId, listId)).orderBy(asc(listItems.position), asc(listItems.id))
      )
        .map(({ id }) => id)
        .filter((id) => id !== itemId);
      const at = change.before === null ? order.length : order.indexOf(change.before);
      if (at < 0) throw new SaveProblem(409, "The list has changed since. Look again and try once more.");
      order.splice(at, 0, itemId);
      await tx.execute(sql`update ${listItems} set position = wanted.at from unnest(${sql.param(order)}::uuid[]) with ordinality as wanted(id, at)
        where ${listItems.id} = wanted.id and ${listItems.position} <> wanted.at`);
    }
  });
}

/** Takes something off a list. It stays in the log. True as well when it was off already. */
export async function removeItem(db: Db, ownerId: string, listId: string, itemId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await lockList(tx, ownerId, listId);
    await tx.delete(listItems).where(and(eq(listItems.id, itemId), eq(listItems.listId, listId)));
  });
}
