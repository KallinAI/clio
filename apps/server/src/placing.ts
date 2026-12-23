import { asWritten } from "@clio/schema";
import { and, asc, eq, inArray, or, sql } from "drizzle-orm";
import type { DbOrTx } from "./db/client.ts";
import { asked, entries, entryLinks, entrySources, listItems, media, notes, taggings, things } from "./db/schema.ts";

/**
 * A note is an entry from the moment it arrives, in its own words, and Clio
 * fills in the rest (assist/fill.ts). This is where a note and its entries are
 * kept together: what happens to one when the other changes or goes.
 *
 * Every function here is scoped to one owner. Nothing reads or writes across accounts.
 */

/** Clio wrote it, and nobody has changed it since. Only such an entry may be written over. */
export const isUntouched = sql<boolean>`(${entries.clioAt} is not null and ${entries.clioAt} = ${entries.updatedAt})`;

/** Which of a note's entries it is, as its source says. The first goes by the note's id alone. */
export const partOf = (noteId: string, at: number) => (at === 0 ? noteId : `${noteId}:${at + 1}`);

/** What a note says: what was typed, and the words of its recordings. */
export async function wordsOfNote(tx: DbOrTx, note: { id: string; text: string | null }): Promise<string> {
  const said = await tx
    .select({ transcript: media.transcript })
    .from(media)
    .where(eq(media.noteId, note.id))
    .orderBy(asc(media.position), asc(media.createdAt), asc(media.id));
  return [note.text, ...said.map(({ transcript }) => transcript)]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join("\n\n");
}

/** Your own words as an entry: a short note is its own title. Without any it is a photo, or a recording that is still to be turned into words. */
export function inOwnWords(words: string): { title: string | null; body: string | null } {
  if (words === "") return { title: null, body: null };
  const { title, body } = asWritten(words);
  return { title, body };
}

const lockNote = async (tx: DbOrTx, ownerId: string, noteId: string) =>
  (await tx.select().from(notes).where(and(eq(notes.id, noteId), eq(notes.ownerId, ownerId))).for("update"))[0];

export interface PlacedEntry {
  id: string;
  title: string | null;
  body: string | null;
  untouched: boolean;
  /** Clio wrote it, whatever happened to it since. */
  byClio: boolean;
  /** All the notes it was built from. */
  noteIds: string[];
}

/** The entries a note is in, in the order they are told in it. */
export async function entriesOfNote(tx: DbOrTx, noteId: string): Promise<PlacedEntry[]> {
  return tx
    .select({
      id: entries.id,
      title: entries.title,
      body: entries.body,
      untouched: isUntouched,
      byClio: sql<boolean>`${entries.clioAt} is not null`,
      noteIds: sql<string[]>`array(select its.note_id::text from entry_sources as its where its.entry_id = ${entries.id} and its.note_id is not null)`,
    })
    .from(entrySources)
    .innerJoin(entries, eq(entries.id, entrySources.entryId))
    .where(eq(entrySources.noteId, noteId))
    .orderBy(asc(entries.createdAt), asc(entries.sourceId), asc(entries.id))
    .for("update", { of: entries });
}

/** What entries say about people, places and the rest, by the ids of those. */
export async function thingsIn(tx: DbOrTx, entryIds: readonly string[]): Promise<string[]> {
  if (entryIds.length === 0) return [];
  const rows = await tx.selectDistinct({ id: entryLinks.thingId }).from(entryLinks).where(inArray(entryLinks.entryId, [...entryIds]));
  return rows.map(({ id }) => id);
}

export async function dropEntries(tx: DbOrTx, entryIds: readonly string[]): Promise<void> {
  if (entryIds.length === 0) return;
  await tx.delete(taggings).where(and(eq(taggings.targetType, "entry"), inArray(taggings.targetId, [...entryIds])));
  // Their links, sources and questions go with them.
  await tx.delete(entries).where(inArray(entries.id, [...entryIds]));
}

/**
 * Takes out what Clio made for a note and nothing uses any more, so that a name
 * it got wrong does not stay among your people. What you made or changed yourself stays.
 */
export async function dropUnused(tx: DbOrTx, ownerId: string, thingIds: readonly string[]): Promise<void> {
  if (thingIds.length === 0) return;
  // A dish belongs to its place, so the dishes go first.
  for (const kind of [sql`= 'dish'`, sql`<> 'dish'`]) {
    await tx.execute(sql`
      delete from things as t
      where t.owner_id = ${ownerId} and t.id = any(${sql.param([...thingIds])}::uuid[]) and t.kind ${kind}
        and t.source = 'note' and t.updated_at = t.created_at
        and not exists (select 1 from entry_links where thing_id = t.id)
        and not exists (select 1 from list_items where thing_id = t.id or suggested_by = t.id)
        and not exists (select 1 from things as dish where dish.place_id = t.id)
        and not exists (select 1 from thing_ids where thing_id = t.id)
        and not exists (select 1 from taggings where target_type = 'thing' and target_id = t.id)`);
  }
}

