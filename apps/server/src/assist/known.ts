import type { ThingKind, WorkMedium } from "@forget-me-not/schema";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { DbOrTx } from "../db/client.ts";
import { lists, taggings, tags, things } from "../db/schema.ts";
import { hintOf } from "../things.ts";
import type { FilledList } from "./filled.ts";
import type { KnownThing } from "./match.ts";
import type { DayMaterial } from "./prompt.ts";
import { isOver, type OwnTag } from "./tagging.ts";
import type { OwnList } from "./wishDrafts.ts";

/** What the log knows already, as far as reading a note needs it. */

/** Everything in the log that a name could mean, each with a few words to tell it from its namesakes. */
export async function knownThings(db: DbOrTx, ownerId: string): Promise<KnownThing[]> {
  const place = alias(things, "place");
  const rows = await db
    .select({
      id: things.id,
      kind: things.kind,
      name: things.name,
      aliases: things.aliases,
      placeId: things.placeId,
      data: things.data,
      placeName: place.name,
    })
    .from(things)
    .leftJoin(place, eq(place.id, things.placeId))
    .where(eq(things.ownerId, ownerId))
    .orderBy(asc(things.name), asc(things.id));
  const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);
  return rows.map((row) => ({
    id: row.id,
    kind: row.kind,
    name: row.name,
    aliases: row.aliases,
    placeId: row.placeId,
    located: typeof row.data.latitude === "number" && typeof row.data.longitude === "number",
    medium: row.kind === "work" ? (text(row.data.medium) as WorkMedium | null) : null,
    ...(row.kind === "place" && row.data.category !== undefined ? { isTown: row.data.category === "city" } : {}),
    ...(row.kind === "person" && row.data.public === true ? { isPublic: true } : {}),
    hint: hintOf(row, row.placeName),
  }));
}

/** The people, places and tags there are to know a name by. Whoever everyone has heard of is no one of yours, so a first name is never theirs. */
export async function namesInLog(db: DbOrTx, ownerId: string): Promise<Pick<DayMaterial, "people" | "places" | "tags">> {
  const mine = await knownThings(db, ownerId);
  const named = (kind: ThingKind) => mine.filter((thing) => thing.kind === kind && !thing.isPublic).map(({ name, aliases, located }) => ({ name, aliases, located }));
  // Tags of entries only. A shelf of books that was imported says nothing about a day.
  const inUse = await db
    .selectDistinct({ name: tags.name })
    .from(tags)
    .innerJoin(taggings, and(eq(taggings.tagId, tags.id), eq(taggings.targetType, "entry")))
    .where(eq(tags.ownerId, ownerId))
    .orderBy(asc(tags.name));
  return { people: named("person"), places: named("place"), tags: inUse.map((tag) => tag.name) };
}

/** More tags than this, and the ones that are seldom used are left out. */
const MOST_TAGS = 40;

/**
 * The tags on entries, the most used first, each with what it is for, what it
 * was last used for and what it says more about. Where you had the say goes
 * before what the assistant made of it. One you said the purpose of or gave
 * details to counts before anything has it. All that you said something of are
 * among them. Those of trips are only there for their details, or they would
 * crowd out the others. The ones in `asked` are there in any case.
 */
export async function tagsInUse(db: DbOrTx, ownerId: string, asked: readonly string[] = []): Promise<OwnTag[]> {
  const rows = await db.execute<{ name: string; about: string | null; by_hand: boolean; before: string[] | null; details: NonNullable<OwnTag["details"]> }>(sql`
    select t.name, t.about, t.by_hand, (array_agg(left(coalesce(e.title, e.body), 80) order by (e.clio_at is distinct from e.updated_at) desc, e.day desc nulls last, e.id) filter (where coalesce(e.title, e.body) is not null))[1:2] as before,
      coalesce((select json_agg(json_build_object('name', d.name, 'kind', d.kind) order by d.position, d.id) from tag_details as d where d.tag_id = t.id), '[]') as details
    from tags as t
    left join taggings as g on g.tag_id = t.id and g.target_type = 'entry'
    left join entries as e on e.id = g.target_id
    where t.owner_id = ${ownerId} and (e.id is not null or t.about is not null or t.by_hand or exists (select 1 from tag_details as d where d.tag_id = t.id) or t.name = any(${sql.param(asked)}::text[]))
    group by t.id, t.name
    order by count(e.id) desc, t.name`);
  const all = rows.rows.map(({ name, about, by_hand, before, details }) => ({ name, about, byHand: by_hand, before: before ?? [], details }));
  const isSaid = ({ about, byHand }: (typeof all)[number]) => about !== null || byHand;
  const others = all.filter((tag) => !isSaid(tag) && (tag.details.length > 0 || !isOver(tag)));
  return [...others.filter(({ name }, at) => at < MOST_TAGS || asked.includes(name)), ...all.filter(isSaid)];
}

/** Your lists that fill themselves, each with its tag. */
export const filledOf = (db: DbOrTx, ownerId: string): Promise<FilledList[]> =>
  db
    .select({ name: lists.name, tag: tags.name })
    .from(lists)
    .innerJoin(tags, eq(tags.id, lists.tagId))
    .where(eq(lists.ownerId, ownerId))
    .orderBy(sql`lower(${lists.name})`);

/** Your lists that things are put on. One that fills itself from a tag is not among them. */
export const listsOf = (db: DbOrTx, ownerId: string): Promise<OwnList[]> =>
  db
    .select({ id: lists.id, name: lists.name, ranked: lists.ranked, ticksOff: lists.ticksOff, suggests: lists.suggests })
    .from(lists)
    .where(and(eq(lists.ownerId, ownerId), isNull(lists.tagId)))
    .orderBy(sql`lower(${lists.name})`);
