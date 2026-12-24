import { asWritten } from "@forget-me-not/schema";
import { and, asc, eq, inArray, ne, notExists, or, sql } from "drizzle-orm";
import { madeFor } from "./assist/wishDrafts.ts";
import { takeBackOfNotes } from "./birthdays.ts";
import type { DbOrTx } from "./db/client.ts";
import { asked, entries, entryEvents, entryLinks, entryPhotos, entrySources, listItems, lists, media, notes, taggings, taggingValues } from "./db/schema.ts";
import { putShown } from "./shown.ts";
import { tagTarget } from "./things.ts";

/**
 * A note is an entry from the moment it arrives, in its own words, and the
 * assistant fills in the rest (assist/fill.ts). This is where a note and its
 * entries are kept together: what happens to one when the other changes or
 * goes.
 *
 * Every function here is scoped to one owner. Nothing reads or writes across accounts.
 */

/** The assistant wrote it, and nobody has changed it since. Only such an entry may be written over. */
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
  /** The assistant wrote it, whatever happened to it since. */
  byAssistant: boolean;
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
      byAssistant: sql<boolean>`${entries.clioAt} is not null`,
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
  const linked = await tx.selectDistinct({ id: entryLinks.thingId }).from(entryLinks).where(inArray(entryLinks.entryId, [...entryIds]));
  const named = await tx
    .selectDistinct({ id: taggingValues.thingId })
    .from(taggingValues)
    .where(and(eq(taggingValues.targetType, "entry"), inArray(taggingValues.targetId, [...entryIds])));
  return [...new Set([...linked, ...named].flatMap(({ id }) => id ?? []))];
}

/** Whoever and whatever you named in answers about some notes. That is put back when a note has been read again, and has to be there until then. */
export async function namedInAnswers(tx: DbOrTx, noteIds: readonly string[]): Promise<string[]> {
  if (noteIds.length === 0) return [];
  const rows = await tx.select({ made: asked.made }).from(asked).where(and(inArray(asked.noteId, [...noteIds]), eq(asked.state, "answered")));
  return [...new Set(rows.flatMap(({ made }) => made.map(({ thingId }) => thingId)))];
}

export async function dropEntries(tx: DbOrTx, entryIds: readonly string[]): Promise<void> {
  if (entryIds.length === 0) return;
  await tx.delete(taggings).where(and(eq(taggings.targetType, "entry"), inArray(taggings.targetId, [...entryIds])));
  // Their links, sources and questions go with them.
  await tx.delete(entries).where(inArray(entries.id, [...entryIds]));
}

/**
 * Takes out what the assistant made for a note and nothing uses any more, so
 * that a name it got wrong does not stay among your people. What you made or
 * changed yourself stays.
 */
export async function dropUnused(tx: DbOrTx, ownerId: string, thingIds: readonly string[]): Promise<void> {
  if (thingIds.length === 0) return;
  // A dish belongs to its place, so the dishes go first.
  for (const kind of [sql`= 'dish'`, sql`<> 'dish'`]) {
    await tx.execute(sql`
      delete from things as t
      where t.owner_id = ${ownerId} and t.id = any(${sql.param([...thingIds])}::uuid[]) and t.kind ${kind}
        and t.source = 'note' and t.updated_at = t.created_at and not t.data ? 'birthday'
        and not exists (select 1 from entry_links where thing_id = t.id)
        and not exists (select 1 from tagging_values where thing_id = t.id)
        and not exists (select 1 from list_items where thing_id = t.id or suggested_by = t.id)
        and not exists (select 1 from things as dish where dish.place_id = t.id)
        and not exists (select 1 from thing_ids where thing_id = t.id)
        and not exists (select 1 from taggings where target_type = 'thing' and target_id = t.id)`);
  }
}

/** What you said about a note besides its words: what its photos show, and tags. It is on its entry however often that is made. */
async function putYours(tx: DbOrTx, ownerId: string, note: Pick<typeof notes.$inferSelect, "id" | "tagsOn">, entryId: string): Promise<void> {
  await putShown(tx, ownerId, note.id, entryId);
  await tagTarget(tx, ownerId, "entry", entryId, note.tagsOn);
}

