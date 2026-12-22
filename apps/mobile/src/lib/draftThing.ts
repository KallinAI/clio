import { type CatalogRef, type LookupHit, type NewThing, type ThingDTO, type ThingKind, WORK_MEDIA, type WorkMedium } from "@clio/schema";
import * as Crypto from "expo-crypto";

/** A person, place, dish or work that was picked. `fresh` marks one that does not exist yet. */
export interface DraftThing {
  id: string;
  kind: ThingKind;
  name: string;
  /** It is made when what it was picked for is saved, and not before. */
  fresh?: { data: Record<string, unknown>; allowSameName: boolean; catalog?: CatalogRef };
}

export const norm = (text: string) => text.trim().toLowerCase();

/** A title picked from a catalog: the one in the log that it already is, or a new one with what the catalog says about it. */
export function thingOf(hit: LookupHit, things: readonly ThingDTO[]): DraftThing {
  if (hit.inLog) return hit.inLog;
  const { catalog, title, medium, creators, year, cover } = hit;
  // The film of a book is another thing with the same name. Only for two books of one name does saving have to ask.
  const twins = things.filter((thing) => thing.kind === "work" && norm(thing.name) === norm(title));
  return {
    id: Crypto.randomUUID(),
    kind: "work",
    name: title,
    fresh: {
      data: { medium, ...(creators.length > 0 ? { creators } : {}), ...(year === null ? {} : { year }), ...(cover ? { cover } : {}) },
      allowSameName: twins.length > 0 && twins.every((thing) => thing.data.medium !== medium),
      catalog,
    },
  };
}

/** How a new thing is sent along with the save that makes it. `place` is where a dish belongs. */
export function toNewThing(thing: DraftThing, place?: { id: string } | null): NewThing {
  return {
    id: thing.id,
    kind: thing.kind,
    name: thing.name,
    data: thing.fresh?.data,
    ...(thing.kind === "dish" && place ? { placeId: place.id } : {}),
    ...(thing.fresh?.allowSameName ? { allowSameName: true } : {}),
    ...(thing.fresh?.catalog ? { catalog: thing.fresh.catalog } : {}),
  };
}

/** What goes together: someone who watches films watches shows, and an album is listened to like a song. */
const TOGETHER: readonly (readonly WorkMedium[])[] = [["movie", "tv"], ["book"], ["album", "song", "podcast"], ["game"]];

/** The kinds of work most likely meant where this one is, itself first. */
export function likelyWith(medium: WorkMedium | undefined): WorkMedium[] {
  const group = TOGETHER.find((media) => medium !== undefined && media.includes(medium));
  return group && medium ? [medium, ...group.filter((other) => other !== medium)] : [];
}

/** All kinds of work, the likely ones first. */
export const mediaInOrder = (likely: readonly WorkMedium[]) => [...likely, ...WORK_MEDIA.filter((medium) => !likely.includes(medium))];
