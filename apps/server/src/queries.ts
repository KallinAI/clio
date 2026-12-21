import { type EntryDTO, type EntryLinkDTO, formatPartialDate, type ThingDTO, type ThingKind } from "@clio/schema";
import { and, asc, desc, eq, exists, inArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Db } from "./db/client.ts";
import { entries, entryLinks, taggings, tags, things } from "./db/schema.ts";

/** Every query here is scoped to one owner. Nothing reads across accounts. */

export async function listThings(db: Db, ownerId: string, filter: { kind?: ThingKind } = {}): Promise<ThingDTO[]> {
  const place = alias(things, "place");
  const rows = await db
    .select({
      id: things.id,
      kind: things.kind,
      name: things.name,
      aliases: things.aliases,
      data: things.data,
      placeId: place.id,
      placeName: place.name,
    })
    .from(things)
    .leftJoin(place, eq(place.id, things.placeId))
    .where(and(eq(things.ownerId, ownerId), filter.kind ? eq(things.kind, filter.kind) : undefined))
    .orderBy(asc(things.kind), asc(things.name));

  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    name: r.name,
    aliases: r.aliases,
    data: r.data,
    place: r.placeId && r.placeName ? { id: r.placeId, kind: "place", name: r.placeName } : null,
  }));
}

export async function listEntries(
  db: Db,
  ownerId: string,
  filter: { thingId?: string; limit?: number } = {},
): Promise<EntryDTO[]> {
  const limit = Math.min(filter.limit ?? 200, 500);
  const linkedToThing = filter.thingId
    ? exists(
        db
          .select({ id: entryLinks.id })
          .from(entryLinks)
          .where(and(eq(entryLinks.entryId, entries.id), eq(entryLinks.thingId, filter.thingId))),
      )
    : undefined;

  const rows = await db
    .select()
    .from(entries)
    .where(and(eq(entries.ownerId, ownerId), linkedToThing))
    // Newest first. A month or year sits at the start of its period, after any
    // exact date that falls on that same day, so the order never depends on chance.
    .orderBy(
      desc(entries.day),
      sql`case ${entries.datePrecision} when 'day' then 0 when 'month' then 1 else 2 end`,
      desc(entries.createdAt),
      desc(entries.id),
    )
    .limit(limit);
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);

  const linkRows = await db
    .select({
      entryId: entryLinks.entryId,
      role: entryLinks.role,
      detail: entryLinks.detail,
      position: entryLinks.position,
      thingId: things.id,
      thingKind: things.kind,
      thingName: things.name,
    })
    .from(entryLinks)
    .innerJoin(things, eq(things.id, entryLinks.thingId))
    .where(inArray(entryLinks.entryId, ids))
    .orderBy(asc(entryLinks.position));

  const tagRows = await db
    .select({ entryId: taggings.targetId, name: tags.name })
    .from(taggings)
    .innerJoin(tags, eq(tags.id, taggings.tagId))
    .where(and(eq(taggings.targetType, "entry"), inArray(taggings.targetId, ids)))
    .orderBy(asc(tags.name));

  const linksByEntry = new Map<string, EntryLinkDTO[]>();
  for (const l of linkRows) {
    const list = linksByEntry.get(l.entryId) ?? [];
    list.push({ role: l.role, detail: l.detail, thing: { id: l.thingId, kind: l.thingKind, name: l.thingName } });
    linksByEntry.set(l.entryId, list);
  }
  const tagsByEntry = new Map<string, string[]>();
  for (const t of tagRows) {
    const list = tagsByEntry.get(t.entryId) ?? [];
    list.push(t.name);
    tagsByEntry.set(t.entryId, list);
  }

  return rows.map((r) => ({
    id: r.id,
    date: formatPartialDate(r.day, r.datePrecision),
    precision: r.datePrecision,
    title: r.title,
    body: r.body,
    status: r.status,
    links: linksByEntry.get(r.id) ?? [],
    tags: tagsByEntry.get(r.id) ?? [],
  }));
}
