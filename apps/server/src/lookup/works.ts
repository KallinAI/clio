import { CATALOGS, type CatalogRef, catalogRef, type FoundWork, type LookupHit, type LookupQuery, type ThingSummary, type WorkData } from "@forget-me-not/schema";
import { and, eq, inArray, ne, or, sql } from "drizzle-orm";
import type { Db, DbOrTx } from "../db/client.ts";
import { thingIds, things } from "../db/schema.ts";
import { LookupProblem, sameTitle } from "./catalogs.ts";
import type { Lookup } from "./lookup.ts";

/** Every function here is scoped to one owner. Nothing reads or writes across accounts. */

export const refKey = ({ source, id }: CatalogRef) => `${source}:${id}`;

/** Your works that are one of these in their catalog, by `refKey`. */
export async function worksKnownAs(db: DbOrTx, ownerId: string, refs: readonly CatalogRef[]): Promise<Map<string, ThingSummary>> {
  if (refs.length === 0) return new Map();
  const rows = await db
    .select({ source: thingIds.source, externalId: thingIds.externalId, id: things.id, kind: things.kind, name: things.name })
    .from(thingIds)
    .innerJoin(things, eq(things.id, thingIds.thingId))
    .where(
      and(
        eq(things.ownerId, ownerId),
        eq(things.kind, "work"),
        or(...refs.map((ref) => and(eq(thingIds.source, ref.source), eq(thingIds.externalId, ref.id)))),
      ),
    )
    .orderBy(things.createdAt, things.id);
  const known = new Map<string, ThingSummary>();
  for (const { source, externalId, ...thing } of rows) {
    const key = `${source}:${externalId}`;
    if (!known.has(key)) known.set(key, thing);
  }
  return known;
}

/** What a catalog has under these words, and which of it is in your log already. */
export async function lookUp(db: Db, lookup: Lookup, ownerId: string, { medium, q }: LookupQuery): Promise<LookupHit[]> {
  const found = await lookup.find(medium, q);
  const known = await worksKnownAs(db, ownerId, found.map((one) => one.catalog));
  return found.map((one) => ({ ...one, inLog: known.get(refKey(one.catalog)) ?? null }));
}

/** Which one a work is in its catalog. Null when it was never looked up. */
export async function catalogOf(db: DbOrTx, thingId: string): Promise<CatalogRef | null> {
  const [row] = await db
    .select({ source: thingIds.source, id: thingIds.externalId })
    .from(thingIds)
    .where(and(eq(thingIds.thingId, thingId), inArray(thingIds.source, [...CATALOGS])))
    .limit(1);
  // An imported one may be written another way, and then leads nowhere.
  return catalogRef.safeParse(row).data ?? null;
}

/** Whether one of your works has this cover. */
export async function hasCover(db: Db, ownerId: string, cover: string): Promise<boolean> {
  const [row] = await db
    .select({ id: things.id })
    .from(things)
    .where(and(eq(things.ownerId, ownerId), eq(things.kind, "work"), sql`${things.data} ->> 'cover' = ${cover}`))
    .limit(1);
  return row !== undefined;
}

/**
 * Says which one a work is in its catalog, and takes over who made it, the year
 * and the cover. Your own name for it stays, unless it is the same title spelled
 * another way. With null that is all taken back, for when it was the wrong one.
 */
export async function identifyWork(db: Db, ownerId: string, thingId: string, found: FoundWork | null): Promise<void> {
  await db.transaction(async (tx) => {
    const [thing] = await tx
      .select({ kind: things.kind, name: things.name, data: things.data })
      .from(things)
      .where(and(eq(things.id, thingId), eq(things.ownerId, ownerId)))
      .for("update");
    if (!thing) throw new LookupProblem(404, "Nothing here.");
    if (thing.kind !== "work") throw new LookupProblem(400, "Only a book, film or show can be looked up.");

    if (found) {
      const [other] = await tx
        .select({ name: things.name })
        .from(thingIds)
        .innerJoin(things, eq(things.id, thingIds.thingId))
        .where(and(eq(things.ownerId, ownerId), ne(things.id, thingId), eq(thingIds.source, found.catalog.source), eq(thingIds.externalId, found.catalog.id)))
        .limit(1);
      if (other) throw new LookupProblem(409, `That is "${other.name}", which is already in your log.`);
    }

    await tx.delete(thingIds).where(and(eq(thingIds.thingId, thingId), inArray(thingIds.source, [...CATALOGS])));
    if (found) await tx.insert(thingIds).values({ thingId, source: found.catalog.source, externalId: found.catalog.id });

    // Whatever an earlier pick filled in goes, so that nothing of a wrong one is left behind.
    const { creators: _creators, year: _year, cover: _cover, ...rest } = thing.data as WorkData;
    const data: WorkData = found ? { ...rest, medium: found.medium, ...detailsOf(found) } : rest;
    await tx
      .update(things)
      .set({ data, ...(found && sameTitle(found.title, thing.name) ? { name: found.title } : {}) })
      .where(eq(things.id, thingId));
  });
}

/** What is kept of what a catalog says. What it does not know is left out. */
function detailsOf({ creators, year, cover }: FoundWork): Omit<WorkData, "medium"> {
  return { ...(creators.length > 0 ? { creators } : {}), ...(year === null ? {} : { year }), ...(cover ? { cover } : {}) };
}
