import { addDays, localDay, type MediaKind } from "@forget-me-not/schema";
import { and, asc, between, eq, isNotNull } from "drizzle-orm";
import type { DbOrTx } from "../db/client.ts";
import { media, notes } from "../db/schema.ts";
import type { ImmichPhoto } from "./immich.ts";

/**
 * Photos that are on a note and in Immich too. Before a phone hands one over it
 * blanks out where that was taken, so the two are not the same to the last byte,
 * but they are exactly as long. Of the few taken around the day of a note, one
 * of that length is that very photo, and Immich knows when and where it is from
 * and who is in it.
 *
 * Now and then two photos are as long as each other. Then it goes by when they
 * were taken and when the notes were written, and where that does not tell, the
 * file stays without one: a wrong place is worse than none.
 */
export interface OnNote {
  /** The photo in Immich, and the file on the note. One that Immich has twice is there twice. */
  photoId: string;
  mediaId: string;
  noteId: string;
}

/** A file on a note, with what it was taken for before. */
export interface NoteFile {
  id: string;
  noteId: string;
  /** The day the note is about, and when it was written, which can be long after. */
  day: string;
  capturedAt: Date;
  timezone: string;
  kind: MediaKind;
  byteSize: number;
  sha256: string | null;
  immichId: string | null;
  /** Null as well for a screenshot, whichever photo that is. */
  takenAt: Date | null;
  lat: number | null;
  lng: number | null;
}

const MINUTE = 60_000;
const DAY = 1440 * MINUTE;
const daysApart = (one: string, other: string) => Math.abs(Date.parse(one) - Date.parse(other)) / DAY;
/** What was written after midnight, or about the evening before, is a day away from the photo. */
const MOST_APART = 1;
/** Written so soon after a photo was taken, a note with one has that very one. */
const JUST_TAKEN_MS = 10 * MINUTE;
/** What says when a photo was taken and when a note was written need not be the same to the second. */
const CLOCKS_APART_MS = 2 * MINUTE;

/** How well a photo goes with a file, the best first. One that is not there when a note is written can hardly be on it. */
const [JUST_TAKEN, SAME_DAY, NEXT_DAY, LATER] = [0, 1, 2, 3];

/** One photo as it was taken, with all there is of it in Immich. That is nothing for one that is not there to be looked at. */
interface Shot {
  photos: ImmichPhoto[];
  takenAt: string;
  day: string;
}

/** One photo as it was handed over, with all the notes that have it. */
interface Picture {
  files: NoteFile[];
  before: Shot | null;
}

const isLocated = ({ latitude }: ImmichPhoto) => latitude !== null;
const toTheSecond = (moment: string) => moment.slice(0, 19);
/** Saved once more by another app, a photo has lost where it was. Without that Immich may take one of its two clocks for another. */
const isCopy = (one: ImmichPhoto, other: ImmichPhoto) => toTheSecond(one.takenAt) === toTheSecond(other.takenAt) || one.takenLocal === other.takenLocal;

function shotsOf(photos: readonly ImmichPhoto[]): Shot[] {
  const groups: ImmichPhoto[][] = [];
  for (const photo of photos) {
    const its = groups.filter((group) => group.some((other) => isCopy(photo, other)));
    for (const group of its) groups.splice(groups.indexOf(group), 1);
    groups.push([...its.flat(), photo]);
  }
  return groups.flatMap((photos) => {
    const its = photos.find(isLocated) ?? photos[0];
    return its ? [{ photos, takenAt: its.takenAt, day: its.takenLocal.slice(0, 10) }] : [];
  });
}

/** What some files that are all the same one were taken for before: one of these photos, or one that is not among them. */
function knownAs(files: readonly NoteFile[], shots: readonly Shot[]): Shot | null {
  const known = files.flatMap(({ immichId, takenAt, timezone }) => {
    if (immichId === null) return [];
    const same = shots.find(({ photos }) => photos.some((photo) => photo.id === immichId));
    if (same || takenAt === null) return same ? [same] : [];
    const at = takenAt.toISOString();
    const its = shots.find(({ photos }) => photos.some((photo) => toTheSecond(photo.takenAt) === toTheSecond(at)));
    return [its ?? { photos: [], takenAt: at, day: localDay(takenAt, timezone) }];
  });
  return known.find(({ photos }) => photos.length > 0) ?? known[0] ?? null;
}

/** How well a photo goes with a picture, or null when it was taken on another day altogether. */
function fitOf({ files }: Picture, { takenAt, day }: Pick<Shot, "takenAt" | "day">): number | null {
  const fits = files.flatMap((file) => {
    const apart = daysApart(day, file.day);
    if (apart > MOST_APART) return [];
    const since = file.capturedAt.getTime() - Date.parse(takenAt);
    if (since < -CLOCKS_APART_MS) return [LATER];
    return [since <= JUST_TAKEN_MS ? JUST_TAKEN : apart === 0 ? SAME_DAY : NEXT_DAY];
  });
  if (fits.length === 0) return null;
  return fits.includes(LATER) ? LATER : Math.min(...fits);
}

