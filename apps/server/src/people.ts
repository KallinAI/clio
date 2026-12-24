import { and, eq, or, sql } from "drizzle-orm";
import type { DbOrTx } from "./db/client.ts";
import { comparisons, entryLinks, listItems, taggings, taggingValues, thingIds, things } from "./db/schema.ts";

/**
 * Makes one person of two: "Mirela", whom the assistant made of a first name,
 * was Mirela Sands all along. Whatever says something of `from` says it of `to`
 * from then on, wherever it stands, and `from` is gone. No entry counts as
 * changed by that.
 *
 * Scoped to one owner. Nothing reads or writes across accounts.
 */
export async function mergePeople(tx: DbOrTx, ownerId: string, from: string, to: string): Promise<void> {
  const both = await tx.select({ id: things.id, data: things.data }).from(things).where(and(eq(things.ownerId, ownerId), eq(things.kind, "person"), or(eq(things.id, from), eq(things.id, to)))).for("update");
  const [gone, stays] = [from, to].map((id) => both.find((person) => person.id === id));
  if (from === to || !gone || !stays) return;

  // Whoever was there did not only come up, and nobody was there twice.
  await tx.execute(sql`
    delete from entry_links as l using entry_links as o
    where l.entry_id = o.entry_id and ((l.thing_id = ${from} and o.thing_id = ${to} and (o.role = l.role or l.role = 'mentioned')) or (l.thing_id = ${to} and l.role = 'mentioned' and o.thing_id = ${from} and o.role <> 'mentioned'))`);
  await tx.update(entryLinks).set({ thingId: to }).where(eq(entryLinks.thingId, from));
  await tx.execute(sql`
    delete from tagging_values as v using tagging_values as o
    where v.thing_id = ${from} and o.thing_id = ${to} and (v.target_type, v.target_id, v.detail_id, v.set) = (o.target_type, o.target_id, o.detail_id, o.set)`);
  await tx.update(taggingValues).set({ thingId: to }).where(eq(taggingValues.thingId, from));

  const same = { updatedAt: sql`${listItems.updatedAt}` };
  await tx.update(listItems).set({ suggestedBy: to, ...same }).where(eq(listItems.suggestedBy, from));
  await tx.execute(sql`delete from list_items as i using list_items as o where i.thing_id = ${from} and o.thing_id = ${to} and i.list_id = o.list_id`);
  await tx.update(listItems).set({ thingId: to, ...same }).where(eq(listItems.thingId, from));
  await tx.delete(comparisons).where(or(eq(comparisons.winnerId, from), eq(comparisons.loserId, from)));

  await tx.execute(sql`delete from thing_ids as t using thing_ids as o where t.thing_id = ${from} and o.thing_id = ${to} and (t.source, t.external_id) = (o.source, o.external_id)`);
  await tx.update(thingIds).set({ thingId: to }).where(eq(thingIds.thingId, from));
  await tx.execute(sql`insert into taggings (tag_id, target_type, target_id) select tag_id, target_type, ${to}::uuid from taggings where target_type = 'thing' and target_id = ${from} on conflict do nothing`);
  await tx.delete(taggings).where(and(eq(taggings.targetType, "thing"), eq(taggings.targetId, from)));

  // What was asked and answered goes by ids too, and so does what was picked next to old photos.
  const renamed = (column: string) => sql`${sql.raw(column)} = replace(${sql.raw(column)}::text, ${from}::text, ${to}::text)::jsonb`;
  await tx.execute(sql`
    update asked set ${renamed("about")}, ${renamed("choices")}, ${renamed("made")}, answer = replace(answer, ${from}::text, ${to}::text)
    where owner_id = ${ownerId} and position(${from}::text in concat(about, choices, made, answer)) > 0`);
  await tx.execute(sql`update photo_groups set ${renamed("shown")} where owner_id = ${ownerId} and position(${from}::text in shown::text) > 0`);

  // What only the other one knew is not lost.
  if (Object.keys(gone.data).some((key) => stays.data[key] === undefined)) await tx.update(things).set({ data: { ...gone.data, ...stays.data } }).where(eq(things.id, to));
  await tx.delete(things).where(eq(things.id, from));
}
