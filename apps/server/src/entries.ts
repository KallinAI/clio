import {
  type EntryDTO,
  type entrySave,
  parsePartialDate,
  ROLE_TARGET_KINDS,
  type SameNameProblem,
  type ThingKind,
} from "@clio/schema";
import { and, eq, inArray } from "drizzle-orm";
import type { z } from "zod";
import { setFace } from "./connect/connections.ts";
import { distance, middle, pointOf, SAME_SPOT_M } from "./connect/stops.ts";
import type { Db, DbOrTx } from "./db/client.ts";
import { entries, entryEvents, entryLinks, entryPhotos, entrySources, media, notes, proposals, taggings, thingIds, things } from "./db/schema.ts";
import { tagTarget } from "./import/load.ts";
import { refKey, worksKnownAs } from "./lookup/works.ts";
import { hydrateEntries } from "./queries.ts";
import { type NamedThing, sameNameThings } from "./things.ts";

/** Every function here is scoped to one owner. Nothing reads or writes across accounts. */

/** A refusal the caller should pass on to the app as-is. */
export class EntryProblem extends Error {
  readonly status: 400 | 404 | 409;
  /** Set when the save was held back to ask which thing was meant. */
  readonly sameName?: SameNameProblem["sameName"];
  constructor(status: 400 | 404 | 409, message: string, sameName?: SameNameProblem["sameName"]) {
    super(message);
    this.status = status;
    this.sameName = sameName;
  }
}

const KIND_WORDS: Record<ThingKind, string> = {
  person: "person",
  place: "place",
  dish: "dish",
  work: "book, film or show",
};

/**
 * Saves a whole entry by hand: its words, links, tags and what it was built
 * from. Whatever the entry had before is replaced. Things that do not exist yet
 * are made in the same step, so nothing new is created unless the entry is saved.
 *
 * Safe to repeat: the app makes up the ids of the entry and of any new thing,
 * so sending the same save twice changes nothing the second time.
 *
 * A new thing with the same name as an existing one, or that is the same book
 * or show in its catalog, is never merged or duplicated on its own. The save is
 * held back and the matches are sent back, so the app can ask which was meant.
 */
