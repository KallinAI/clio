import { type DetailKind, formatEntryDate, type TagDetailDTO, type TagDTO, type tagMany, type TagManyDTO, tagName, type TagPageDTO, type tagSave, type tagValueSave } from "@forget-me-not/schema";
import { and, eq, inArray, isNotNull, ne, notInArray, type SQL, sql } from "drizzle-orm";
import type { z } from "zod";
import type { Db, DbOrTx } from "./db/client.ts";
import { entries, entrySources, lists, notes, photoGroups, shares, tagDetails, taggings, taggingValues, tagLooks, tags, things } from "./db/schema.ts";
import { dropUnused, isUntouched, thingsIn } from "./placing.ts";
import { isOneOf, newestFirst, thingHits, valuesOf } from "./queries.ts";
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

/** Whether an entry has a tag, or a note of it had that taken off: then there is nothing left to ask about the two. */
export const isSettled = (tag: string, entryId: string) =>
  sql.raw(`(exists (select 1 from taggings as g where g.tag_id = ${tag}.id and g.target_type = 'entry' and g.target_id = ${entryId})
    or exists (select 1 from entry_sources as s join notes as n on n.id = s.note_id cross join unnest(n.tags_off) as one where s.entry_id = ${entryId} and lower(one) = lower(${tag}.name)))`);
/** An older entry that is offered for a tag, for a query over `tag_looks`. */
export const isOffered = sql`(tag_looks.state = 'fits' and exists (select 1 from tags as t where t.id = tag_looks.tag_id and not ${isSettled("t", "tag_looks.entry_id")}))`;

