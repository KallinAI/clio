import type { ImportEntry } from "@forget-me-not/schema";
import { and, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { importRecords } from "../db/schema.ts";

/**
 * What the log says about each day already, for imports that bring in who and
 * where: only what is new comes in. What a source brought in before counts even
 * when you deleted it since, or it would come back each time.
 */
export interface DaysKnown {
  /** What each thing the source brought in is in the log, by its id in the file. */
  targets: ReadonlyMap<string, string>;
  /** Whether a day has any of these: a thing by its id, or a name (`called`). */
  has(date: string, ...any: (string | undefined)[]): boolean;
  /** All that something of the file goes by, with what you just said it is. */
  as(fileId: string): (string | undefined)[];
}

export const called = (name: string) => `called ${name.trim().toLowerCase()}`;

export async function daysKnown(db: Db, ownerId: string, source: string, decisions: Record<string, string>): Promise<DaysKnown> {
  const days = new Map<string, Set<string>>();
  const put = (date: string, ...what: string[]) => {
    const day = days.get(date) ?? new Set();
    for (const one of what) day.add(one);
    days.set(date, day);
  };

  const said = await db.execute<{ day: string; thing: string; name: string; city: string | null }>(sql`
    select to_char(e.day, 'YYYY-MM-DD') as "day", t.id as "thing", t.name as "name", t.data ->> 'city' as "city"
    from entries e
    join entry_links l on l.entry_id = e.id
    join things t on t.id = l.thing_id
    where e.owner_id = ${ownerId} and e.status = 'confirmed' and e.date_precision = 'day'
      and (l.role = 'at' or (l.role = 'with' and coalesce(l.detail ->> 'medium', 'unknown') in ('in_person', 'unknown')))
  `);
  for (const { day, thing, name, city } of said.rows) put(day, thing, called(name), ...(city ? [called(city)] : []));

  const before = await db
    .select({ type: importRecords.type, sourceId: importRecords.sourceId, targetId: importRecords.targetId, record: importRecords.record })
    .from(importRecords)
    .where(and(eq(importRecords.ownerId, ownerId), eq(importRecords.source, source)));
  const targets = new Map(before.filter(({ type }) => type === "thing").map(({ sourceId, targetId }) => [sourceId, targetId]));
  for (const { type, record } of before) {
    if (type !== "entry" || !record) continue;
    const { date, links = [] } = record as Pick<ImportEntry, "date" | "links">;
    put(date, ...links.flatMap(({ thing }) => [thing, targets.get(thing) ?? thing]));
  }

  return {
    targets,
    has(date, ...any) {
      const day = days.get(date);
      return day !== undefined && any.some((one) => one !== undefined && day.has(one));
    },
    as: (fileId) => [fileId, targets.get(fileId), decisions[fileId]],
  };
}