export async function saveEntry(
  db: Db,
  ownerId: string,
  entryId: string,
  input: z.output<typeof entrySave>,
): Promise<{ entry: EntryDTO; created: boolean }> {
  const date = parsePartialDate(input.date);
  if (!date) throw new EntryProblem(400, "date: Expected YYYY, YYYY-MM or YYYY-MM-DD");
  const fields = {
    day: date.date,
    datePrecision: date.precision,
    title: input.title?.trim() || null,
    body: input.body?.trim() ? input.body.trim() : null,
    status: input.status,
  };

  return db.transaction(async (tx) => {
    const inserted = await tx
      .insert(entries)
      .values({ id: entryId, ownerId, ...fields })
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
      if (!found[0]) throw new EntryProblem(404, "No such entry.");
      const updated = await tx.update(entries).set(fields).where(eq(entries.id, entryId)).returning();
      row = updated[0];
      if (!row) throw new Error("entry vanished while it was being saved");
    }

    // Things: the ones you already have, plus the ones this save makes.
    const mine: NamedThing[] = await tx
      .select({ id: things.id, kind: things.kind, name: things.name, aliases: things.aliases, placeId: things.placeId })
      .from(things)
      .where(eq(things.ownerId, ownerId));
    const byId = new Map(mine.map((thing) => [thing.id, thing]));
    const looked = await worksKnownAs(tx, ownerId, input.newThings.flatMap((thing) => thing.catalog ?? []));
    const sameName: NonNullable<EntryProblem["sameName"]> = [];
    /** New places held back by the same-name question. Nothing is written once there is one. */
    const heldPlaces = new Set<string>();

    // Dishes point at places, so places and everything else go first.
    const fresh = [
      ...input.newThings.filter((thing) => thing.kind !== "dish"),
      ...input.newThings.filter((thing) => thing.kind === "dish"),
    ];
    for (const thing of fresh) {
      const already = byId.get(thing.id);
      if (already) {
        // This same save got through before. The thing is there; do not make it again.
        if (already.kind !== thing.kind) {
          throw new EntryProblem(400, `newThings: "${thing.name}" is already in your log as a ${KIND_WORDS[already.kind]}`);
        }
        continue;
      }

      let placeId: string | null = null;
      if (thing.placeId) {
        // Its place is waiting on the question, so this dish waits with it.
        if (heldPlaces.has(thing.placeId)) continue;
        const place = byId.get(thing.placeId);
        if (place?.kind !== "place") {
          throw new EntryProblem(400, `newThings: the place for "${thing.name}" is not one of your places`);
        }
        placeId = place.id;
      }

      const twin = thing.catalog && byId.get(looked.get(refKey(thing.catalog))?.id ?? "");
      const matches = [...new Set([...(twin ? [twin] : []), ...sameNameThings(mine, { kind: thing.kind, name: thing.name, placeId })])];
      if (matches.length > 0 && !thing.allowSameName) {
        sameName.push({
          id: thing.id,
          kind: thing.kind,
          name: thing.name,
          existing: matches.map((match) => ({ id: match.id, kind: match.kind, name: match.name })),
        });
        if (thing.kind === "place") heldPlaces.add(thing.id);
        continue;
      }

      const made = await tx
        .insert(things)
        .values({ id: thing.id, ownerId, kind: thing.kind, name: thing.name, data: thing.data ?? {}, placeId })
        .onConflictDoNothing({ target: things.id })
        .returning({ id: things.id });
      if (!made[0]) throw new EntryProblem(409, "That could not be saved. Please try again.");
      if (thing.catalog) await tx.insert(thingIds).values({ thingId: thing.id, source: thing.catalog.source, externalId: thing.catalog.id });
      const added: NamedThing = { id: thing.id, kind: thing.kind, name: thing.name, aliases: [], placeId };
      mine.push(added);
      byId.set(added.id, added);
    }

    if (sameName.length > 0) {
      const first = sameName[0];
      const others = first?.existing.map((match) => `"${match.name}"`).join(" and ");
      throw new EntryProblem(
        409,
        first
          ? `You already have ${others} in your log. Pick that one, or say that "${first.name}" is a different ${KIND_WORDS[first.kind]}.`
          : "One of the new names is already in your log.",
        sameName,
      );
    }

    const linked = new Set<string>();
    const linkRows = input.links.map((link, position) => {
      const target = byId.get(link.thingId);
      if (!target) throw new EntryProblem(400, `links.${position}: that is not in your log`);
      if (!ROLE_TARGET_KINDS[link.role].includes(target.kind)) {
        throw new EntryProblem(400, `links.${position}: "${link.role}" cannot point at a ${KIND_WORDS[target.kind]}`);
      }
      const key = `${link.role}:${target.id}`;
      if (linked.has(key)) throw new EntryProblem(400, `links.${position}: "${target.name}" is linked the same way twice`);
      linked.add(key);
      return { entryId, thingId: target.id, role: link.role, detail: link.detail, position };
    });

    const usedHere = new Set([...input.links.map((link) => link.thingId), ...input.newThings.map((thing) => thing.placeId)]);
    for (const thing of input.newThings) {
      if (!usedHere.has(thing.id)) throw new EntryProblem(400, `newThings: "${thing.name}" is not used by this entry`);
    }

    await tx.delete(entryLinks).where(eq(entryLinks.entryId, entryId));
    if (linkRows.length > 0) await tx.insert(entryLinks).values(linkRows);

    await tx.delete(taggings).where(and(eq(taggings.targetType, "entry"), eq(taggings.targetId, entryId)));
    await tagTarget(tx, ownerId, "entry", entryId, input.tags);

    const noteIds = [...new Set(input.noteIds)];
    const mediaIds = [...new Set(input.mediaIds)];
    if (noteIds.length > 0) {
      const found = await tx
        .select({ id: notes.id })
        .from(notes)
        .where(and(eq(notes.ownerId, ownerId), inArray(notes.id, noteIds)));
      if (found.length !== noteIds.length) throw new EntryProblem(400, "noteIds: one of these is not one of your notes");
    }
    if (mediaIds.length > 0) {
      const found = await tx
        .select({ id: media.id })
        .from(media)
        .where(and(eq(media.ownerId, ownerId), inArray(media.id, mediaIds)));
      if (found.length !== mediaIds.length) throw new EntryProblem(400, "mediaIds: one of these is not one of your files");
    }

    const before = await sourceNoteIds(tx, entryId);
    await tx.delete(entrySources).where(eq(entrySources.entryId, entryId));
    const sources = [
      ...noteIds.map((noteId) => ({ entryId, noteId })),
      ...mediaIds.map((mediaId) => ({ entryId, mediaId })),
    ];
    if (sources.length > 0) await tx.insert(entrySources).values(sources);
    await refreshNoteStatuses(tx, ownerId, [...new Set([...before, ...noteIds])]);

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
    const places = input.links.filter((link) => link.role === "at").map((link) => link.thingId);
    if (places.length === 1 && places[0] && input.status === "confirmed") await learnWhere(tx, places[0], photos);
    for (const named of input.photoPeople) {
      if (byId.get(named.personId)?.kind !== "person" || !linked.has(`with:${named.personId}`)) {
        throw new EntryProblem(400, "photoPeople: that person is not in this entry");
      }
      await setFace(tx, ownerId, named.immichId, named.personId);
    }

    // An entry saved under a suggestion's id is that suggestion, accepted. It stays accepted
    // even if the entry is deleted later, so a deleted entry is not suggested all over again.
    const accepted = await tx
      .update(proposals)
      .set({ status: "accepted" })
      .where(and(eq(proposals.id, entryId), eq(proposals.ownerId, ownerId)))
      .returning({ id: proposals.id });
    if (accepted[0] && created) await tx.update(entries).set({ source: "session" }).where(eq(entries.id, entryId));

    const [entry] = await hydrateEntries(tx, ownerId, [row]);
    if (!entry) throw new Error("entry saved but could not be read back");
    return { entry, created };
  });
}