/** Your tags, the ones on most entries first, each with what it is for and what it says more about. */
export async function listTags(db: DbOrTx, ownerId: string, where = sql`true`): Promise<TagDTO[]> {
  const rows = await db
    .select({
      name: tags.name,
      about: tags.about,
      byHand: tags.byHand,
      details: sql<TagDetailDTO[]>`coalesce(json_agg(json_build_object('id', ${tagDetails.id}, 'name', ${tagDetails.name}, 'kind', ${tagDetails.kind}) order by ${tagDetails.position}, ${tagDetails.id}) filter (where ${tagDetails.id} is not null), '[]')`,
      entries: sql<number>`(select count(*)::int from ${taggings} join ${entries} on ${entries.id} = ${taggings.targetId} and ${entries.status} = 'confirmed' where ${taggings.tagId} = ${tags.id} and ${taggings.targetType} = 'entry')`.as("entries"),
      others: sql<number>`(select count(*)::int from ${taggings} where ${taggings.tagId} = ${tags.id} and ${taggings.targetType} = 'thing')`,
      older: sql<number>`(select count(*)::int from ${tagLooks} where ${tagLooks.tagId} = ${tags.id} and ${isOffered})`,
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

/**
 * Has the assistant look through what was logged before a tag was there, for
 * entries that it fits too (older.ts). Ones you said no to are left alone, and
 * so are those whose note had the tag taken off.
 */
export async function startLook(tx: DbOrTx, tag: { id: string }): Promise<void> {
  await dropLook(tx, tag);
  const found = await tx.execute(sql`
    insert into tag_looks (tag_id, entry_id, owner_id)
    select t.id, e.id, t.owner_id from tags as t join entries as e on e.owner_id = t.owner_id and e.status = 'confirmed'
    where t.id = ${tag.id} and not ${isSettled("t", "e.id")}
    on conflict do nothing`);
  const count = found.rowCount ?? 0;
  // That says nothing about the tag, so when it was last changed stays.
  await tx.update(tags).set({ lookOf: count, lookedAt: count === 0 ? new Date() : null, updatedAt: sql`${tags.updatedAt}` }).where(eq(tags.id, tag.id));
}

/** Nothing is looked for and offered any more. What you said no to is still known. */
async function dropLook(tx: DbOrTx, tag: { id: string }): Promise<void> {
  await tx.delete(tagLooks).where(and(eq(tagLooks.tagId, tag.id), ne(tagLooks.state, "no")));
  await tx.update(tags).set({ lookOf: 0, lookedAt: null, updatedAt: sql`${tags.updatedAt}` }).where(eq(tags.id, tag.id));
}

/**
 * Says what a tag is called, what it is for, who puts it on and what it has
 * details for. What entries say for a detail that is not among them goes with
 * it. The answer is what the tag is called now.
 *
 * Once it says what it is for, and whenever that changes, the assistant looks
 * through what was logged before. `isRead` says whether there is a model to do
 * that.
 */
export async function changeTag(db: Db, ownerId: string, called: string, { name = called, about, byHand, details }: z.output<typeof tagSave>, { isRead = false } = {}): Promise<string> {
  return db.transaction(async (tx) => {
    // It has its new name already when only the answer to an earlier try was lost.
    const [there] = await tx.select({ id: tags.id }).from(tags).where(and(eq(tags.ownerId, ownerId), sameName(called)));
    const tag = await tagNamed(tx, ownerId, there ? called : name);
    const [before] = await tx.select({ about: tags.about, byHand: tags.byHand }).from(tags).where(eq(tags.id, tag.id)).for("update");
    // Also when only its details change: a tag that nobody touched goes when its import is undone.
    const [now] = await tx
      .update(tags)
      .set({ ...(about !== undefined ? { about: about || null } : {}), ...(byHand !== undefined ? { byHand } : {}), updatedAt: new Date() })
      .where(eq(tags.id, tag.id))
      .returning({ about: tags.about, byHand: tags.byHand });
    if (now && (now.about !== before?.about || now.byHand !== before.byHand)) await (isRead && now.about !== null && !now.byHand ? startLook : dropLook)(tx, tag);
    if (details) await changeDetails(tx, tag.id, details);
    if (name === called || name === tag.name) return tag.name;
    await renameTag(tx, ownerId, tag, name);
    return name;
  });
}

/** The tags you put on next to old photos you wrote about. */
const shownTags = sql`array(select jsonb_array_elements_text(${photoGroups.shown} -> 'tags'))`;
/** Some tags by name, but this one. */
const without = (all: SQL, name: string) => sql`coalesce((select array_agg(one) from unnest(${all}) as one where lower(one) <> lower(${name})), '{}')`;

/** Everything that knows a tag by its name follows. */
async function renameTag(tx: DbOrTx, ownerId: string, tag: { id: string; name: string }, name: string): Promise<void> {
  const [other] = await tx.select({ name: tags.name }).from(tags).where(and(eq(tags.ownerId, ownerId), sameName(name), ne(tags.id, tag.id)));
  if (other) throw new SaveProblem(409, `You have a tag #${other.name} already.`);
  await tx.update(tags).set({ name }).where(eq(tags.id, tag.id));
  // Not a change to the note, the list or the page, so when those were last changed stays.
  const called = (all: SQL) => sql`coalesce((select array_agg(case when lower(one) = lower(${tag.name}) then ${name} else one end) from unnest(${all}) as one), '{}')`;
  await tx.execute(sql`
    update ${notes} set tags_off = ${called(sql`tags_off`)}, tags_on = ${called(sql`tags_on`)}
    where ${notes.ownerId} = ${ownerId} and exists (select 1 from unnest(tags_off || tags_on) as one where lower(one) = lower(${tag.name}))`);
  await tx.execute(sql`
    update ${photoGroups} set shown = jsonb_set(shown, '{tags}', to_jsonb(${called(shownTags)}))
    where ${photoGroups.ownerId} = ${ownerId} and exists (select 1 from unnest(${shownTags}) as one where lower(one) = lower(${tag.name}))`);
  await tx.execute(sql`
    update ${lists} set suggests = jsonb_set(suggests, '{tag}', to_jsonb(${name}::text))
    where ${lists.ownerId} = ${ownerId} and lower(suggests ->> 'tag') = lower(${tag.name})`);
  // A page you shared is made of what has the tag, and has to find that again when you change the page.
  await tx.execute(sql`
    update ${shares} set "of" = jsonb_set("of", '{tag}', to_jsonb(${name}::text))
    where ${shares.ownerId} = ${ownerId} and lower("of" ->> 'tag') = lower(${tag.name})`);
}

/** Takes a tag off everything, and forgets it. A list that fills itself from it goes too. */
export const deleteTag = (db: Db, ownerId: string, name: string): Promise<boolean> =>
  db.transaction(async (tx) => {
    const gone = await tx.delete(tags).where(and(eq(tags.ownerId, ownerId), sameName(name))).returning({ id: tags.id });
    if (gone.length === 0) return false;
    // Or it would be back with the next note that is read again.
    await tx.execute(sql`
      update ${notes} set tags_on = ${without(sql`tags_on`, name)}
      where ${notes.ownerId} = ${ownerId} and exists (select 1 from unnest(tags_on) as one where lower(one) = lower(${name}))`);
    await tx.execute(sql`
      update ${photoGroups} set shown = jsonb_set(shown, '{tags}', to_jsonb(${without(shownTags, name)}))
      where ${photoGroups.ownerId} = ${ownerId} and exists (select 1 from unnest(${shownTags}) as one where lower(one) = lower(${name}))`);
    return true;
  });

/**
 * Puts a tag on entries, or takes it off them. Null when none of them is there.
 *
 * That says nothing about the rest of an entry, so one that is the assistant's
 * stays so. Its notes remember it instead: the tag is on, or off, however often
 * the assistant reads them. Only when a note has other entries without the tag,
 * there is no telling them apart once it is read again, and then the ones you
 * tagged are yours.
 *
 * What a trip is called says nothing about any other day. So a tag that is made
 * for one is left to you, and is gone again when that is taken back.
 *
 * With `asBefore` it comes off as if it had never been on, or refused: its notes
 * forget about it.
 */
export const tagEntries = (db: DbOrTx, ownerId: string, called: string, { entries: ids, on }: z.output<typeof tagMany>, { isTrip = false, asBefore = false } = {}): Promise<TagManyDTO | null> =>
  db.transaction(async (tx) => {
    const notesOf = (entryIds: readonly string[]) => tx.select({ id: entrySources.noteId }).from(entrySources).where(and(isOneOf(entrySources.entryId, entryIds), isNotNull(entrySources.noteId)));
    // The notes first, like everything else that changes their entries.
    await tx.select({ id: notes.id }).from(notes).where(and(eq(notes.ownerId, ownerId), inArray(notes.id, notesOf(ids)))).orderBy(notes.id).for("update");
    const found = await tx.select({ id: entries.id }).from(entries).where(and(eq(entries.ownerId, ownerId), eq(entries.status, "confirmed"), isOneOf(entries.id, ids))).orderBy(entries.id).for("update");
    const mine = found.map(({ id }) => id);
    if (mine.length === 0) return null;
    const [there] = await tx.select({ id: tags.id, name: tags.name }).from(tags).where(and(eq(tags.ownerId, ownerId), sameName(called)));
    const now = sql`now()`;
    const changes = (changed: readonly string[], stays: SQL) =>
      tx.update(entries).set({ updatedAt: now, clioAt: sql`case when ${isUntouched} and ${stays} then ${now} else ${entries.clioAt} end` }).where(isOneOf(entries.id, changed));

    if (!on) {
      const before = await thingsIn(tx, mine);
      const off = there ? await tx.delete(taggings).where(and(eq(taggings.tagId, there.id), eq(taggings.targetType, "entry"), isOneOf(taggings.targetId, mine))).returning({ id: taggings.targetId }) : [];
      const changed = off.map(({ id }) => id);
      const name = there?.name ?? called;
      await tx
        .update(notes)
        .set({
          tagsOff: asBefore ? without(sql`${notes.tagsOff}`, name) : sql`array_append(${without(sql`${notes.tagsOff}`, name)}, ${name})`,
          tagsOn: without(sql`${notes.tagsOn}`, name),
          updatedAt: sql`${notes.updatedAt}`,
        })
        .where(and(eq(notes.ownerId, ownerId), inArray(notes.id, notesOf(mine))));
      await changes(changed, sql`true`);
      // Someone the assistant made for a detail of it goes along.
      await dropUnused(tx, ownerId, before);
      if (isTrip && there) await dropMadeForTrip(tx, there.id);
      return { name, changed };
    }

    if (!there && !tagName.safeParse(called).success) throw new SaveProblem(400, "A tag has no comma in it, and no # in front.");
    const tag = there ?? (await tagNamed(tx, ownerId, called));
    if (!there && isTrip) await tx.update(tags).set({ byHand: true, updatedAt: sql`${tags.updatedAt}` }).where(eq(tags.id, tag.id));
    const put = await tx
      .insert(taggings)
      .values(mine.map((targetId) => ({ tagId: tag.id, targetType: "entry" as const, targetId })))
      .onConflictDoNothing()
      .returning({ id: taggings.targetId });
    const changed = put.map(({ id }) => id);
    const hasNone = sql`not exists (select 1 from ${taggings} where ${taggings.tagId} = ${tag.id} and ${taggings.targetType} = 'entry' and ${taggings.targetId} = its.entry_id)`;
    const remembered = await tx
      .update(notes)
      .set({ tagsOn: sql`array_append(${without(sql`${notes.tagsOn}`, tag.name)}, ${tag.name})`, tagsOff: without(sql`${notes.tagsOff}`, tag.name), updatedAt: sql`${notes.updatedAt}` })
      .where(and(eq(notes.ownerId, ownerId), inArray(notes.id, notesOf(changed)), sql`not exists (select 1 from ${entrySources} as its where its.note_id = ${notes.id} and ${hasNone})`))
      .returning({ id: notes.id });
    const ofThese = sql`its.note_id = any(${sql.param(remembered.map(({ id }) => id))}::uuid[])`;
    await changes(changed, sql`not exists (select 1 from ${entrySources} as its where its.entry_id = ${entries.id} and its.note_id is not null and not ${ofThese})`);
    return { name: tag.name, changed };
  });

/** Only while nothing has it, nothing is made of it, and nobody said more about it. */
async function dropMadeForTrip(tx: DbOrTx, tagId: string): Promise<void> {
  await tx.execute(sql`
    delete from tags as t
    where t.id = ${tagId} and t.updated_at = t.created_at
      and not exists (select 1 from taggings where tag_id = t.id)
      and not exists (select 1 from lists where tag_id = t.id)`);
}

async function changeDetails(tx: DbOrTx, tagId: string, details: NonNullable<z.output<typeof tagSave>["details"]>): Promise<void> {
  const before = await tx.select().from(tagDetails).where(eq(tagDetails.tagId, tagId)).for("update");
  const ids = details.map(({ id }) => id);
  await tx.delete(tagDetails).where(and(eq(tagDetails.tagId, tagId), ids.length > 0 ? notInArray(tagDetails.id, ids) : undefined));
  // Two that trade names would be in each other's way for a moment.
  await tx.update(tagDetails).set({ name: sql`${tagDetails.id}::text` }).where(eq(tagDetails.tagId, tagId));
  for (const [position, { id, name, kind }] of details.entries()) {
    const saved = await tx
      .insert(tagDetails)
      .values({ id, tagId, name, kind, position })
      .onConflictDoUpdate({ target: tagDetails.id, set: { name, kind, position }, setWhere: eq(tagDetails.tagId, tagId) })
      .returning({ id: tagDetails.id });
    if (!saved[0]) throw new SaveProblem(400, `details.${position}: that is a detail of another tag`);
    // Mom, where only a place or words can stand from now on, is still there as "Mom".
    if (before.some((one) => one.id === id && one.kind !== kind)) {
      await tx.execute(sql`update ${taggingValues} set thing_id = null, words = left(${things.name}, 300) from ${things} where ${things.id} = ${taggingValues.thingId} and ${taggingValues.detailId} = ${id} and ${things.kind} <> ${kind}`);
    }
  }
}

/** A name in the details of an entry turned out to be someone or something: "Sam" is Sam Okafor. */
export const tieWords = (tx: DbOrTx, entryId: string, { kind, name }: { kind: DetailKind; name: string }, thingId: string) =>
  tx.execute(sql`
    update ${taggingValues} set thing_id = ${thingId}, words = null from ${tagDetails}
    where ${tagDetails.id} = ${taggingValues.detailId} and ${tagDetails.kind} = ${kind}
      and ${taggingValues.targetType} = 'entry' and ${taggingValues.targetId} = ${entryId} and lower(${taggingValues.words}) = lower(${name})`);

/**
 * What an entry says for the details of its tags, or of one of them, in place of
 * what it said there before. `byId` has everything in the log. What comes
 * without a set, from an app that knows of none, stays in the one it is in.
 */
export async function saveValues(
  tx: DbOrTx,
  ownerId: string,
  entryId: string,
  values: readonly z.output<typeof tagValueSave>[],
  byId: ReadonlyMap<string, NamedThing>,
  tagId?: string,
): Promise<void> {
  const before = await tx
    .delete(taggingValues)
    .where(and(eq(taggingValues.targetType, "entry"), eq(taggingValues.targetId, entryId), tagId === undefined ? undefined : eq(taggingValues.tagId, tagId)))
    .returning({ detailId: taggingValues.detailId, thingId: taggingValues.thingId, words: taggingValues.words, set: taggingValues.set });
  if (values.length === 0) return;
  const known = await tx
    .select({ id: tagDetails.id, tagId: tags.id, tag: tags.name, name: tagDetails.name, kind: tagDetails.kind })
    .from(tagDetails)
    .innerJoin(tags, and(eq(tags.id, tagDetails.tagId), eq(tags.ownerId, ownerId)))
    .innerJoin(taggings, and(eq(taggings.tagId, tags.id), eq(taggings.targetType, "entry"), eq(taggings.targetId, entryId)));
  const called = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const sameAs = (value: { detailId: string; thingId: string | null; words: string | null }) => `${value.detailId} ${value.thingId ?? value.words?.toLowerCase()}`;
  const was = before.sort((a, b) => a.set - b.set);
  const setBefore = (value: Parameters<typeof sameAs>[0]) => {
    const at = was.findIndex((one) => sameAs(one) === sameAs(value));
    return at < 0 ? 0 : (was.splice(at, 1)[0]?.set ?? 0);
  };
  const said = new Set<string>();
  const rows = values.flatMap(({ tag, detail: name, thingId = null, words = null, set: given }, position) => {
    // The tag was taken off, or this detail of it, while the entry was being written.
    const detail = known.find((one) => called(one.tag, tag) && called(one.name, name));
    if (!detail) return [];
    if (thingId !== null) {
      const thing = byId.get(thingId);
      if (!thing) throw new SaveProblem(400, `tagValues.${position}: that is not in your log`);
      if (thing.kind !== detail.kind) throw new SaveProblem(400, `tagValues.${position}: "${thing.name}" is a ${KIND_WORDS[thing.kind]}, and "${detail.name}" is not for that`);
    }
    const value = { detailId: detail.id, thingId, words };
    const set = given ?? setBefore(value);
    const key = `${set} ${sameAs(value)}`;
    if (said.has(key)) return [];
    said.add(key);
    return [{ tagId: detail.tagId, targetType: "entry" as const, targetId: entryId, ...value, set, position }];
  });
  // Counted from 0 for each tag, without gaps.
  const setsOf = (its: string) => [...new Set(rows.filter((row) => row.tagId === its).map(({ set }) => set))].sort((a, b) => a - b);
  if (rows.length > 0) await tx.insert(taggingValues).values(rows.map((row) => ({ ...row, set: setsOf(row.tagId).indexOf(row.set) })));
}
