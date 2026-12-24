import { CATALOGS, type newThing, type SameNameProblem, TAG_STARTERS, type thingChange, thingDataProblems, type ThingKind } from "@forget-me-not/schema";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { z } from "zod";
import { settleBirthday } from "./birthdays.ts";
import { distance, middle, pointOf, SAME_SPOT_M } from "./connect/stops.ts";
import { isSameTown } from "./connect/towns.ts";
import type { Db, DbOrTx } from "./db/client.ts";
import { tagDetails, taggings, tags, thingIds, things } from "./db/schema.ts";
import { refKey, worksKnownAs } from "./lookup/works.ts";

/** A refusal the caller should pass on to the app as-is. */
export class SaveProblem extends Error {
  readonly status: 400 | 404 | 409;
  /** Set when the save was held back to ask which thing was meant. */
  readonly sameName?: SameNameProblem["sameName"];
  constructor(status: 400 | 404 | 409, message: string, sameName?: SameNameProblem["sameName"]) {
    super(message);
    this.status = status;
    this.sameName = sameName;
  }
}

export const KIND_WORDS: Record<ThingKind, string> = {
  person: "person",
  place: "place",
  dish: "dish",
  work: "book, film or show",
};

const norm = (text: string) => text.trim().toLowerCase();

/** A few words that tell a thing apart from another of the same name. */
export function hintOf({ kind, data }: { kind: ThingKind; data: Record<string, unknown> }, placeName: string | null): string | null {
  const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);
  if (kind === "person") return text(data.relationship) ?? (data.public === true ? "famous" : null);
  if (kind === "place") return text(data.city) ?? text(data.address) ?? text(data.region) ?? text(data.country);
  if (kind === "dish") return placeName && `at ${placeName}`;
  return [text(data.medium), typeof data.year === "number" ? String(data.year) : null].filter(Boolean).join(", ") || null;
}

