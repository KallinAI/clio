import { type ImportBatchDTO, type ImportCounts, type ImportUndoneDTO, PASTED_SOURCE } from "@clio/schema";
import { and, desc, eq, inArray, like, notExists, or, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Db, DbOrTx } from "../db/client.ts";
import { entries, entryLinks, importBatches, importRecords, listItems, lists, taggings, thingIds, things } from "../db/schema.ts";
import { newestFirst } from "../queries.ts";

/** Every function here is scoped to one owner. Nothing reads or writes across accounts. */

/** What was imported, the latest first. */
export async function listImports(db: DbOrTx, ownerId: string): Promise<ImportBatchDTO[]> {
  const rows = await db.select().from(importBatches).where(eq(importBatches.ownerId, ownerId)).orderBy(desc(importBatches.createdAt), importBatches.id);
  return rows.map(({ id, source, filename, createdAt, counts, undoneAt }) => ({
    id,
    source,
    filename,
    createdAt: createdAt.toISOString(),
    inserted: counts.inserted,
    undoneAt: undoneAt?.toISOString() ?? null,
  }));
}

/** Which parts of a pasted note came in before, by their keys (`noteKey`). One whose entries you deleted since counts too: it does not come back. */
export async function knownNotes(db: DbOrTx, ownerId: string, keys: readonly string[]): Promise<string[]> {
  const rows = await db
    .select({ sourceId: importRecords.sourceId })
    .from(importRecords)
    .where(and(eq(importRecords.ownerId, ownerId), eq(importRecords.source, PASTED_SOURCE), eq(importRecords.type, "entry"), like(importRecords.sourceId, "note:%")));
  const there = new Set(rows.map(({ sourceId }) => sourceId.replace(/:\d+$/, "")));
  return keys.filter((key) => there.has(key));
}

/** Nothing was done with a row since it was made. Compared here, where the times keep their full precision. */
const untouched = (row: typeof entries | typeof lists | typeof listItems | typeof things) => sql`${row.updatedAt} = ${row.createdAt}`;

/**
 * Takes an import out of the log again. What you changed since stays, and so
 * does everything that something else needs by now. Null when there is no such
 * import. After that the same file comes in as if it had never been there.
 */
export async function undoImport(db: Db, ownerId: string, batchId: string): Promise<ImportUndoneDTO | null> {
  return db.transaction(async (tx) => {
    const [batch] = await tx
      .select({ id: importBatches.id })
      .from(importBatches)
      .where(and(eq(importBatches.id, batchId), eq(importBatches.ownerId, ownerId)))
      .for("update");
    if (!batch) return null;

    const madeHere = (type: "thing" | "entry" | "list" | "item") =>
      tx
        .select({ id: importRecords.targetId })
        .from(importRecords)
        .where(and(eq(importRecords.batchId, batchId), eq(importRecords.type, type), eq(importRecords.made, true)));
    const removed: ImportCounts = { things: 0, entries: 0, lists: 0, items: 0 };

    const goneEntries = await tx
      .delete(entries)
      .where(and(eq(entries.ownerId, ownerId), inArray(entries.id, madeHere("entry")), untouched(entries)))
      .returning({ id: entries.id });
    removed.entries = goneEntries.length;

    const goneItems = await tx.delete(listItems).where(and(inArray(listItems.id, madeHere("item")), untouched(listItems))).returning({ id: listItems.id });
    removed.items = goneItems.length;
    const goneLists = await tx
      .delete(lists)
      .where(
        and(
          eq(lists.ownerId, ownerId),
          inArray(lists.id, madeHere("list")),
          untouched(lists),
          notExists(tx.select({ id: listItems.id }).from(listItems).where(eq(listItems.listId, lists.id))),
        ),
      )
      .returning({ id: lists.id });
    removed.lists = goneLists.length;

    // Dishes first: a place stays as long as one of its dishes does.
    const dish = alias(things, "dish");
    const needed = or(
      sql`exists (select 1 from ${entryLinks} where ${entryLinks.thingId} = ${things.id})`,
      sql`exists (select 1 from ${listItems} where ${listItems.thingId} = ${things.id} or ${listItems.suggestedBy} = ${things.id})`,
      sql`exists (select 1 from ${things} as ${dish} where ${dish.placeId} = ${things.id})`,
      // A face in your photos that you said is this person.
      sql`exists (select 1 from ${thingIds} where ${thingIds.thingId} = ${things.id} and ${thingIds.source} = 'immich_person')`,
    ) as SQL;
    const goneThings: { id: string }[] = [];
    for (const kind of [eq(things.kind, "dish"), sql`${things.kind} <> 'dish'`]) {
      goneThings.push(
        ...(await tx
          .delete(things)
          .where(and(eq(things.ownerId, ownerId), kind, inArray(things.id, madeHere("thing")), untouched(things), sql`not (${needed})`))
          .returning({ id: things.id })),
      );
    }
    removed.things = goneThings.length;

    // Tags point at either kind and do not go by themselves.
    await tx.execute(sql`delete from ${taggings} where ${taggings.targetId} = any(${sql.param([...goneEntries, ...goneThings].map(({ id }) => id))}::uuid[])`);

    // Only what is still there is remembered, so that the file does not bring it in a second time.
    const isIn = (type: "thing" | "entry" | "list" | "item", table: SQL) => sql`(${importRecords.type} = ${type} and exists (select 1 from ${table} as its where its.id = ${importRecords.targetId}))`;
    const stayed = or(isIn("thing", sql`${things}`), isIn("entry", sql`${entries}`), isIn("list", sql`${lists}`), isIn("item", sql`${listItems}`)) as SQL;
    await tx.delete(importRecords).where(and(eq(importRecords.batchId, batchId), or(eq(importRecords.made, false), sql`not (${stayed})`)));

    const rest = await tx.select({ type: importRecords.type, targetId: importRecords.targetId }).from(importRecords).where(eq(importRecords.batchId, batchId));
    const kept: ImportUndoneDTO["kept"] = [];
    if (rest.length === 0) await tx.delete(importBatches).where(eq(importBatches.id, batchId));
    else {
      await tx.update(importBatches).set({ undoneAt: sql`now()` }).where(eq(importBatches.id, batchId));
      const ids = (type: "thing" | "entry" | "list") => rest.filter((record) => record.type === type).map(({ targetId }) => targetId);
      const named = {
        list: await tx.select({ id: lists.id, name: lists.name }).from(lists).where(inArray(lists.id, ids("list"))).orderBy(lists.name),
        entry: await tx
          .select({ id: entries.id, name: sql<string>`coalesce(${entries.title}, ${entries.day}::text, 'An entry without a title')` })
          .from(entries)
          .where(inArray(entries.id, ids("entry")))
          .orderBy(...newestFirst),
        thing: await tx.select({ id: things.id, name: things.name }).from(things).where(inArray(things.id, ids("thing"))).orderBy(things.name),
      };
      for (const type of ["list", "entry", "thing"] as const) kept.push(...named[type].map((one) => ({ type, ...one })));
    }
    return { removed, kept, imports: await listImports(tx, ownerId) };
  });
}