/** Gives a note an entry of its own, in its own words. With `reading` off, the assistant leaves it at that. */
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
  await putYours(tx, ownerId, note, entry.id);
  await tx.update(notes).set({ status: "used", readState: reading, readAttempts: 0, readNextAt: null, readError: null }).where(eq(notes.id, note.id));
}

/** Makes one entry of it that says only this, in place of whatever the assistant had made of it. */
async function reduceTo(tx: DbOrTx, entryId: string, words: string): Promise<void> {
  await tx.delete(entryLinks).where(eq(entryLinks.entryId, entryId));
  await tx.delete(entryPhotos).where(eq(entryPhotos.entryId, entryId));
  await tx.delete(entryEvents).where(eq(entryEvents.entryId, entryId));
  await tx.delete(taggings).where(and(eq(taggings.targetType, "entry"), eq(taggings.targetId, entryId)));
  await tx.update(entries).set({ ...inOwnWords(words), clioAt: sql`now()`, updatedAt: sql`now()` }).where(eq(entries.id, entryId));
}

/**
 * The words of a note changed, or those of a recording arrived. What the
 * assistant had made of it gives way to the words as they are now, and it is
 * read again. An entry you changed yourself stays as it is, unless it has no
 * text yet.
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
  await takeBackOfNotes(tx, [note.id]);
  const joined = its.filter((entry) => entry.noteIds.length > 1);
  if (joined.length > 0) {
    // It may be about something else now, so whatever it was joined to stands by itself until the day is gone over again.
    for (const { id } of joined) await takeApart(tx, ownerId, id, { alone: false });
    await dropEntries(tx, (await entriesOfNote(tx, note.id)).map(({ id }) => id));
    await placeNote(tx, ownerId, note.id);
    await tx.update(notes).set({ readVersion: 0 }).where(eq(notes.id, note.id));
    return;
  }
  const before = await thingsIn(tx, its.map(({ id }) => id));
  await dropEntries(tx, others.map(({ id }) => id));
  await reduceTo(tx, first.id, words);
  await putYours(tx, ownerId, note, first.id);
  await tx.delete(asked).where(and(eq(asked.noteId, note.id), eq(asked.state, "open")));
  const answers = await namedInAnswers(tx, [note.id]);
  await dropUnused(tx, ownerId, before.filter((id) => !answers.includes(id)));
  await tx.update(notes).set({ readState: "waiting", readVersion: 0, readAttempts: 0, readNextAt: null, readError: null }).where(eq(notes.id, note.id));
}

/**
 * "Just my words": what the assistant made of a note is undone, on lists too,
 * and it is an entry in your own words that the assistant leaves alone. Notes
 * that were joined into one entry are one each again. What you changed yourself
 * stays.
 */
export async function justOwnWords(tx: DbOrTx, ownerId: string, noteId: string): Promise<boolean> {
  const note = await lockNote(tx, ownerId, noteId);
  if (!note) return false;
  const joined = (await entriesOfNote(tx, note.id)).filter(({ byAssistant }) => byAssistant);
  const noteIds = [...new Set([note.id, ...joined.flatMap((entry) => entry.noteIds)])];
  const wished = await tx
    .delete(listItems)
    .where(and(inArray(listItems.noteId, noteIds), sql`${listItems.updatedAt} = ${listItems.createdAt}`))
    .returning({ thingId: listItems.thingId, suggestedBy: listItems.suggestedBy });
  // A list it asked for goes too, unless you made it your own, and so does one of the usual ones that was made for what was on it.
  await tx
    .delete(lists)
    .where(and(eq(lists.ownerId, ownerId), or(inArray(lists.noteId, noteIds), inArray(lists.id, noteIds.flatMap(madeFor))), sql`${lists.updatedAt} = ${lists.createdAt}`, notExists(tx.select({ id: listItems.id }).from(listItems).where(eq(listItems.listId, lists.id)))));
  const before = [...(await thingsIn(tx, joined.map(({ id }) => id))), ...wished.flatMap(({ thingId, suggestedBy }) => [thingId, suggestedBy].filter((id) => id !== null))];
  await takeBackOfNotes(tx, noteIds);
  await tx.delete(asked).where(inArray(asked.noteId, noteIds));

  for (const id of noteIds) {
    const its = await entriesOfNote(tx, id);
    const isMine = its.some(({ byAssistant }) => !byAssistant);
    if (isMine) {
      // Part of it is an entry of yours by now, so the rest keeps the words it has.
      const [note] = await tx.update(notes).set({ readState: "off" }).where(eq(notes.id, id)).returning({ tagsOn: notes.tagsOn });
      for (const entry of its.filter(({ byAssistant }) => byAssistant)) {
        await reduceTo(tx, entry.id, entry.body ?? entry.title ?? "");
        await tagTarget(tx, ownerId, "entry", entry.id, note?.tagsOn ?? []);
      }
    } else {
      await dropEntries(tx, its.map((entry) => entry.id));
      await placeNote(tx, ownerId, id, "off");
    }
  }
  await dropUnused(tx, ownerId, before);
  return true;
}

