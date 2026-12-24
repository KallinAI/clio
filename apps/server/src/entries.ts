import {
  type EntryDTO,
  type entrySave,
  parseEntryDate,
  ROLE_TARGET_KINDS,
} from "@forget-me-not/schema";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { z } from "zod";
import { setFace } from "./connect/connections.ts";
import type { Db, DbOrTx } from "./db/client.ts";
import { entries, entryEvents, entryLinks, entryPhotos, entrySources, media, notes, taggings, tags } from "./db/schema.ts";
import { dropEntries, dropUnused, keepTheRest, settleNotes, takeOver, thingsIn } from "./placing.ts";
import { hydrateEntries } from "./queries.ts";
import { saveValues } from "./tags.ts";
import { addThings, KIND_WORDS, learnWhere, SaveProblem, tagTarget } from "./things.ts";

/** Every function here is scoped to one owner. Nothing reads or writes across accounts. */

/** The assistant saves it, from a note, and not you. `sourceId` says which of the note's entries a new one is. */
export interface ByAssistant {
  sourceId?: string;
  /** It may tell of several places, so where its photos were taken says nothing about any of them. */
  severalPlaces?: true;
  /** What it does not name any more, but will again in a moment. */
  keep?: readonly string[];
}

/**
 * Saves a whole entry: its words, links, tags and what it was built from.
 * Whatever the entry had before is replaced. Things that do not exist yet are
 * made in the same step, so nothing new is created unless the entry is saved.
 * This is the one way in, for what you write and for what the assistant fills
 * in.
 *
 * Safe to repeat: the app makes up the ids of the entry and of any new thing,
 * so sending the same save twice changes nothing the second time.
 *
 * A new thing with the same name as an existing one, or that is the same book
 * or show in its catalog, is never merged or duplicated on its own. The save is
 * held back and the matches are sent back, so the app can ask which was meant.
 */
export async function saveEntry(
  db: DbOrTx,
  ownerId: string,
  entryId: string,
  input: z.output<typeof entrySave>,
  byAssistant?: ByAssistant,
): Promise<{ entry: EntryDTO; created: boolean }> {
  const when = parseEntryDate(input.date);
  if (!when) throw new SaveProblem(400, "date: Expected YYYY, YYYY-MM or YYYY-MM-DD");
  const fields = {
    ...when,
    title: input.title?.trim() || null,
    body: input.body?.trim() ? input.body.trim() : null,
    status: input.status,
    // What you save is yours from then on, whoever wrote it first.
    clioAt: byAssistant ? sql`now()` : null,
  };

  return db.transaction(async (tx) => {
    const inserted = await tx
      .insert(entries)
      .values({ id: entryId, ownerId, ...fields, ...(byAssistant ? { source: "note", sourceId: byAssistant.sourceId ?? null } : {}) })
      .onConflictDoNothing({ target: entries.id })
      .returning();
    let row = inserted[0];
    const created = row !== undefined;
    if (!row) {
      const found = await tx
        .select({ id: entries.id })
        .from(entries)
        .where(and(eq(entries.id, entryId), eq(entries.ownerId, ownerId)))
        .for("update");
      if (!found[0]) throw new SaveProblem(404, "No such entry.");
      const updated = await tx
        .update(entries)
        .set({ ...fields, ...(byAssistant ? { updatedAt: sql`now()` } : {}) })
        .where(eq(entries.id, entryId))
        .returning();
      row = updated[0];
      if (!row) throw new Error("entry vanished while it was being saved");
    }

    // Things: the ones you already have, plus the ones this save makes.
    const byId = await addThings(tx, ownerId, input.newThings, byAssistant ? "note" : "manual");

    const linked = new Set<string>();
    const linkRows = input.links.map((link, position) => {
      const target = byId.get(link.thingId);
      if (!target) throw new SaveProblem(400, `links.${position}: that is not in your log`);
      if (!ROLE_TARGET_KINDS[link.role].includes(target.kind)) {
        throw new SaveProblem(400, `links.${position}: "${link.role}" cannot point at a ${KIND_WORDS[target.kind]}`);
      }
      const key = `${link.role}:${target.id}`;
      if (linked.has(key)) throw new SaveProblem(400, `links.${position}: "${target.name}" is linked the same way twice`);
      linked.add(key);
      return { entryId, thingId: target.id, role: link.role, detail: link.detail, position };
    });

    const usedHere = new Set([...input.links.map((link) => link.thingId), ...(input.tagValues ?? []).map((value) => value.thingId), ...input.newThings.map((thing) => thing.placeId)]);
    for (const thing of input.newThings) {
      if (!usedHere.has(thing.id)) throw new SaveProblem(400, `newThings: "${thing.name}" is not used by this entry`);
    }

    const linkedBefore = await thingsIn(tx, [entryId]);
    await tx.delete(entryLinks).where(eq(entryLinks.entryId, entryId));
    if (linkRows.length > 0) await tx.insert(entryLinks).values(linkRows);

    // What it says for the details of a tag goes with the tag. An older app does not know of those, so the tags that stay are left alone.
    await tx.execute(sql`
      delete from ${taggings} using ${tags} where ${tags.id} = ${taggings.tagId} and ${taggings.targetType} = 'entry' and ${taggings.targetId} = ${entryId}
        and lower(${tags.name}) not in (select lower(kept) from unnest(${sql.param(input.tags)}::text[]) as kept)`);
    await tagTarget(tx, ownerId, "entry", entryId, input.tags);
    if (input.tagValues) await saveValues(tx, ownerId, entryId, input.tagValues, byId);
    await dropUnused(tx, ownerId, linkedBefore.filter((id) => !usedHere.has(id) && !byAssistant?.keep?.includes(id)));

    const noteIds = [...new Set(input.noteIds)];
    const mediaIds = [...new Set(input.mediaIds)];
    if (noteIds.length > 0) {
      const found = await tx
        .select({ id: notes.id })
        .from(notes)
        .where(and(eq(notes.ownerId, ownerId), inArray(notes.id, noteIds)));
      if (found.length !== noteIds.length) throw new SaveProblem(400, "noteIds: one of these is not one of your notes");
    }
    if (mediaIds.length > 0) {
      const found = await tx
        .select({ id: media.id })
        .from(media)
        .where(and(eq(media.ownerId, ownerId), inArray(media.id, mediaIds)));
      if (found.length !== mediaIds.length) throw new SaveProblem(400, "mediaIds: one of these is not one of your files");
    }

    const before = await sourceNoteIds(tx, entryId);
    if (!byAssistant) await dropGuesses(tx, entryId);
    await tx.delete(entrySources).where(eq(entrySources.entryId, entryId));
    const sources = [
      ...noteIds.map((noteId) => ({ entryId, noteId })),
      ...mediaIds.map((mediaId) => ({ entryId, mediaId })),
    ];
    if (sources.length > 0) await tx.insert(entrySources).values(sources);
    if (!byAssistant && input.status === "confirmed") await takeOver(tx, ownerId, entryId, noteIds.filter((id) => !before.includes(id)));
    await settleNotes(tx, ownerId, [...new Set([...before, ...noteIds])], "place");

    // Photos and events that were not mentioned stay as they are. An older app on a phone does not know about them,
    // and saving an entry there should not take them off.
    const photos = [...new Map((input.photos ?? []).map((photo) => [photo.id, photo])).values()];
    if (input.photos) await tx.delete(entryPhotos).where(eq(entryPhotos.entryId, entryId));
    if (photos.length > 0) {
      await tx.insert(entryPhotos).values(
        photos.map(({ id, kind, takenAt, latitude, longitude }) => ({
          entryId,
          immichId: id,
          kind,
          takenAt: new Date(takenAt),
          lat: latitude,
          lng: longitude,
        })),
      );
    }
    if (input.events) {
      const events = [...new Map(input.events.map((event) => [event.id, event])).values()];
      await tx.delete(entryEvents).where(eq(entryEvents.entryId, entryId));
      if (events.length > 0) {
        await tx.insert(entryEvents).values(
          events.map(({ id, title, startsAt }) => ({ entryId, eventId: id, title, startsAt: startsAt === null ? null : new Date(startsAt) })),
        );
      }
    }
    if (input.status === "confirmed" && !byAssistant?.severalPlaces) await learnWhere(tx, input.links.filter(({ role }) => role === "at").map(({ thingId }) => thingId), photos);
    for (const named of input.photoPeople) {
      if (byId.get(named.personId)?.kind !== "person" || !linked.has(`with:${named.personId}`)) {
        throw new SaveProblem(400, "photoPeople: that person is not in this entry");
      }
      await setFace(tx, ownerId, named.immichId, named.personId);
    }

    const [entry] = await hydrateEntries(tx, ownerId, [row]);
    if (!entry) throw new Error("entry saved but could not be read back");
    return { entry, created };
  });
}

