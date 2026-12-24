import { type LoosePhoto, type MorePhotosDTO, type ShareChoices, type ShareDTO, type ShareLookDTO, type ShareOf, shareOf, type SharePhoto } from "@forget-me-not/schema";
import { api } from "./api";
import { dateOf, formatDate, plural } from "./format";
import { fromServer } from "./useSessionHeaders";

/** Where the pages you shared are kept, and whether this server can share at all. */
export const SHARES = ["shares"];

/** What a page is to be made of, as it stands in the address of the screen that makes it. */
export function paramsOf(of: ShareOf): Record<string, string> {
  if ("tag" in of) return { tag: of.tag };
  if ("from" in of) return { from: of.from, to: of.to };
  return { entries: of.entries.join(",") };
}

/** The same read back. Null when it is nothing a page can be made of: that address can be opened from anywhere. */
export function ofParams({ tag, from, to, entries }: Record<string, string | string[] | undefined>): ShareOf | null {
  return shareOf.safeParse(typeof tag === "string" ? { tag } : typeof entries === "string" ? { entries: entries.split(",") } : { from, to }).data ?? null;
}

export const isSameOf = (one: ShareOf, other: ShareOf): boolean => JSON.stringify(paramsOf(one)).toLowerCase() === JSON.stringify(paramsOf(other)).toLowerCase();

/** A page while you choose what goes on it. */
export interface PageDraft {
  /** Made up here, so that sharing it twice makes one page. */
  id: string;
  choices: ShareChoices;
  /** What was chosen for the entries that are not on it right now, in case one comes back. */
  aside: ShareChoices["entries"];
}

/** The photos found for a page that none of its entries has, by day and oldest first, with those that are on it already even when they cannot be read just now. */
export function photosBesides({ entries }: Pick<ShareLookDTO, "entries">, found: Pick<MorePhotosDTO, "photos" | "onNotes"> | undefined, chosen: readonly LoosePhoto[]): Map<string, LoosePhoto[]> {
  const theirs = new Set(entries.flatMap(({ photos }) => photos.map(({ id }) => id)));
  // What was put on a note is there already, by the id of the file on it.
  for (const { photo, file } of found?.onNotes ?? []) if (theirs.has(file)) theirs.add(photo);
  const besides = new Map([...(found?.photos ?? []).filter(({ id }) => !theirs.has(id)), ...chosen].map((photo) => [photo.id, photo]));
  const days = new Map<string, LoosePhoto[]>();
  for (const photo of [...besides.values()].sort((one, other) => (one.at < other.at ? -1 : one.at > other.at ? 1 : 0))) days.set(photo.date, [...(days.get(photo.date) ?? []), photo]);
  return days;
}

/** "3 entries, 12 photos" */
export const countOn = ({ entries, photos }: { entries: number; photos: number }): string =>
  [entries > 0 ? plural(entries, "entry", "entries") : null, photos > 0 ? plural(photos, "photo", "photos") : null].filter((part) => part !== null).join(", ");

/** What became of a page, in a line. */
export function stateOf({ making, url, endsAt, ended, problem }: ShareDTO): string {
  if (making) return "Being made";
  if (url) return endsAt ? `Up until ${formatDate(dateOf(endsAt))}` : "Up until you take it down";
  if (ended === "stopped") return "You took it down";
  if (ended === "over") return "Its time was over";
  if (ended === "gone") return "Not up any more";
  return problem ? "Could not be made" : "Not shared yet";
}

export const HOW_LONG: { days: ShareChoices["days"]; label: string }[] = [
  { days: null, label: "Until I take it down" },
  { days: 365, label: "A year" },
  { days: 30, label: "A month" },
  { days: 7, label: "A week" },
];

/** Where the picture of something that can go on a page is loaded from. */
export const sharedPhotoSource = ({ id, from }: SharePhoto, size: "small" | "large", headers: Record<string, string> | null) =>
  fromServer(from === "note" ? api.mediaFileUrl(id) : api.photoUrl(id, size), headers);
