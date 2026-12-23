import { addDays } from "@clio/schema";
import { and, between, eq, isNotNull } from "drizzle-orm";
import type { DbOrTx } from "../db/client.ts";
import { media, notes } from "../db/schema.ts";
import type { ImmichPhoto } from "./immich.ts";

/**
 * Photos that are on a note and in Immich too. Before a phone hands one over it
 * blanks out where that was taken, so the two are not the same to the last byte,
 * but they are exactly as long. Of the few taken around the day of a note, one
 * of that length is that very photo, and Immich knows when and where it is from
 * and who is in it.
 */
export interface OnNote {
  /** The photo in Immich, and the file on the note. */
  photoId: string;
  mediaId: string;
  noteId: string;
}

const DAY = 86_400_000;
const daysApart = (one: string, other: string) => Math.abs(Date.parse(one) - Date.parse(other)) / DAY;
/** What was written after midnight, or about the evening before, is a day away from the photo. */
const MOST_APART = 1;
const dayOf = ({ takenLocal }: ImmichPhoto) => takenLocal.slice(0, 10);

/** Which of some photos are on a note of yours, and keeps with each file what Immich knows about it. */
export async function onNotes(db: DbOrTx, ownerId: string, photos: readonly ImmichPhoto[]): Promise<OnNote[]> {
  const bySize = Map.groupBy(
    photos.filter(({ byteSize }) => byteSize !== null),
    ({ kind, byteSize }) => `${kind} ${byteSize}`,
  );
  const dates = [...new Set(photos.map(dayOf))].sort();
  const [first, last] = [dates[0], dates.at(-1)];
  if (first === undefined || last === undefined || bySize.size === 0) return [];

  const files = await db
    .select({ id: media.id, noteId: notes.id, day: notes.day, kind: media.kind, byteSize: media.byteSize, immichId: media.immichAssetId, takenAt: media.takenAt, lat: media.lat, lng: media.lng })
    .from(media)
    .innerJoin(notes, eq(notes.id, media.noteId))
    .where(
      and(
        eq(media.ownerId, ownerId),
        eq(notes.ownerId, ownerId),
        between(notes.day, addDays(first, -MOST_APART), addDays(last, MOST_APART)),
        // What has not arrived cannot stand in for anything.
        isNotNull(media.storedAt),
      ),
    );

  const found: OnNote[] = [];
  for (const file of files) {
    const same = (bySize.get(`${file.kind} ${file.byteSize}`) ?? []).filter((photo) => daysApart(dayOf(photo), file.day) <= MOST_APART);
    // Saved once more by another app, a photo has lost where it was.
    const photo = same.find(({ latitude }) => latitude !== null) ?? same[0];
    if (!photo) continue;
    found.push({ photoId: photo.id, mediaId: file.id, noteId: file.noteId });
    if (file.immichId === photo.id && file.takenAt?.toISOString() === photo.takenAt && file.lat === photo.latitude && file.lng === photo.longitude) continue;
    await db
      .update(media)
      .set({ immichAssetId: photo.id, takenAt: new Date(photo.takenAt), lat: photo.latitude, lng: photo.longitude })
      .where(and(eq(media.ownerId, ownerId), eq(media.id, file.id)));
  }
  return found;
}
