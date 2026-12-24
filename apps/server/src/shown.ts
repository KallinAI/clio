import { type aboutPhotos, PHOTOS_SOURCE } from "@forget-me-not/schema";
import { and, eq, exists, inArray, isNull, notExists, sql } from "drizzle-orm";
import type { z } from "zod";
import { freshId } from "./assist/match.ts";
import { knownFaces, setFace } from "./connect/connections.ts";
import { placesAt } from "./connect/photos.ts";
import type { DbOrTx } from "./db/client.ts";
import { entries, entryEvents, entryLinks, entryPhotos, entrySources, importRecords, notes, photoGroups, type ShownInPhotos, taggings, taggingValues, tags, things } from "./db/schema.ts";
import { addThings, tagTarget, townAmong } from "./things.ts";

/**
 * What a note about old photos gets from them: the photos themselves, who is in
 * them, where that was, and the tags you put on. It is kept with the group they
 * were in (connect/queue.ts), and goes on the entry of the note whenever that is
 * made, next to what your words say. Your words stay your own.
 *
 * Every function here is scoped to one owner. Nothing reads or writes across accounts.
 */

type Group = typeof photoGroups.$inferSelect;

const PLACE = "place:";
/** How one of your places goes among the places of a group. A town goes by the key it has in the photo import. */
export const placeKey = (placeId: string) => `${PLACE}${placeId}`;

const norm = (text: unknown) => (typeof text === "string" ? text.trim().toLowerCase() : "");

/**
 * Ties a note that has just arrived to the photos it is about. When those are
 * not there any more, or were written about on another device a moment ago, it
 * is a note of that day like any other.
 */
export async function claimGroup(tx: DbOrTx, ownerId: string, noteId: string, about: z.output<typeof aboutPhotos>): Promise<void> {
  const [group] = await tx.select().from(photoGroups).where(and(eq(photoGroups.id, about.group), eq(photoGroups.ownerId, ownerId))).for("update");
  if (!group || group.state === "done") return;

  const faces = await knownFaces(tx, ownerId, group.people.map(({ id }) => id));
  const there = group.people.filter(({ id }) => about.people.includes(id));
  for (const { id: immichId, name } of there) {
    if (faces.has(immichId) || !about.newPeople.includes(immichId)) continue;
    // Who it could be was asked. This is someone else, whatever the name.
    const person = { id: freshId(noteId, `face|${immichId}`), kind: "person" as const, name: name.slice(0, 200) };
    await addThings(tx, ownerId, [{ ...person, allowSameName: true }]);
    await setFace(tx, ownerId, immichId, person.id);
    faces.set(immichId, person);
  }

  const mine = await tx.select({ id: things.id, kind: things.kind, name: things.name, aliases: things.aliases, placeId: things.placeId, data: things.data }).from(things).where(and(eq(things.ownerId, ownerId), eq(things.kind, "place")));
  const town = group.town && (await townIn(tx, ownerId, group.town, mine));
  const around = group.spot ? placesAt(group.spot, mine).map(({ id }) => id) : [];
  const where = around.filter((id) => about.where.includes(placeKey(id)));
  if (group.town && about.where.includes(group.town.key)) where.push(town ?? (await addTown(tx, ownerId, group.town)));

  const tagged = await replaceImported(tx, ownerId, group, new Set([...[...faces.values()].map(({ id }) => id), ...around, ...(town ? [town] : [])]));
  const shown: ShownInPhotos = {
    links: [
      ...new Map(there.flatMap(({ id }) => faces.get(id)?.id ?? []).map((thingId) => [thingId, { role: "with" as const, thingId, detail: { medium: "in_person" as const } }])).values(),
      ...where.map((thingId) => ({ role: "at" as const, thingId, detail: {} })),
    ],
    tags: [...about.tags, ...tagged],
    photos: group.photos,
  };
  await tx.update(photoGroups).set({ state: "done", laterAt: null, noteId, shown }).where(eq(photoGroups.id, group.id));
  // It is about these photos, so it stays an entry by itself.
  await tx.update(notes).set({ alone: true }).where(eq(notes.id, noteId));
}

type Town = NonNullable<Group["town"]>;
interface MyPlace {
  id: string;
  kind: "person" | "place" | "dish" | "work";
  name: string;
  aliases: string[];
  placeId: string | null;
  data: Record<string, unknown>;
}

/** Which of your places a town is: what the photo import took it for, or the one town of that name. */
async function townIn(tx: DbOrTx, ownerId: string, town: Town, mine: readonly MyPlace[]): Promise<string | null> {
  const [before] = await tx
    .select({ id: importRecords.targetId })
    .from(importRecords)
    .where(and(eq(importRecords.ownerId, ownerId), eq(importRecords.source, PHOTOS_SOURCE), eq(importRecords.type, "thing"), eq(importRecords.sourceId, `town:${town.key}`)));
  const made = mine.find(({ id }) => id === before?.id || id === townId(ownerId, town));
  return (made ?? townAmong(mine, town))?.id ?? null;
}

const townId = (ownerId: string, { key }: Town) => freshId(ownerId, `town|${key}`);