/** Which picture is which photo, for those that are all as long as each other. One photo is never two pictures. */
function pair(pictures: readonly Picture[], shots: readonly Shot[]): Map<Picture, Shot> {
  const found = new Map<Picture, Shot>();
  const isFree = (shot: Shot) => ![...found.values()].includes(shot);
  // Where there is only one of each it is that one, even when a clock was wrong.
  const isAlone = pictures.length === 1 && shots.length === 1;
  /** What one could be, with how well that goes with it. */
  const couldBe = (picture: Picture) => {
    const { before } = picture;
    // Known to be one that is not here to be compared, it becomes only what goes with it better.
    const known = before && !shots.includes(before) ? (fitOf(picture, before) ?? LATER) : Infinity;
    return shots.filter(isFree).flatMap((shot) => {
      const fit = fitOf(picture, shot);
      if (fit === null) return [];
      // What it is already comes before anything that goes with it just as well.
      if (shot === before) return [{ shot, fit: fit - 0.5 }];
      return fit < known && (fit < LATER || isAlone) ? [{ shot, fit }] : [];
    });
  };
  /** The next one that goes with a photo better than with any other, while nothing else needs that photo as well. */
  const next = (): [Picture, Shot] | null => {
    const open = pictures.filter((picture) => !found.has(picture)).map((picture) => ({ picture, could: couldBe(picture) }));
    for (const { picture, could } of open) {
      const best = Math.min(...could.map(({ fit }) => fit));
      const [its, another] = could.filter(({ fit }) => fit === best);
      if (!its || another) continue;
      // A photo of the evening could be on a note of the day after just as well as on one of that very evening.
      const asGood = best === SAME_DAY ? NEXT_DAY : best;
      const isNeeded = open.some((other) => {
        const fit = other.picture === picture ? undefined : other.could.find(({ shot }) => shot === its.shot)?.fit;
        return fit !== undefined && fit <= asGood && !other.could.some((one) => one.shot !== its.shot && one.fit <= fit);
      });
      if (!isNeeded) return [picture, its.shot];
    }
    return null;
  };
  for (let its = next(); its; its = next()) found.set(...its);
  return found;
}

/**
 * Which photo each of some files is, with its copies behind it. Null is for one
 * that was taken for a photo it need not be. What is left out stays as it is.
 */
export function sortOut(files: readonly NoteFile[], photos: readonly ImmichPhoto[]): Map<string, ImmichPhoto[] | null> {
  const which = new Map<string, ImmichPhoto[] | null>();
  // A screenshot on a note is a photo like any other.
  const lengthOf = ({ kind, byteSize }: { kind: string; byteSize: number | null }) => `${kind === "screenshot" ? "photo" : kind} ${byteSize}`;
  const inImmich = Map.groupBy(photos, lengthOf);
  for (const [length, its] of Map.groupBy(files, lengthOf)) {
    const shots = shotsOf(inImmich.get(length) ?? []);
    if (shots.length === 0) continue;
    const were = [...Map.groupBy(its, ({ id, sha256 }) => sha256 ?? id).values()].map((files): Picture => ({ files, before: knownAs(files, shots) }));
    // Two that are not the same cannot both be one photo, so having been taken for it says nothing about either.
    const pictures = were.map(({ files, before }) => ({ files, before: were.filter((other) => other.before === before).length > 1 ? null : before }));
    const found = pair(pictures, shots);
    for (const [at, { files, before }] of were.entries()) {
      const shot = pictures[at] && found.get(pictures[at]);
      for (const { id, day, immichId } of files) {
        // Of its copies the one that says where it was goes first, and then the one it was before.
        const worth = (photo: ImmichPhoto) => 2 * Number(isLocated(photo)) + Number(photo.id === immichId);
        if (shot && daysApart(shot.day, day) <= MOST_APART) which.set(id, shot.photos.toSorted((one, other) => worth(other) - worth(one)));
        else if (!shot && before && shots.includes(before) && immichId !== null) which.set(id, null);
      }
    }
  }
  return which;
}

/** Which of some photos are on a note of yours, and keeps with each file what Immich knows about it. */
export async function onNotes(db: DbOrTx, ownerId: string, photos: readonly ImmichPhoto[]): Promise<OnNote[]> {
  const dates = photos.map(({ takenLocal }) => takenLocal.slice(0, 10)).sort();
  const [first, last] = [dates[0], dates.at(-1)];
  if (first === undefined || last === undefined) return [];

  const files = await db
    .select({ id: media.id, isScreenshot: media.isScreenshot, noteId: notes.id, day: notes.day, capturedAt: notes.capturedAt, timezone: notes.timezone, kind: media.kind, byteSize: media.byteSize, sha256: media.sha256, immichId: media.immichAssetId, takenAt: media.takenAt, lat: media.lat, lng: media.lng })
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
    )
    .orderBy(asc(notes.capturedAt), asc(notes.id), asc(media.position), asc(media.id));

  const which = sortOut(files, photos);
  const found: OnNote[] = [];
  for (const file of files) {
    const its = which.get(file.id);
    if (its === undefined) continue;
    for (const photo of its ?? []) found.push({ photoId: photo.id, mediaId: file.id, noteId: file.noteId });
    const [photo] = its ?? [];
    const isOfAScreen = photo?.kind === "screenshot";
    const now = {
      immichAssetId: photo?.id ?? null,
      // A chat from the morning says nothing about when the evening was that you told of.
      takenAt: photo && !isOfAScreen ? new Date(photo.takenAt) : null,
      lat: photo?.latitude ?? null,
      lng: photo?.longitude ?? null,
      isScreenshot: file.isScreenshot || isOfAScreen,
    };
    if (file.immichId === now.immichAssetId && file.takenAt?.getTime() === now.takenAt?.getTime() && file.lat === now.lat && file.lng === now.lng && file.isScreenshot === now.isScreenshot) continue;
    await db
      .update(media)
      .set(now)
      .where(and(eq(media.ownerId, ownerId), eq(media.id, file.id)));
  }
  return found;
}
