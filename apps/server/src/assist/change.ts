import type { EntryDTO, entrySave, newThing, ThingKind } from "@clio/schema";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { z } from "zod";
import type { Db, DbOrTx } from "../db/client.ts";
import { type AskedAbout, entries, entrySources, notes, things } from "../db/schema.ts";
import { saveEntry } from "../entries.ts";
import { isUntouched } from "../placing.ts";
import { hydrateEntries } from "../queries.ts";
import { sameNameThings, SaveProblem } from "../things.ts";
import { freshId, type KnownThing, nameKey, norm, resolveName } from "./match.ts";

/**
 * Changes to an entry that is there already: the way an answer says, or when
 * several are made one. They go through the same save as everything else.
 *
 * Every function here is scoped to one owner. Nothing reads or writes across accounts.
 */

export type Save = z.output<typeof entrySave>;
export type NewThing = z.output<typeof newThing>;

/** More than this about one entry is an interrogation. The names come first: what is saved depends on them. */
export const MOST_QUESTIONS = 3;

/** An entry as it is, ready to be saved with a change. Photos, events and what it says for the details of its tags are left out, which keeps them. */
export const asSave = (entry: EntryDTO): Save => ({
  date: entry.date,
  title: entry.title,
  body: entry.body,
  status: entry.status,
  tags: entry.tags,
  links: entry.links.map(({ role, detail, thing }) => ({ role, detail, thingId: thing.id })),
  newThings: [],
  noteIds: entry.sources.notes.map(({ id }) => id),
  mediaIds: entry.sources.media.map(({ id }) => id),
  photoPeople: [],
});

/** Adds a link, or what is new about one that is there. Where it was goes first. */
export function put(save: Save, link: Save["links"][number]): void {
  const there = save.links.find((other) => other.role === link.role && other.thingId === link.thingId);
  if (there) there.detail = { ...there.detail, ...link.detail };
  else if (link.role === "at") save.links.unshift(link);
  else save.links.push(link);
}

/** Changes an entry as it is now. One that nobody touched since Clio wrote it stays Clio's. */
export async function changeEntry(tx: DbOrTx, ownerId: string, entryId: string | null, change: (save: Save) => void | Promise<void>): Promise<void> {
  if (!entryId) return;
  const mine = and(eq(entries.id, entryId), eq(entries.ownerId, ownerId));
  const rows = await tx.select().from(entries).where(mine).for("update");
  const [state] = await tx.select({ untouched: isUntouched }).from(entries).where(mine);
  const [entry] = await hydrateEntries(tx, ownerId, rows);
  if (!entry || !state) throw new SaveProblem(404, "That entry is no longer here.");
  const save = asSave(entry);
  await change(save);
  await saveEntry(tx, ownerId, entryId, save, state.untouched ? {} : undefined);
}

/**
 * Takes a tag off an entry. Its notes keep that in mind, so that Clio does not
 * put it there again however often it reads them. That is no change to anything
 * else in the entry: one that is Clio's stays so. False when there is no such entry.
 */
export const takeTagOff = (db: Db, ownerId: string, entryId: string, tag: string): Promise<boolean> =>
  db.transaction(async (tx) => {
    const [entry] = await tx.select({ id: entries.id }).from(entries).where(and(eq(entries.id, entryId), eq(entries.ownerId, ownerId)));
    if (!entry) return false;
    const sources = await tx.select({ noteId: entrySources.noteId }).from(entrySources).where(eq(entrySources.entryId, entryId));
    const noteIds = sources.flatMap(({ noteId }) => noteId ?? []).sort();
    // The notes first, like everything else that changes their entries.
    if (noteIds.length > 0) {
      await tx
        .update(notes)
        .set({ tagsOff: sql`array_append(array_remove(${notes.tagsOff}, ${tag}), ${tag})`, updatedAt: sql`${notes.updatedAt}` })
        .where(and(eq(notes.ownerId, ownerId), inArray(notes.id, noteIds)));
    }
    await changeEntry(tx, ownerId, entryId, (save) => {
      save.tags = save.tags.filter((one) => norm(one) !== norm(tag));
    });
    return true;
  });

/** The new thing a name stands for. Its id is worked out from the note, so that it is made once however often this runs. */
export const freshThing = (noteId: string, { kind, name, data = {}, placeId, sameNameOk = false }: { kind: ThingKind; name: string; data?: Record<string, unknown>; placeId: string | null; sameNameOk?: boolean }): NewThing => ({
  id: freshId(noteId, nameKey({ kind, name, placeId })),
  kind,
  name,
  data,
  ...(placeId ? { placeId } : {}),
  allowSameName: sameNameOk,
});

/** Puts what was had at a place on an entry, once it is clear which place that is. */
export function putDishes(save: Save, noteId: string, placeId: string, dishes: NonNullable<AskedAbout["dishes"]>, mine: readonly KnownThing[]): void {
  for (const { role, name, detail } of dishes) {
    const found = resolveName(mine, { kind: "dish", name, placeId }, undefined);
    if (found.type === "known") put(save, { role, thingId: found.thing.id, detail });
    else {
      const fresh = freshThing(noteId, { kind: "dish", name, placeId });
      if (!save.newThings.some(({ id }) => id === fresh.id)) save.newThings.push(fresh);
      put(save, { role, thingId: fresh.id, detail });
    }
  }
}

/** The dishes of an entry that Clio made without knowing where they were had belong to the place, now that it is known. */
export async function moveDishes(tx: DbOrTx, ownerId: string, save: Save, placeId: string, mine: readonly KnownThing[]): Promise<void> {
  const eaten = save.links.filter(({ role }) => role === "ate" || role === "drank").map(({ thingId }) => thingId);
  if (eaten.length === 0) return;
  const loose = await tx
    .select({ id: things.id, name: things.name })
    .from(things)
    .where(
      and(
        eq(things.ownerId, ownerId),
        inArray(things.id, eaten),
        eq(things.source, "note"),
        sql`${things.placeId} is null and ${things.updatedAt} = ${things.createdAt}`,
        sql`(select count(*) from entry_links where thing_id = ${things.id}) = 1`,
        sql`not exists (select 1 from tagging_values where thing_id = ${things.id})`,
        sql`not exists (select 1 from list_items where thing_id = ${things.id})`,
      ),
    );
  for (const { id, name } of loose) {
    const [same] = sameNameThings(mine, { kind: "dish", name, placeId });
    if (same) for (const link of save.links.filter(({ thingId }) => thingId === id)) link.thingId = same.id;
    // Still only Clio's, so its time of change stays what it was.
    else await tx.update(things).set({ placeId, updatedAt: sql`${things.createdAt}` }).where(eq(things.id, id));
  }
}