export interface NamedThing {
  id: string;
  kind: ThingKind;
  name: string;
  aliases: string[];
  placeId: string | null;
  /** Somebody everyone has heard of, like the author of a book, and nobody you know. Said where the caller looks at that. */
  isPublic?: boolean;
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

/** Whoever everyone has heard of, like the author of a book, is in none of your photos and plans. */
export const isNoStar = sql`${things.data} -> 'public' is distinct from 'true'::jsonb`;

/** Which of your places are whole towns. */
export async function townIds(db: DbOrTx, ownerId: string): Promise<Set<string>> {
  const mine = await db.select({ id: things.id }).from(things).where(and(eq(things.ownerId, ownerId), eq(things.kind, "place"), sql`${things.data} ->> 'category' = 'city'`));
  return new Set(mine.map(({ id }) => id));
}

/** Which of your places a town is: the one of that name, or of another name it has, unless something says that it is another one, or no town. */
export function townAmong<T extends NamedThing & { data: Record<string, unknown> }>(mine: readonly T[], town: { name: string; region: string | null; country: string | null }): T | undefined {
  const said = (value: unknown) => (typeof value === "string" ? norm(value) : "");
  const isIt = ({ data }: T) =>
    (data.category === undefined || data.category === "city") && (["region", "country"] as const).every((key) => !said(data[key]) || !said(town[key]) || said(data[key]) === said(town[key]));
  return sameNameThings(mine, { kind: "place", name: town.name, placeId: null }).find(isIt) ?? mine.find((thing) => thing.kind === "place" && thing.data.category === "city" && isSameTown(thing.name, town.name) && isIt(thing));
}

/**
 * Makes the new things of a save, and answers with everything you have, by id.
 *
 * Safe to repeat: the app makes up the ids, and one that is there already is
 * not made again. A new thing with the same name as an existing one, or that is
 * the same book or show in its catalog, is never merged or duplicated on its
 * own. The save is held back and the matches are sent back, so the app can ask
 * which was meant.
 */
export async function addThings(
  tx: DbOrTx,
  ownerId: string,
  newThings: readonly z.output<typeof newThing>[],
  /** Who makes them: you, or the assistant out of a note. */
  source: "manual" | "note" = "manual",
): Promise<Map<string, NamedThing>> {
  const mine: NamedThing[] = await tx
    .select({ id: things.id, kind: things.kind, name: things.name, aliases: things.aliases, placeId: things.placeId })
    .from(things)
    .where(eq(things.ownerId, ownerId));
  const byId = new Map(mine.map((thing) => [thing.id, thing]));
  const looked = await worksKnownAs(tx, ownerId, newThings.flatMap((thing) => thing.catalog ?? []));
  const sameName: SameNameProblem["sameName"] = [];
  /** New places held back by the same-name question. Nothing is written once there is one. */
  const heldPlaces = new Set<string>();

  // Dishes point at places, so places and everything else go first.
  const fresh = [...newThings.filter((thing) => thing.kind !== "dish"), ...newThings.filter((thing) => thing.kind === "dish")];
  for (const thing of fresh) {
    const already = byId.get(thing.id);
    if (already) {
      // This same save got through before. The thing is there; do not make it again.
      if (already.kind !== thing.kind) {
        throw new SaveProblem(400, `newThings: "${thing.name}" is already in your log as a ${KIND_WORDS[already.kind]}`);
      }
      continue;
    }

    let placeId: string | null = null;
    if (thing.placeId) {
      // Its place is waiting on the question, so this dish waits with it.
      if (heldPlaces.has(thing.placeId)) continue;
      const place = byId.get(thing.placeId);
      if (place?.kind !== "place") {
        throw new SaveProblem(400, `newThings: the place for "${thing.name}" is not one of your places`);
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
      .values({ id: thing.id, ownerId, kind: thing.kind, name: thing.name, data: thing.data ?? {}, placeId, source })
      .onConflictDoNothing({ target: things.id })
      .returning({ id: things.id });
    if (!made[0]) throw new SaveProblem(409, "That could not be saved. Please try again.");
    if (thing.catalog) await tx.insert(thingIds).values({ thingId: thing.id, source: thing.catalog.source, externalId: thing.catalog.id });
    const added: NamedThing = { id: thing.id, kind: thing.kind, name: thing.name, aliases: [], placeId };
    mine.push(added);
    byId.set(added.id, added);
  }

  const [first] = sameName;
  if (first) {
    const others = first.existing.map((match) => `"${match.name}"`).join(" and ");
    throw new SaveProblem(
      409,
      `You already have ${others} in your log. Pick that one, or say that "${first.name}" is a different ${KIND_WORDS[first.kind]}.`,
      sameName,
    );
  }
  return byId;
}

/** Makes the tags there are not yet. Some come with details. "Gift" is the same tag as "gift", spelled the way it was first written. */
export async function makeTags(tx: DbOrTx, ownerId: string, names: readonly string[]): Promise<void> {
  // Sent as a whole list, so that it does not matter how many there are.
  const made = await tx.execute<{ id: string; name: string }>(
    sql`insert into ${tags} (owner_id, name) select ${ownerId}, name from unnest(${sql.param(names)}::text[]) as name on conflict do nothing returning id, name`,
  );
  const details = made.rows.flatMap(({ id, name }) => (TAG_STARTERS.find((starter) => starter.name === norm(name))?.details ?? []).map((detail, position) => ({ tagId: id, ...detail, position })));
  if (details.length > 0) await tx.insert(tagDetails).values(details);
}

/** Puts tags on an entry or a thing, next to the ones it has. */
export const tagTarget = (tx: DbOrTx, ownerId: string, targetType: "entry" | "thing", targetId: string, names: string[]): Promise<void> =>
  tagTargets(tx, ownerId, targetType, [{ id: targetId, names }]);

/** The same for many at once. */
export async function tagTargets(tx: DbOrTx, ownerId: string, targetType: "entry" | "thing", targets: readonly { id: string; names: string[] }[]): Promise<void> {
  const wanted = targets.flatMap(({ id, names }) => [...new Set(names.map((name) => name.trim()).filter(Boolean))].map((name) => ({ id, name })));
  const unique = [...new Set(wanted.map(({ name }) => name))];
  if (unique.length === 0) return;
  await makeTags(tx, ownerId, unique);
  await tx.execute(sql`
    insert into ${taggings} (tag_id, target_type, target_id)
    select ${tags.id}, ${targetType}, wanted.id
    from unnest(${sql.param(wanted.map(({ id }) => id))}::uuid[], ${sql.param(wanted.map(({ name }) => name))}::text[]) as wanted(id, name)
    join ${tags} on ${tags.ownerId} = ${ownerId} and lower(${tags.name}) = lower(wanted.name)
    on conflict do nothing`);
}

/**
 * What is known about something, corrected by hand: its name, what else it goes
 * by, its facts and its tags. All of it is replaced.
 */
export async function changeThing(db: Db, ownerId: string, thingId: string, input: z.output<typeof thingChange>): Promise<void> {
  await db.transaction(async (tx) => {
    const mine = await tx
      .select({ id: things.id, kind: things.kind, name: things.name, aliases: things.aliases, placeId: things.placeId, data: things.data })
      .from(things)
      .where(eq(things.ownerId, ownerId))
      .for("update");
    const thing = mine.find(({ id }) => id === thingId);
    if (!thing) throw new SaveProblem(404, "Nothing here.");
    const [problem] = thingDataProblems(thing.kind, input.data);
    if (problem) throw new SaveProblem(400, problem);

    const aliases = [...new Map(input.aliases.filter((alias) => norm(alias) !== norm(input.name)).map((alias) => [norm(alias), alias])).values()];
    // Only a name it did not go by before raises the question. Two people called Sam were settled when the second one came in.
    const before = new Set([thing.name, ...thing.aliases].map(norm));
    const [first, ...others] = [input.name, ...aliases].filter((name) => !before.has(norm(name)));
    if (first !== undefined && !input.allowSameName) {
      const twins = sameNameThings(
        mine.filter((other) => other !== thing),
        { kind: thing.kind, name: first, aliases: others, placeId: thing.placeId },
      );
      if (twins.length > 0) {
        const names = twins.map((twin) => `"${twin.name}"`).join(" and ");
        throw new SaveProblem(409, `You already have ${names} in your log. Save it anyway if this is a different ${KIND_WORDS[thing.kind]}.`, [
          { id: thing.id, kind: thing.kind, name: input.name, existing: twins.map(({ id, kind, name }) => ({ id, kind, name })) },
        ]);
      }
    }

    const data = { ...input.data };
    // An app from before does not know who is known to everybody, and leaves it out.
    if (thing.kind === "person" && (data.public ?? thing.data.public) === true) data.public = true;
    else delete data.public;
    if (thing.kind === "work" && data.medium !== thing.data.medium) {
      // What was a book and is a film now is not the one that was looked up.
      delete data.cover;
      await tx.delete(thingIds).where(and(eq(thingIds.thingId, thingId), inArray(thingIds.source, [...CATALOGS])));
    }
    await tx.update(things).set({ name: input.name, aliases, data }).where(eq(things.id, thingId));
    if (data.birthday && data.birthday !== thing.data.birthday) await settleBirthday(tx, ownerId, thingId);
    await tx.delete(taggings).where(and(eq(taggings.targetType, "thing"), eq(taggings.targetId, thingId)));
    await tagTarget(tx, ownerId, "thing", thingId, input.tags);
  });
}

/** Deletes somebody or something that nothing in the log is about any more. */
export async function deleteThing(db: Db, ownerId: string, thingId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [thing] = await tx.select({ id: things.id, kind: things.kind, name: things.name }).from(things).where(and(eq(things.id, thingId), eq(things.ownerId, ownerId))).for("update");
    if (!thing) throw new SaveProblem(404, "Nothing here.");
    const { rows } = await tx.execute<{ entries: number; lists: number; dishes: number }>(sql`
      select
        (select count(*) from (select entry_id from entry_links where thing_id = ${thingId} union select target_id from tagging_values where thing_id = ${thingId} and target_type = 'entry') as its)::int as entries,
        (select count(distinct list_id) from list_items where thing_id = ${thingId} or suggested_by = ${thingId})::int as lists,
        (select count(*) from things where place_id = ${thingId})::int as dishes`);
    const { entries = 0, lists = 0, dishes = 0 } = rows[0] ?? {};
    const its = (count: number, one: string, many: string) => (count > 0 ? [`${count} ${count === 1 ? one : many}`] : []);
    const where = [...its(entries, "entry", "entries"), ...its(lists, "list", "lists")];
    const them = thing.kind === "person" ? "them" : "it";
    if (where.length > 0) throw new SaveProblem(409, `${thing.name} is in ${where.join(" and ")}. Take ${them} off ${entries + lists === 1 ? "that" : "those"} first.`);
    if (dishes > 0) throw new SaveProblem(409, `${its(dishes, "dish belongs", "dishes belong").join("")} to ${thing.name}. Delete ${dishes === 1 ? "that" : "those"} first.`);
    await tx.delete(taggings).where(and(eq(taggings.targetType, "thing"), eq(taggings.targetId, thingId)));
    await tx.delete(things).where(eq(things.id, thingId));
  });
}

/**
 * A place learns where it is from the photos of the first entry at it that has
 * any, so that a later stop there can suggest it. What it already knows is
 * never changed, and photos from all over town teach it nothing. The town it is
 * in may be on the entry too, but with two places there is no telling which. It
 * is no change of yours, so `updated_at` stays.
 */
export async function learnWhere(tx: DbOrTx, placeIds: readonly string[], photos: readonly { latitude: number | null; longitude: number | null }[]): Promise<void> {
  const points = photos.map(pointOf).filter((point) => point !== null);
  const center = middle(points);
  if (placeIds.length === 0 || !center || points.some((point) => distance(point, center) > SAME_SPOT_M)) return;
  const its = await tx.select({ id: things.id, data: things.data }).from(things).where(inArray(things.id, [...placeIds])).for("update");
  const [place, another] = its.filter(({ data }) => data.category !== "city");
  if (!place || another || place.data.latitude !== undefined || place.data.longitude !== undefined) return;
  const round = (degrees: number) => Math.round(degrees * 1e6) / 1e6;
  await tx
    .update(things)
    .set({ data: { ...place.data, latitude: round(center.latitude), longitude: round(center.longitude) }, updatedAt: sql`${things.updatedAt}` })
    .where(eq(things.id, place.id));
}
