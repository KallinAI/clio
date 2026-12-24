import { type CheckedWish, LIST_STARTERS, type ListSave, type ListSuggests, likelyWith, sameSuggests, type ThingKind, type WishDTO, type WishThing } from "@forget-me-not/schema";
import { freshId, type KnownThing, nameKey, nearNames, norm, resolveName, words } from "./match.ts";
import { isUnderWay, type KnownList } from "./wishes.ts";

/** Turns what was wanted on a list into something to say yes to: which thing in the log, on which list, from whom. */

export interface OwnList extends KnownList {
  id: string;
}

/** The lists most people start with that things are put on. */
export const STARTERS = LIST_STARTERS.filter(({ tag }) => tag === undefined);
const starters = STARTERS.map((starter) => ({ ...starter, ranked: starter.ranked ?? false, ticksOff: starter.ticksOff ?? false, suggests: (starter.suggests as ListSuggests | undefined) ?? null }));

/** Your lists, and the ones most people start with for what you have none of. The first "add Dune to my watch list" makes one. */
export function withStarters(own: readonly KnownList[]): KnownList[] {
  const has = (starter: KnownList) =>
    own.some((list) => norm(list.name) === norm(starter.name) || (list.ranked === starter.ranked && list.ticksOff === starter.ticksOff && !isUnderWay(list) && sameSuggests(list.suggests, starter.suggests)));
  return [...own.map(({ name, ranked, ticksOff, suggests }) => ({ name, ranked, ticksOff, suggests })), ...starters.filter((starter) => !has(starter))];
}

const idOf = (sessionId: string, { name }: { name: string }) => freshId(sessionId, `list|${norm(name)}`);
/** The ids that the usual lists get when one is made for what this note wants on it. */
export const madeFor = (noteId: string) => STARTERS.map((starter) => idOf(noteId, starter));

export type BuiltWish = Pick<WishDTO, "thing" | "list" | "suggestedBy">;
/** Something the log can hold, and not just words. */
export type ThingWish = CheckedWish & { kind: ThingKind };

const labelled = (things: readonly KnownThing[]) => things.slice(0, 6).map(({ id, name, hint }) => ({ id, label: hint ? `${name} (${hint})` : name }));

/** What there is in the log by this name. A book is not the film of the same name, and a work nobody said the kind of may be either. */
function thingWished(sessionId: string, { name, kind, workMedium }: ThingWish, list: KnownList | null, mine: readonly KnownThing[]): WishThing {
  const mayBe = (thing: KnownThing) => kind !== "work" || !workMedium || !thing.medium || thing.medium === "other" || likelyWith(workMedium).includes(thing.medium);
  const goesBy = (thing: KnownThing) => [thing.name, ...thing.aliases].some((other) => words(other).join(" ") === words(name).join(" "));
  // A dish is known by its place, which a wish hardly ever has, so any of that name may be meant.
  const near = kind === "dish" ? mine.filter((thing) => thing.kind === kind && goesBy(thing)) : nearNames(mine, { kind, name, placeId: null }).filter(mayBe);
  const exact = near.filter(goesBy);
  const [only] = exact;
  if (only && exact.length === 1) return { id: only.id, kind, name: only.name, choices: [] };
  const category = list?.suggests?.category;
  const data = kind === "work" ? { medium: workMedium ?? "other" } : kind === "place" && category ? { category } : {};
  // Another of the same name is fine when it is there already: it is something else, or you are asked which you mean.
  const allowSameName = mine.some((thing) => thing.kind === kind && goesBy(thing));
  return { id: freshId(sessionId, `wish|${nameKey({ kind, name, placeId: null })}|${workMedium ?? ""}`), kind, name, fresh: { data, allowSameName }, choices: labelled(exact.length > 0 ? exact : near) };
}

export function whoWished(sessionId: string, name: string, mine: readonly KnownThing[], decided: Record<string, string>): WishThing {
  const want = { kind: "person" as ThingKind, name, placeId: null };
  const key = nameKey(want);
  const found = resolveName(mine, want, decided[key]);
  if (found.type === "known") return { id: found.thing.id, kind: "person", name: found.thing.name, choices: [] };
  // The same id as in an entry of this run, so that someone new in both is made once.
  const fresh = { data: {}, allowSameName: found.type === "unsure" || found.sameNameOk };
  return { id: freshId(sessionId, key), kind: "person", name, fresh, choices: found.type === "unsure" ? labelled(found.candidates) : [] };
}

/** `decided` holds your answers about whom a name in this day means. */
export function buildWish(sessionId: string, wish: ThingWish, mine: readonly KnownThing[], own: readonly OwnList[], decided: Record<string, string>): BuiltWish {
  const called = (list: { name: string }) => norm(list.name) === norm(wish.list ?? "");
  const list = own.find(called) ?? null;
  const starter = list ? undefined : STARTERS.find(called);
  const target = list ?? starters.find(called) ?? null;
  return {
    thing: thingWished(sessionId, wish, target, mine),
    list: list ? { id: list.id, name: list.name } : starter ? { id: idOf(sessionId, starter), name: starter.name, fresh: starter satisfies ListSave } : null,
    suggestedBy: wish.suggestedBy ? whoWished(sessionId, wish.suggestedBy, mine, decided) : null,
  };
}
