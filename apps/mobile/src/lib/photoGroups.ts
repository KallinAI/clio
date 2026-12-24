import { type AboutPhotos, aboutPhotos, type PhotoGroupDTO } from "@forget-me-not/schema";
import { useLocalNotes } from "@/capture/hooks";

/** Where the next of your old photos are kept. It sits under "photos", so that it is read again along with every other page that shows them. */
export const PHOTO_GROUPS = ["photos", "groups"];

/** The groups that a note on this phone is about. As long as it is not sent, the server does not know. */
export function useWrittenHere(): string[] {
  return useLocalNotes().flatMap(({ photos }) => (photos ? [photos.group] : []));
}

/** What was said about a group before going on to the recorder. */
export function readAbout(sent: unknown): AboutPhotos | undefined {
  if (typeof sent !== "string") return undefined;
  try {
    return aboutPhotos.safeParse(JSON.parse(sent)).data;
  } catch {
    // It can be opened from anywhere, with anything in it.
    return undefined;
  }
}

/** What some photos go by next to their date: the album they are from, or where they were taken. */
export const placedIn = ({ album, where }: PhotoGroupDTO): string | null => album ?? where.find(({ on }) => on)?.name ?? null;
