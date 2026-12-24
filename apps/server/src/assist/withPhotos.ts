import { inOwnWords } from "../placing.ts";
import type { Shown } from "../shown.ts";
import type { Save } from "./change.ts";
import { once } from "./join.ts";
import { type KnownThing, nameKey, nearlyCalled, nearNames, norm } from "./match.ts";
import type { NotePart } from "./readNote.ts";

/**
 * A note about old photos: what your words say and what the photos show, put
 * together by rules. No database.
 */

/** A name means the one in the photos when that is the only one there who could go by it. What you answered for that day counts for more. */
export function namedByPhotos({ links }: Shown, parts: readonly Pick<NotePart, "links">[], mine: readonly KnownThing[], decided: Record<string, string>): Record<string, string> {
  const there = mine.filter(({ id }) => links.some(({ thingId }) => thingId === id));
  const settled: Record<string, string> = {};
  for (const { role, kind: its, name } of parts.flatMap((part) => part.links)) {
    const kind = role === "with" ? "person" : role === "at" ? "place" : its;
    if (kind !== "person" && kind !== "place") continue;
    const want = { kind, name, placeId: null };
    const [only, another] = new Set([...nearNames(there, want), ...nearlyCalled(there, want)]);
    if (only && !another) settled[nameKey(want)] = only.id;
  }
  return { ...settled, ...decided };
}

const unique = <T>(values: readonly T[], keyOf: (value: T) => string) => [...new Map(values.map((value) => [keyOf(value), value])).values()];

/** What parts say for the details of their tags, each thing by itself: who gave the one did not give the other. */
function apart(all: readonly NonNullable<Save["tagValues"]>[]): NonNullable<Save["tagValues"]> {
  const sets = all.flatMap((its) => [...Map.groupBy(its, ({ tag, set = 0 }) => `${tag} ${set}`).values()]);
  return unique(sets, (its) => JSON.stringify(its.map(({ set: _, ...value }) => value))).flatMap((its, set) => its.map((value) => ({ ...value, set })));
}

/** The parts of a note as one entry with all of its words: one group of photos is one entry, however much there is to tell. */
export function asOne([first, ...others]: readonly [Save, ...Save[]], words: string): Save {
  if (others.length === 0) return first;
  const all = [first, ...others];
  return {
    ...first,
    ...inOwnWords(words),
    tags: unique(all.flatMap(({ tags }) => tags), norm),
    links: once(all.flatMap(({ links }) => links)),
    newThings: unique(all.flatMap(({ newThings }) => newThings), ({ id }) => id),
    tagValues: apart(all.map(({ tagValues = [] }) => tagValues)),
  };
}

/** Adds what the photos show. Who is in them was there, however the words put it, and a place you name counts for more than one that is only near. */
export function withShown(save: Save, { links, tags, photos, towns }: Shown): Save {
  const isExact = ({ role, thingId }: Save["links"][number]) => role === "at" && !towns.has(thingId);
  const says = save.links.some(isExact);
  const missing = tags.filter((tag) => !save.tags.some((one) => norm(one) === norm(tag)));
  return {
    ...save,
    links: once([...save.links, ...links.filter((link) => !(says && isExact(link)))]).slice(0, 60),
    tags: [...save.tags.slice(0, 30 - missing.length), ...missing],
    photos,
  };
}
