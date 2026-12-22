import type { ThingKind } from "@clio/schema";

const norm = (text: string) => text.trim().toLowerCase();

export interface NamedThing {
  id: string;
  kind: ThingKind;
  name: string;
  aliases: string[];
  placeId: string | null;
}

/**
 * Things already in the log that go by the same name as a new one of the same
 * kind. A dish is its name together with its place, so the same dish name at
 * another place is no match. A match is never merged on its own: the caller asks.
 */
export function sameNameThings<T extends NamedThing>(
  existing: readonly T[],
  candidate: { kind: ThingKind; name: string; aliases?: readonly string[]; placeId: string | null },
): T[] {
  const names = new Set([norm(candidate.name), ...(candidate.aliases ?? []).map(norm)]);
  return existing.filter(
    (thing) =>
      thing.kind === candidate.kind &&
      (candidate.kind !== "dish" || thing.placeId === candidate.placeId) &&
      (names.has(norm(thing.name)) || thing.aliases.some((alias) => names.has(norm(alias)))),
  );
}
