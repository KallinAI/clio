import type { CheckedEntry, CheckedLink } from "@forget-me-not/schema";
import { norm, words } from "./match.ts";
import type { DayMaterial, PhotoGroup } from "./prompt.ts";

/**
 * What the day's photos add to a reply. The model only says which group of
 * photos shows which entry. Who was there and where it was is filled in here,
 * from what the log already knows about the people and places in the photos, and
 * marked as coming from them, so you can see it was not something you said.
 */

export type Named = { name: string; aliases: string[] };
export const namesOf = (thing: Named) => [thing.name, ...thing.aliases];

const holds = (outer: string[], inner: string[]) => inner.length > 0 && inner.every((word) => outer.includes(word));

/** The people or places in the log a name could mean: the ones called exactly that, or else the ones it is part of. */
export function meant<T extends Named>(name: string, known: readonly T[]): T[] {
  const exact = known.filter((thing) => namesOf(thing).some((other) => norm(other) === norm(name)));
  if (exact.length > 0) return exact;
  const wanted = words(name);
  return known.filter((thing) => namesOf(thing).some((other) => holds(words(other), wanted) || holds(wanted, words(other))));
}

/** Every "with" is a call, a video call or a message, so no photo shows it. */
export function fromAfar(entry: CheckedEntry): boolean {
  const people = entry.links.filter((link) => link.role === "with");
  return people.length > 0 && people.every((link) => link.medium !== null && link.medium !== "in_person");
}

/** The places in the log an entry says it was at. */
function placesOf(entry: CheckedEntry, material: DayMaterial): DayMaterial["places"] {
  return entry.links.filter((link) => link.role === "at").flatMap((link) => meant(link.name, material.places));
}

/** Whether a group was taken at the place an entry says it was. Null when that cannot be told. */
function samePlace(entry: CheckedEntry, group: PhotoGroup, material: DayMaterial): boolean | null {
  const places = placesOf(entry, material);
  if (places.some((place) => group.places.includes(place.name))) return true;
  return group.located && places.length > 0 && places.every((place) => place.located) ? false : null;
}

/** Settles which groups each entry keeps. A group ends up with one entry at most. */
function shareOut(entries: readonly CheckedEntry[], material: DayMaterial): number[][] {
  const kept: number[][] = entries.map(() => []);
  material.photos.forEach((group, index) => {
    const number = index + 1;
    const could = entries.map((entry, at) => ({ at, entry, there: samePlace(entry, group, material) })).filter(({ entry, there }) => !fromAfar(entry) && there !== false);
    const claimed = could.filter(({ entry }) => entry.photos.includes(number));
    // Taken at the only place an entry was at, and at no other time: it is of that, claimed or not.
    const there = could.filter((one) => one.there);
    const once = material.photos.filter((other) => other.places.some((place) => group.places.includes(place))).length === 1;
    const winner = claimed.find((one) => one.there) ?? claimed[0] ?? (once && there.length === 1 ? there[0] : undefined);
    if (winner) kept[winner.at]?.push(number);
  });
  return kept;
}

/** A link with nothing on it yet. */
export const BLANK = { kind: null, workMedium: null, medium: null, reaction: null, progress: null, season: null, episodes: null };

/** Gives an entry the people and the place its photos show, where it does not have them yet. */
function fillIn(entry: CheckedEntry, groups: readonly PhotoGroup[], material: DayMaterial): CheckedEntry {
  const links = [...entry.links];

  for (const name of new Set(groups.flatMap((group) => group.people))) {
    const at = links.findIndex((link) => link.role === "with" && meant(link.name, material.people).some((person) => person.name === name));
    const link = links[at];
    if (!link) {
      links.push({ ...BLANK, role: "with", name, medium: "in_person", fromPhotos: true });
      continue;
    }
    // "Sam" could be two people, and the photos show which one it was.
    const settled: Partial<CheckedLink> = meant(link.name, material.people).length > 1 ? { name, fromPhotos: true } : {};
    links[at] = { ...link, ...settled, medium: link.medium ?? "in_person" };
  }

  const places = [...new Set(groups.flatMap((group) => group.places))];
  const at = links.findIndex((link) => link.role === "at");
  const said = links[at];
  if (!said) {
    // Two places side by side cannot be told apart from a photo, so neither is picked.
    if (places.length === 1 && places[0]) links.unshift({ ...BLANK, role: "at", name: places[0], fromPhotos: true });
  } else {
    const could = meant(said.name, material.places);
    const shown = could.filter((place) => places.includes(place.name));
    if (could.length > 1 && shown.length === 1 && shown[0]) links[at] = { ...said, name: shown[0].name, fromPhotos: true };
  }
  return { ...entry, links };
}

export function addFromPhotos(entries: readonly CheckedEntry[], material: DayMaterial): CheckedEntry[] {
  const shares = shareOut(entries, material);
  return entries.map((entry, index) => {
    const photos = shares[index] ?? [];
    const groups = photos.map((number) => material.photos[number - 1]).filter((group) => group !== undefined);
    return groups.length > 0 ? fillIn({ ...entry, photos }, groups, material) : { ...entry, photos: [] };
  });
}

/** Whether the photos or the calendar already answer a question the model asks about an entry. */
export function isAnswered(question: string, entry: CheckedEntry | undefined): boolean {
  const shown = (role: "with" | "at") => entry?.links.some((link) => link.role === role && (link.fromPhotos || link.fromCalendar)) ?? false;
  return (/^\s*who\b/i.test(question) && shown("with")) || (/^\s*(where|(what|which) place)\b/i.test(question) && shown("at"));
}
