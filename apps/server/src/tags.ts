import { type DetailKind, formatEntryDate, type TagDetailDTO, type TagDTO, type TagPageDTO, type tagSave, type tagValueSave } from "@clio/schema";
import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import type { z } from "zod";
import type { Db, DbOrTx } from "./db/client.ts";
import { entries, lists, tagDetails, taggings, taggingValues, tags, things } from "./db/schema.ts";
import { newestFirst, thingHits, valuesOf } from "./queries.ts";
import { KIND_WORDS, makeTags, type NamedThing, SaveProblem } from "./things.ts";

/**
 * What tags say more about, what entries say there, and everything with a tag
 * in one place. Nothing here knows of gifts, or of any other tag by its name.
 *
 * Every function here is scoped to one owner. Nothing reads or writes across accounts.
 */

/** More than anyone looks through, and few enough to send in one go. */
const MOST_ENTRIES = 1000;
const MOST_THINGS = 200;

const sameName = (name: string) => sql`lower(${tags.name}) = lower(${name})`;

/** Your tags, the ones on most entries first, each with what it says more about. */
export async function listTags(db: DbOrTx, ownerId: string, where = sql`true`): Promise<TagDTO[]> {
  const rows = await db
    .select({
      name: tags.name,
      details: sql<TagDetailDTO[]>`coalesce(json_agg(json_build_object('id', ${tagDetails.id}, 'name', ${tagDetails.name}, 'kind', ${tagDetails.kind}) order by ${tagDetails.position}, ${tagDetails.id}) filter (where ${tagDetails.id} is not null), '[]')`,
      entries: sql<number>`(select count(*)::int from ${taggings} join ${entries} on ${entries.id} = ${taggings.targetId} and ${entries.status} = 'confirmed' where ${taggings.tagId} = ${tags.id} and ${taggings.targetType} = 'entry')`.as("entries"),
    })
    .from(tags)
    .leftJoin(tagDetails, eq(tagDetails.tagId, tags.id))
    .where(and(eq(tags.ownerId, ownerId), where))
    .groupBy(tags.id)
    .orderBy(sql`"entries" desc`, tags.name);
  return rows;
}

/** Everything with a tag: the entries, newest first, with what they say for its details, and whatever else has it. */
export async function getTag(db: Db, ownerId: string, name: string): Promise<TagPageDTO | null> {
  const [tag] = await listTags(db, ownerId, sameName(name));
  if (!tag) return null;
  const its = db.select({ id: tags.id }).from(tags).where(and(eq(tags.ownerId, ownerId), sameName(name)));
  const having = (type: "entry" | "thing") => db.select({ id: taggings.targetId }).from(taggings).where(and(eq(taggings.targetType, type), inArray(taggings.tagId, its)));
  const [rows, hits, from] = await Promise.all([
    db
      .select({ id: entries.id, day: entries.day, precision: entries.datePrecision, title: entries.title, body: sql<string | null>`left(${entries.body}, 300)` })
      .from(entries)
      .where(and(eq(entries.ownerId, ownerId), eq(entries.status, "confirmed"), inArray(entries.id, having("entry"))))
      .orderBy(...newestFirst)
      .limit(MOST_ENTRIES),
    thingHits(db, ownerId, { where: inArray(things.id, having("thing")), limit: MOST_THINGS }),
    db.select({ id: lists.id, name: lists.name }).from(lists).where(and(eq(lists.ownerId, ownerId), inArray(lists.tagId, its))).orderBy(sql`lower(${lists.name})`),
  ]);
  const values = await valuesOf(db, rows.map(({ id }) => id), tag.name);
  return {
    ...tag,
    items: rows.map(({ id, day, precision, title, body }) => ({ id, date: formatEntryDate(day, precision), precision, title, body, values: values.get(id) ?? [] })),
    things: hits,
    lists: from,
  };
}

/** The tag of this name, made when there is none yet. */
export async function tagNamed(tx: DbOrTx, ownerId: string, name: string): Promise<{ id: string; name: string }> {
  await makeTags(tx, ownerId, [name]);
  const [tag] = await tx.select({ id: tags.id, name: tags.name }).from(tags).where(and(eq(tags.ownerId, ownerId), sameName(name)));
  if (!tag) throw new Error("a tag could not be made");
  return tag;
}