/**
 * Takes an entry that the assistant put together from several notes apart: each
 * note is an entry of its own again, and is read again. What you answered about
 * them is kept. With `alone` they stay apart from then on. False when there is
 * no such entry, or when it is yours by now.
 */
export async function takeApart(tx: DbOrTx, ownerId: string, entryId: string, { alone }: { alone: boolean }): Promise<boolean> {
  const sources = await tx
    .select({ id: notes.id })
    .from(entrySources)
    .innerJoin(entries, eq(entries.id, entrySources.entryId))
    .innerJoin(notes, eq(notes.id, entrySources.noteId))
    .where(and(eq(entrySources.entryId, entryId), eq(entries.ownerId, ownerId)));
  if (sources.length < 2) return false;
  // The notes first, like everything else that changes their entries.
  const its = await tx.select().from(notes).where(inArray(notes.id, sources.map(({ id }) => id))).orderBy(asc(notes.id)).for("update");
  const [joined] = await tx.select({ row: entries, byAssistant: sql<boolean>`${entries.clioAt} is not null` }).from(entries).where(eq(entries.id, entryId)).for("update");
  if (!joined?.byAssistant) return false;

  const noteIds = its.map(({ id }) => id);
  const said = [joined.row.title, ...(joined.row.body ?? "").split(/\n\s*\n/)].map((words) => words?.trim() ?? "").filter(Boolean);
  const before = await thingsIn(tx, [entryId]);
  // What was answered would go with the entry it is about.
  await tx.delete(asked).where(and(inArray(asked.noteId, noteIds), eq(asked.state, "open"), or(eq(asked.entryId, entryId), ne(asked.kind, "list"))));
  const answers = await tx.update(asked).set({ entryId: null }).where(and(inArray(asked.noteId, noteIds), eq(asked.entryId, entryId))).returning({ id: asked.id, made: asked.made });
  const answered = answers.map(({ id }) => id);
  const inAnswers = new Set(answers.flatMap(({ made }) => made.map(({ thingId }) => thingId)));
  await dropEntries(tx, [entryId]);

  for (const note of its) {
    const parts = await entriesOfNote(tx, note.id);
    if (parts.every((part) => part.untouched && part.noteIds.length === 1)) {
      before.push(...(await thingsIn(tx, parts.map(({ id }) => id))));
      await dropEntries(tx, parts.map(({ id }) => id));
      await placeNote(tx, ownerId, note.id);
      // With other parts, there is no telling which of them an answer was about.
      const [first] = parts.length === 0 ? await entriesOfNote(tx, note.id) : [];
      if (first) await tx.update(asked).set({ entryId: first.id }).where(and(inArray(asked.id, answered), eq(asked.noteId, note.id)));
    } else {
      // Another part of it is yours, or in yet another entry. This part gets its own words back, and is not read again.
      const words = await wordsOfNote(tx, note);
      const taken = await tx.select({ sourceId: entries.sourceId }).from(entries).where(and(eq(entries.ownerId, ownerId), eq(entries.source, "note")));
      const free = [...Array(100).keys()].map((at) => partOf(note.id, at)).find((sourceId) => !taken.some((other) => other.sourceId === sourceId));
      const own = said.filter((piece) => words.includes(piece)).join("\n\n");
      if (own) {
        const [entry] = await tx
          .insert(entries)
          .values({ ownerId, day: note.day, datePrecision: "day", ...inOwnWords(own), source: "note", sourceId: free ?? null, clioAt: sql`now()` })
          .returning({ id: entries.id });
        if (!entry) continue;
        await tx.insert(entrySources).values({ entryId: entry.id, noteId: note.id });
        await tagTarget(tx, ownerId, "entry", entry.id, note.tagsOn);
      }
    }
  }
  if (alone) await tx.update(notes).set({ alone: true }).where(inArray(notes.id, noteIds));
  // Someone you named in an answer is put back once the note has been read.
  await dropUnused(tx, ownerId, before.filter((id) => !inAnswers.has(id)));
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

/** Has the assistant go over a note again, after "just my words" or when it could not be read. Says why not when it may change nothing: you changed the entry, or another one that came of the same note. */
export async function readAgain(tx: DbOrTx, ownerId: string, noteId: string): Promise<null | "gone" | "changed" | "other changed" | "joined"> {
  const note = await lockNote(tx, ownerId, noteId);
  if (!note || note.status === "dismissed") return "gone";
  const its = await entriesOfNote(tx, note.id);
  if (its.length === 0) return "gone";
  if (its.some((entry) => !entry.untouched)) return its.length > 1 ? "other changed" : "changed";
  if (its.some((entry) => entry.noteIds.length > 1)) return "joined";
  await tx.update(notes).set({ readState: "waiting", readVersion: 0, readAttempts: 0, readNextAt: null, readError: null }).where(eq(notes.id, note.id));
  return null;
}

/** Nothing of these notes goes to the model any more. One you put back is read from the start. */
const stopReading = (tx: DbOrTx, noteIds: readonly string[]) =>
  tx.update(notes).set({ readState: "off", readNextAt: null, readError: null }).where(and(inArray(notes.id, [...noteIds]), eq(notes.readState, "waiting")));

/** Higher than any version of the reading (`READING_VERSION` in assist/fill.ts), so that none goes over a note by itself again. */
const READ_FOR_GOOD = 1_000;

/**
 * You deleted one of the entries these notes are. Read again, they would bring
 * it back, so what else came of them stays the way it is unless you ask.
 */
export async function keepTheRest(tx: DbOrTx, noteIds: readonly string[]): Promise<void> {
  if (noteIds.length === 0) return;
  await tx
    .update(notes)
    .set({ readState: "done", readVersion: READ_FOR_GOOD, readNextAt: null, readError: null })
    .where(and(inArray(notes.id, [...noteIds]), inArray(notes.readState, ["waiting", "done"]), sql`exists (select 1 from entry_sources as s where s.note_id = ${notes.id})`));
}

/**
 * Brings notes in line after entries or lists changed. One that is in an entry,
 * put something on a list or asked for a list is used. One that was taken out of its entry gets
 * its own again, and one whose entry was deleted is gone with it. One that is in no entry any
 * more is not read either, also when something of it is still on a list.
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
  const made = await tx.selectDistinct({ noteId: lists.noteId }).from(lists).where(inArray(lists.noteId, ids));
  const used = new Set([...usedRows, ...askedFor, ...made].map((row) => row.noteId));
  const here = await tx.select({ id: notes.id, status: notes.status }).from(notes).where(and(eq(notes.ownerId, ownerId), inArray(notes.id, ids)));
  if (left === "dismiss") await stopReading(tx, here.flatMap(({ id }) => (usedRows.some(({ noteId }) => noteId === id) ? [] : [id])));
  for (const { id, status } of here) {
    if (used.has(id)) {
      if (status !== "used") await tx.update(notes).set({ status: "used" }).where(eq(notes.id, id));
    } else if (left === "dismiss") {
      await tx.update(notes).set({ status: "dismissed" }).where(eq(notes.id, id));
    } else if (status !== "dismissed") await placeNote(tx, ownerId, id);
  }
}

/** Notes you put into an entry by hand bring what they had: the entries the assistant made of them go, since they would say it twice. */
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