/**
 * Removes an entry, and with it the notes it was built from, unless another
 * entry uses them. They can be put back. People, places and other things it
 * mentioned stay, apart from those the assistant made for it that nothing else
 * mentions.
 */
export async function deleteEntry(db: Db, ownerId: string, entryId: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const found = await tx
      .select({ id: entries.id })
      .from(entries)
      .where(and(eq(entries.id, entryId), eq(entries.ownerId, ownerId)))
      .for("update");
    if (!found[0]) return false;
    const before = await sourceNoteIds(tx, entryId);
    const linked = await thingsIn(tx, [entryId]);
    await dropEntries(tx, [entryId]);
    await dropUnused(tx, ownerId, linked);
    await settleNotes(tx, ownerId, before, "dismiss");
    await keepTheRest(tx, before);
    return true;
  });
}

/** You took off somebody that the assistant had guessed, or put somebody else there. Then there is nothing left to ask. */
const dropGuesses = (tx: DbOrTx, entryId: string) =>
  tx.execute(sql`
    delete from asked as a using entry_sources as its
    where its.entry_id = ${entryId} and a.note_id = its.note_id and a.state = 'open' and a.about ? 'guess'
      and not exists (select 1 from entry_links as l join entry_sources as s on s.entry_id = l.entry_id where s.note_id = a.note_id and l.thing_id::text = a.about ->> 'guess')`);

async function sourceNoteIds(tx: DbOrTx, entryId: string): Promise<string[]> {
  const rows = await tx.select({ noteId: entrySources.noteId }).from(entrySources).where(eq(entrySources.entryId, entryId));
  return rows.map((row) => row.noteId).filter((id) => id !== null);
}

/** "That's right": what the assistant filled in is yours from now on. False when there is no such entry. */
export async function confirmEntry(db: DbOrTx, ownerId: string, entryId: string): Promise<boolean> {
  const mine = and(eq(entries.id, entryId), eq(entries.ownerId, ownerId));
  const right = await db.update(entries).set({ clioAt: null }).where(mine).returning({ id: entries.id });
  return right.length > 0;
}