/** Says what a tag has details for. What entries say for one that is left out goes with it. */
export async function changeTag(db: Db, ownerId: string, name: string, { details }: z.output<typeof tagSave>): Promise<void> {
  await db.transaction(async (tx) => {
    const tag = await tagNamed(tx, ownerId, name);
    const before = await tx.select().from(tagDetails).where(eq(tagDetails.tagId, tag.id)).for("update");
    const ids = details.map(({ id }) => id);
    await tx.delete(tagDetails).where(and(eq(tagDetails.tagId, tag.id), ids.length > 0 ? notInArray(tagDetails.id, ids) : undefined));
    // Two that trade names would be in each other's way for a moment.
    await tx.update(tagDetails).set({ name: sql`${tagDetails.id}::text` }).where(eq(tagDetails.tagId, tag.id));
    for (const [position, { id, name, kind }] of details.entries()) {
      const saved = await tx
        .insert(tagDetails)
        .values({ id, tagId: tag.id, name, kind, position })
        .onConflictDoUpdate({ target: tagDetails.id, set: { name, kind, position }, setWhere: eq(tagDetails.tagId, tag.id) })
        .returning({ id: tagDetails.id });
      if (!saved[0]) throw new SaveProblem(400, `details.${position}: that is a detail of another tag`);
      // Mom, where only a place or words can stand from now on, is still there as "Mom".
      if (before.some((one) => one.id === id && one.kind !== kind)) {
        await tx.execute(sql`update ${taggingValues} set thing_id = null, words = left(${things.name}, 300) from ${things} where ${things.id} = ${taggingValues.thingId} and ${taggingValues.detailId} = ${id} and ${things.kind} <> ${kind}`);
      }
    }
  });
}

/** A name in the details of an entry turned out to be someone or something: "Sam" is Sam Okafor. */
export const tieWords = (tx: DbOrTx, entryId: string, { kind, name }: { kind: DetailKind; name: string }, thingId: string) =>
  tx.execute(sql`
    update ${taggingValues} set thing_id = ${thingId}, words = null from ${tagDetails}
    where ${tagDetails.id} = ${taggingValues.detailId} and ${tagDetails.kind} = ${kind}
      and ${taggingValues.targetType} = 'entry' and ${taggingValues.targetId} = ${entryId} and lower(${taggingValues.words}) = lower(${name})`);

/** What an entry says for the details of its tags, in place of what it said there before. `byId` has everything in the log. */
export async function saveValues(
  tx: DbOrTx,
  ownerId: string,
  entryId: string,
  values: readonly z.output<typeof tagValueSave>[],
  byId: ReadonlyMap<string, NamedThing>,
): Promise<void> {
  await tx.delete(taggingValues).where(and(eq(taggingValues.targetType, "entry"), eq(taggingValues.targetId, entryId)));
  if (values.length === 0) return;
  const known = await tx
    .select({ id: tagDetails.id, tagId: tags.id, tag: tags.name, name: tagDetails.name, kind: tagDetails.kind })
    .from(tagDetails)
    .innerJoin(tags, and(eq(tags.id, tagDetails.tagId), eq(tags.ownerId, ownerId)))
    .innerJoin(taggings, and(eq(taggings.tagId, tags.id), eq(taggings.targetType, "entry"), eq(taggings.targetId, entryId)));
  const called = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const said = new Set<string>();
  const rows = values.flatMap(({ tag, detail: name, thingId = null, words = null }, position) => {
    // The tag was taken off, or this detail of it, while the entry was being written.
    const detail = known.find((one) => called(one.tag, tag) && called(one.name, name));
    if (!detail) return [];
    if (thingId !== null) {
      const thing = byId.get(thingId);
      if (!thing) throw new SaveProblem(400, `tagValues.${position}: that is not in your log`);
      if (thing.kind !== detail.kind) throw new SaveProblem(400, `tagValues.${position}: "${thing.name}" is a ${KIND_WORDS[thing.kind]}, and "${detail.name}" is not for that`);
    }
    const key = `${detail.id} ${thingId ?? words?.toLowerCase()}`;
    if (said.has(key)) return [];
    said.add(key);
    return [{ tagId: detail.tagId, targetType: "entry" as const, targetId: entryId, detailId: detail.id, thingId, words, position }];
  });
  if (rows.length > 0) await tx.insert(taggingValues).values(rows);
}