async function addTown(tx: DbOrTx, ownerId: string, town: Town): Promise<string> {
  const id = townId(ownerId, town);
  const [latitude, longitude] = [town.center.latitude, town.center.longitude].map((degrees) => Number(degrees.toFixed(4)));
  const data = { category: "city", latitude, longitude, ...(town.region ? { region: town.region } : {}), ...(town.country ? { country: town.country } : {}) };
  // Whatever else goes by that name is somewhere else, or no town.
  await addThings(tx, ownerId, [{ id, kind: "place", name: town.name, data, allowSameName: true }]);
  return id;
}

/**
 * An entry the photo import made of these photos has no words, only who and
 * where. The one you write takes its place, and gets the tags you put on it,
 * which are the answer. When it says something more than these photos do, it
 * keeps that, with the photos that are left.
 */
async function replaceImported(tx: DbOrTx, ownerId: string, { photoIds }: Group, said: ReadonlySet<string>): Promise<string[]> {
  const isIn = and(eq(entryPhotos.entryId, entries.id), sql`${entryPhotos.immichId} = any(${sql.param(photoIds)}::uuid[])`);
  const its = await tx
    .select({ id: entries.id })
    .from(entries)
    .where(
      and(
        eq(entries.ownerId, ownerId),
        eq(entries.source, PHOTOS_SOURCE),
        isNull(entries.title),
        isNull(entries.body),
        exists(tx.select({ id: entryPhotos.immichId }).from(entryPhotos).where(isIn)),
        notExists(tx.select({ id: entrySources.id }).from(entrySources).where(eq(entrySources.entryId, entries.id))),
        notExists(tx.select({ id: entryEvents.eventId }).from(entryEvents).where(eq(entryEvents.entryId, entries.id))),
        notExists(tx.select({ id: taggingValues.id }).from(taggingValues).where(and(eq(taggingValues.targetType, "entry"), eq(taggingValues.targetId, entries.id)))),
      ),
    )
    .for("update");
  if (its.length === 0) return [];
  const ids = its.map(({ id }) => id);
  const tagged = await tx.selectDistinct({ name: tags.name }).from(taggings).innerJoin(tags, eq(tags.id, taggings.tagId)).where(and(eq(taggings.targetType, "entry"), inArray(taggings.targetId, ids)));
  const links = await tx.select({ entryId: entryLinks.entryId, thingId: entryLinks.thingId }).from(entryLinks).where(inArray(entryLinks.entryId, ids));
  const more = new Set(links.filter(({ thingId }) => !said.has(thingId)).map(({ entryId }) => entryId));
  const gone = ids.filter((id) => !more.has(id));
  if (gone.length > 0) {
    await tx.delete(taggings).where(and(eq(taggings.targetType, "entry"), inArray(taggings.targetId, gone)));
    await tx.delete(entries).where(inArray(entries.id, gone));
  }
  if (more.size > 0) await tx.delete(entryPhotos).where(and(inArray(entryPhotos.entryId, [...more]), sql`${entryPhotos.immichId} = any(${sql.param(photoIds)}::uuid[])`));
  return tagged.map(({ name }) => name);
}

export interface Shown extends ShownInPhotos {
  /** Which of all your places are towns: someone can be at one and at a place in it. */
  towns: ReadonlySet<string>;
}

/** What the photos of a note show. Null when it is not about any. */
export async function shownIn(tx: DbOrTx, ownerId: string, noteId: string): Promise<Shown | null> {
  const [found] = await tx
    .select({ shown: photoGroups.shown, tagsOff: notes.tagsOff })
    .from(photoGroups)
    .innerJoin(notes, eq(notes.id, photoGroups.noteId))
    .where(and(eq(photoGroups.noteId, noteId), eq(photoGroups.ownerId, ownerId)));
  if (!found?.shown) return null;
  const { links, tags, photos } = found.shown;
  const mine = await tx.select({ id: things.id, isTown: sql<boolean>`${things.data} ->> 'category' is not distinct from 'city'` }).from(things).where(and(eq(things.ownerId, ownerId), inArray(things.kind, ["person", "place"])));
  const off = found.tagsOff.map(norm);
  return {
    links: links.filter(({ thingId }) => mine.some(({ id }) => id === thingId)),
    tags: tags.filter((tag) => !off.includes(norm(tag))),
    photos,
    towns: new Set(mine.flatMap(({ id, isTown }) => (isTown ? [id] : []))),
  };
}

/** Puts what the photos of a note show on its entry, which so far has nothing but your words. */
export async function putShown(tx: DbOrTx, ownerId: string, noteId: string, entryId: string): Promise<void> {
  const shown = await shownIn(tx, ownerId, noteId);
  if (!shown) return;
  if (shown.links.length > 0) await tx.insert(entryLinks).values(shown.links.map(({ role, thingId, detail }, position) => ({ entryId, role, thingId, detail, position })));
  if (shown.photos.length > 0) {
    await tx
      .insert(entryPhotos)
      .values(shown.photos.map(({ id, kind, takenAt, latitude, longitude }) => ({ entryId, immichId: id, kind, takenAt: new Date(takenAt), lat: latitude, lng: longitude })))
      .onConflictDoNothing();
  }
  await tagTarget(tx, ownerId, "entry", entryId, shown.tags);
}