/** Gives a note an entry of its own, in its own words. With `reading` off, Clio leaves it at that. */
export async function placeNote(tx: DbOrTx, ownerId: string, noteId: string, reading: "waiting" | "off" = "waiting"): Promise<void> {
  const note = await lockNote(tx, ownerId, noteId);
  if (!note) return;
  // An entry you took this note out of may still go by its name.
  await tx
    .update(entries)
    .set({ source: "manual", sourceId: null })
    .where(and(eq(entries.ownerId, ownerId), eq(entries.source, "note"), or(eq(entries.sourceId, note.id), sql`${entries.sourceId} like ${`${note.id}:%`}`)));
  const [entry] = await tx
    .insert(entries)
    .values({ ownerId, day: note.day, datePrecision: "day", ...inOwnWords(await wordsOfNote(tx, note)), source: "note", sourceId: note.id, clioAt: sql`now()` })
    .returning({ id: entries.id });
  if (!entry) throw new Error("a note could not be made an entry");
  await tx.insert(entrySources).values({ entryId: entry.id, noteId: note.id });
  await tx.update(notes).set({ status: "used", readState: reading, readAttempts: 0, readNextAt: null, readError: null }).where(eq(notes.id, note.id));
}

/** Makes one entry of it that says only this, in place of whatever Clio had made of it. */
async function reduceTo(tx: DbOrTx, entryId: string, words: string): Promise<void> {
  await tx.delete(entryLinks).where(eq(entryLinks.entryId, entryId));
  await tx.delete(taggings).where(and(eq(taggings.targetType, "entry"), eq(taggings.targetId, entryId)));
  await tx.update(entries).set({ ...inOwnWords(words), clioAt: sql`now()`, updatedAt: sql`now()` }).where(eq(entries.id, entryId));
}

/**
 * The words of a note changed, or those of a recording arrived. What Clio had
 * made of it gives way to the words as they are now, and it is read again. An
 * entry you changed yourself stays as it is, unless it has no text yet.
 */
export async function wordsChanged(tx: DbOrTx, ownerId: string, noteId: string): Promise<void> {
  const note = await lockNote(tx, ownerId, noteId);
  if (!note || note.status === "dismissed") return;
  const words = await wordsOfNote(tx, note);
  const its = await entriesOfNote(tx, note.id);
  const [first, ...others] = its;
  if (!first) {
    if (note.status === "inbox") await placeNote(tx, ownerId, note.id);
    return;
  }
  if (its.some((entry) => !entry.untouched)) {
    if (others.length === 0 && !first.body && first.title?.trim() !== words) await tx.update(entries).set({ body: words || null }).where(eq(entries.id, first.id));
    return;
  }
  if (first.noteIds.length > 1) {
    const said = [first.title, first.body].filter(Boolean).join("\n\n");
    const all = said.includes(words) ? first.body : [first.body, words].filter(Boolean).join("\n\n");
    await tx.update(entries).set({ body: all, clioAt: sql`now()`, updatedAt: sql`now()` }).where(eq(entries.id, first.id));
    return;
  }
  const before = await thingsIn(tx, its.map(({ id }) => id));
  await dropEntries(tx, others.map(({ id }) => id));
  await reduceTo(tx, first.id, words);
  await tx.delete(asked).where(and(eq(asked.noteId, note.id), eq(asked.state, "open")));
  await dropUnused(tx, ownerId, before);
  await tx.update(notes).set({ readState: "waiting", readAttempts: 0, readNextAt: null, readError: null }).where(eq(notes.id, note.id));
}

/**
 * "Just my words": what Clio made of a note is undone, on lists too, and it is
 * an entry in your own words that Clio leaves alone. Notes that were joined
 * into one entry are one each again. What you changed yourself stays.
 */
export async function justOwnWords(tx: DbOrTx, ownerId: string, noteId: string): Promise<boolean> {
  const note = await lockNote(tx, ownerId, noteId);
  if (!note) return false;
  const joined = (await entriesOfNote(tx, note.id)).filter(({ byClio }) => byClio);
  const noteIds = [...new Set([note.id, ...joined.flatMap((entry) => entry.noteIds)])];
  const wished = await tx
    .delete(listItems)
    .where(and(inArray(listItems.noteId, noteIds), sql`${listItems.updatedAt} = ${listItems.createdAt}`))
    .returning({ thingId: listItems.thingId, suggestedBy: listItems.suggestedBy });
  const before = [...(await thingsIn(tx, joined.map(({ id }) => id))), ...wished.flatMap(({ thingId, suggestedBy }) => (suggestedBy ? [thingId, suggestedBy] : [thingId]))];
  await tx.delete(asked).where(inArray(asked.noteId, noteIds));

  for (const id of noteIds) {
    const its = await entriesOfNote(tx, id);
    const isMine = its.some(({ byClio }) => !byClio);
    if (isMine) {
      // Part of it is an entry of yours by now, so the rest keeps the words it has.
      for (const entry of its.filter(({ byClio }) => byClio)) await reduceTo(tx, entry.id, entry.body ?? entry.title ?? "");
      await tx.update(notes).set({ readState: "off" }).where(eq(notes.id, id));
    } else {
      await dropEntries(tx, its.map((entry) => entry.id));
      await placeNote(tx, ownerId, id, "off");
    }
  }
  await dropUnused(tx, ownerId, before);
  return true;
}