/**
 * A place learns where it is from the photos of the first entry at it that has
 * any, so that a later stop there can suggest it. What it already knows is
 * never changed, and photos from all over town teach it nothing.
 */
async function learnWhere(tx: DbOrTx, placeId: string, photos: { latitude: number | null; longitude: number | null }[]): Promise<void> {
  const points = photos.map(pointOf).filter((point) => point !== null);
  const center = middle(points);
  if (!center || points.some((point) => distance(point, center) > SAME_SPOT_M)) return;
  const [place] = await tx.select({ data: things.data }).from(things).where(eq(things.id, placeId)).for("update");
  if (!place || place.data.category === "city" || place.data.latitude !== undefined || place.data.longitude !== undefined) return;
  const round = (degrees: number) => Math.round(degrees * 1e6) / 1e6;
  await tx
    .update(things)
    .set({ data: { ...place.data, latitude: round(center.latitude), longitude: round(center.longitude) } })
    .where(eq(things.id, placeId));
}

/**
 * Removes an entry. The notes it was built from go back to the inbox unless
 * another entry uses them. People, places and other things it mentioned stay.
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
    await tx.delete(taggings).where(and(eq(taggings.targetType, "entry"), eq(taggings.targetId, entryId)));
    // Its links and sources go with it.
    await tx.delete(entries).where(eq(entries.id, entryId));
    await refreshNoteStatuses(tx, ownerId, before);
    return true;
  });
}

async function sourceNoteIds(tx: DbOrTx, entryId: string): Promise<string[]> {
  const rows = await tx.select({ noteId: entrySources.noteId }).from(entrySources).where(eq(entrySources.entryId, entryId));
  return rows.map((row) => row.noteId).filter((id) => id !== null);
}

/**
 * A note is "used" while a confirmed entry is built from it, and goes back to
 * the inbox when none is. A suggestion that has not been accepted does not use up a note.
 */
async function refreshNoteStatuses(tx: DbOrTx, ownerId: string, noteIds: string[]): Promise<void> {
  if (noteIds.length === 0) return;
  const usedRows = await tx
    .selectDistinct({ noteId: entrySources.noteId })
    .from(entrySources)
    .innerJoin(entries, eq(entries.id, entrySources.entryId))
    .where(and(eq(entries.ownerId, ownerId), eq(entries.status, "confirmed"), inArray(entrySources.noteId, noteIds)));
  const used = usedRows.map((row) => row.noteId).filter((id) => id !== null);
  const free = noteIds.filter((id) => !used.includes(id));
  if (used.length > 0) {
    await tx
      .update(notes)
      .set({ status: "used" })
      .where(and(eq(notes.ownerId, ownerId), inArray(notes.id, used)));
  }
  if (free.length > 0) {
    await tx
      .update(notes)
      .set({ status: "inbox" })
      .where(and(eq(notes.ownerId, ownerId), inArray(notes.id, free), eq(notes.status, "used")));
  }
}