/** Takes a note out of the log. An entry of yours that uses it stays, and then so does the note. */
export async function dismissNote(tx: DbOrTx, ownerId: string, noteId: string): Promise<void> {
  const ids = (await entriesOfNote(tx, noteId)).filter((entry) => entry.untouched && entry.noteIds.length === 1).map(({ id }) => id);
  const before = await thingsIn(tx, ids);
  await dropEntries(tx, ids);
  await dropUnused(tx, ownerId, before);
  await settleNotes(tx, ownerId, [noteId], "dismiss");
}

/** Has Clio go over a note again, after "just my words" or when it could not be read. False when there is nothing it may change. */
export async function readAgain(tx: DbOrTx, ownerId: string, noteId: string): Promise<boolean> {
  const note = await lockNote(tx, ownerId, noteId);
  if (!note || note.status === "dismissed") return false;
  const its = await entriesOfNote(tx, note.id);
  if (its.length === 0 || its.some((entry) => !entry.untouched || entry.noteIds.length > 1)) return false;
  await tx.update(notes).set({ readState: "waiting", readAttempts: 0, readNextAt: null, readError: null }).where(eq(notes.id, note.id));
  return true;
}

/**
 * Brings notes in line after entries or lists changed. One that is in an entry
 * or put something on a list is used. One that was taken out of its entry gets
 * its own again, and one whose entry was deleted is gone with it.
 */
export async function settleNotes(tx: DbOrTx, ownerId: string, noteIds: readonly string[], left: "place" | "dismiss"): Promise<void> {
  if (noteIds.length === 0) return;
  const ids = [...noteIds];
  const usedRows = await tx
    .selectDistinct({ noteId: entrySources.noteId })
    .from(entrySources)
    .innerJoin(entries, eq(entries.id, entrySources.entryId))
    .where(and(eq(entries.ownerId, ownerId), eq(entries.status, "confirmed"), inArray(entrySources.noteId, ids)));
  const askedFor = await tx.selectDistinct({ noteId: listItems.noteId }).from(listItems).where(inArray(listItems.noteId, ids));
  const used = new Set([...usedRows, ...askedFor].map((row) => row.noteId));
  const here = await tx.select({ id: notes.id, status: notes.status }).from(notes).where(and(eq(notes.ownerId, ownerId), inArray(notes.id, ids)));
  for (const { id, status } of here) {
    if (used.has(id)) {
      if (status !== "used") await tx.update(notes).set({ status: "used" }).where(eq(notes.id, id));
    } else if (left === "dismiss") {
      await tx.update(notes).set({ status: "dismissed" }).where(eq(notes.id, id));
    } else if (status !== "dismissed") await placeNote(tx, ownerId, id);
  }
}

/** Notes you put into an entry by hand bring what they had: the entries Clio made of them go, since they would say it twice. */
export async function takeOver(tx: DbOrTx, ownerId: string, entryId: string, noteIds: readonly string[]): Promise<void> {
  for (const noteId of noteIds) {
    const its = (await entriesOfNote(tx, noteId)).filter((entry) => entry.id !== entryId && entry.untouched && entry.noteIds.every((id) => noteIds.includes(id)));
    const ids = its.map(({ id }) => id);
    const before = await thingsIn(tx, ids);
    await dropEntries(tx, ids);
    await dropUnused(tx, ownerId, before);
    if (ids.length > 0) await tx.update(notes).set({ readState: "off" }).where(and(eq(notes.id, noteId), eq(notes.ownerId, ownerId)));
  }
}

/** Notes from before they were entries: each still waiting becomes one. Done once, when the server starts. */
export async function placeWaiting(tx: DbOrTx): Promise<number> {
  const waiting = await tx.select({ id: notes.id, ownerId: notes.ownerId }).from(notes).where(eq(notes.status, "inbox")).orderBy(asc(notes.capturedAt), asc(notes.id));
  for (const { id, ownerId } of waiting) await placeNote(tx, ownerId, id);
  return waiting.length;
}
