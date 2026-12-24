import { type AskedList, belongsOn, type CheckedWish, listItemAdd, listSave } from "@forget-me-not/schema";
import { and, eq, sql } from "drizzle-orm";
import type { DbOrTx } from "../db/client.ts";
import { type AskedAbout, listItems, lists, things } from "../db/schema.ts";
import { addItem, saveList } from "../lists.ts";
import type { NewThing } from "./change.ts";
import { askWhich, type Doubt, listNames } from "./doubts.ts";
import { filledOf, knownThings, listsOf } from "./known.ts";
import { freshId, nameKey, norm } from "./match.ts";
import { isSameList, listCalled } from "./newLists.ts";
import { buildWish, type OwnList, STARTERS, whoWished, withStarters } from "./wishDrafts.ts";
import { isOfWords, isToDo, isUnderWay } from "./wishes.ts";

/**
 * Does what a note asks for on your lists: puts something there, or makes a
 * list. What is asked for outright is done, and the day has the way back. What
 * is not clear is asked about.
 *
 * Every function here is scoped to one owner. Nothing reads or writes across accounts.
 */

export interface Asking {
  ownerId: string;
  noteId: string;
  /** What the note is in the log, which a question is shown with. */
  entryId: string | null;
  /** The note says nothing else. */
  onlyList?: boolean | undefined;
}

interface Options {
  /** What you answered about whom a name means. */
  decided?: Record<string, string>;
  /** The list you picked. */
  on?: OwnList;
  /** The one of that name you meant, or "new". */
  which?: string;
}

/** Whether something is on a list now because of this note, and what is left to ask. */
interface Put {
  added: boolean;
  doubts: Doubt[];
}

export interface Seen {
  /** All that was asked for is there now, and because of this note. */
  done: boolean;
  doubts: Doubt[];
}

export const NO_LIST = { value: "none", label: "Not on a list" };
export const MAKE = "make";
/** How many lists to offer. */
const MOST_OFFERED = 6;

/** Plain words on a list. What was ticked off is wanted again, and what is there still is left alone. */
async function putWords(tx: DbOrTx, { ownerId, noteId }: Asking, list: OwnList, { name, suggestedBy }: CheckedWish, decided: Record<string, string>): Promise<Put> {
  const itemId = freshId(noteId, `item|${list.id}|${norm(name)}`);
  const [there] = await tx
    .select({ id: listItems.id, isDone: sql<boolean>`${listItems.doneOn} is not null and ${listItems.line} is not null` })
    .from(listItems)
    .leftJoin(things, eq(things.id, listItems.thingId))
    .where(and(eq(listItems.listId, list.id), sql`lower(coalesce(${listItems.line}, ${things.name})) = lower(${name})`));
  if (there && !there.isDone) return { added: there.id === itemId, doubts: [] };
  // Nobody new is made for plain words.
  const who = suggestedBy ? whoWished(noteId, suggestedBy, await knownThings(tx, ownerId), decided) : null;
  await addItem(tx, ownerId, list.id, itemId, listItemAdd.parse({ line: name, noteId, ...(who && !who.fresh ? { suggestedBy: who.id } : {}) }), "note");
  return { added: true, doubts: [] };
}

/** Puts something on the list it was wanted on, or on the one you picked. */
export async function putOnList(tx: DbOrTx, asking: Asking, wish: CheckedWish, { decided = {}, on, which }: Options = {}): Promise<Put> {
  const { ownerId, noteId, entryId, onlyList } = asking;
  const own = await listsOf(tx, ownerId);
  const wanted = on ? { ...wish, list: on.name } : wish;
  if (wanted.kind === "other") {
    const list = on ?? own.find(({ name }) => norm(name) === norm(wanted.list ?? ""));
    return list ? putWords(tx, asking, list, wanted, decided) : { added: false, doubts: [] };
  }
  const mine = await knownThings(tx, ownerId);
  const { thing, list, suggestedBy } = buildWish(noteId, { ...wanted, kind: wanted.kind }, mine, own, decided);
  if (!list) return { added: false, doubts: [] };
  // Several go by exactly this name. One that only has it in a longer one is something else.
  const same = thing.fresh?.allowSameName ? mine.filter(({ id }) => thing.choices.some((choice) => choice.id === id)) : [];
  if (!which && same.length > 1) {
    const { kind, name, fresh } = thing;
    const link = { role: "mentioned" as const, kind, name, key: `wish|${nameKey({ kind, name, placeId: null })}`, placeId: null, data: fresh?.data ?? {}, detail: {} };
    return { added: false, doubts: [askWhich(entryId, { wish: wanted, ...(onlyList ? { onlyList: true as const } : {}), link }, same)] };
  }

  if (list.fresh) {
    const starter = STARTERS.find(({ name }) => name === list.name);
    if (starter) await saveList(tx, ownerId, list.id, listSave.parse(starter));
  }
  const thingId = which && which !== "new" ? which : thing.id;
  const newThings: NewThing[] = thingId === thing.id && thing.fresh ? [{ id: thing.id, kind: thing.kind, name: thing.name, data: thing.fresh.data, allowSameName: thing.fresh.allowSameName }] : [];
  const isSure = suggestedBy !== null && suggestedBy.choices.length === 0;
  if (isSure && suggestedBy.fresh) newThings.push({ id: suggestedBy.id, kind: "person", name: suggestedBy.name, data: {}, allowSameName: suggestedBy.fresh.allowSameName });
  const itemId = freshId(noteId, `item|${list.id}|${thingId}`);
  const [there] = await tx
    .select({ id: listItems.id })
    .from(listItems)
    .innerJoin(lists, eq(lists.id, listItems.listId))
    .where(and(eq(lists.ownerId, ownerId), eq(listItems.listId, list.id), eq(listItems.thingId, thingId)));
  if (there) return { added: there.id === itemId, doubts: [] };
  await addItem(tx, ownerId, list.id, itemId, { thingId, newThings, noteId, ...(isSure ? { suggestedBy: suggestedBy.id } : {}) }, "note");
  if (!suggestedBy || isSure) return { added: true, doubts: [] };
  const who = { kind: "person" as const, name: suggestedBy.name, placeId: null };
  const link = { role: "mentioned" as const, ...who, key: nameKey(who), data: {}, detail: {} };
  const candidates = mine.filter(({ id }) => suggestedBy.choices.some((choice) => choice.id === id));
  // The entry is gone when the note says nothing else, and the question stays.
  return { added: true, doubts: [askWhich(onlyList ? null : entryId, { link, item: { listId: list.id, itemId } }, candidates)] };
}

/** Puts several there, in the order they were said: the newest goes on top of a list, and to the end of a ranked one. */
export async function putAll(tx: DbOrTx, asking: Asking, wishes: readonly CheckedWish[], options: Options = {}): Promise<Seen> {
  const all = withStarters(await listsOf(tx, asking.ownerId));
  const isRanked = ({ list }: CheckedWish) => (options.on ?? all.find(({ name }) => norm(name) === norm(list ?? "")))?.ranked ?? false;
  const put = new Map<CheckedWish, Put>();
  for (const wish of [...wishes.filter(isRanked), ...wishes.filter((one) => !isRanked(one)).reverse()]) put.set(wish, await putOnList(tx, asking, wish, options));
  const found = wishes.flatMap((wish) => put.get(wish) ?? []);
  return { done: found.every(({ added }) => added), doubts: found.flatMap(({ doubts }) => doubts) };
}

/** Makes a list with what goes on it. One that goes by that name already is not made twice: things go on that one. */
export async function makeList(tx: DbOrTx, asking: Asking, wanted: AskedList, wishes: readonly CheckedWish[] = [], options: Options = {}): Promise<Seen> {
  const { ownerId, noteId } = asking;
  const { name, ranked, ticksOff, suggests, items, tag } = wanted;
  const own = await listsOf(tx, ownerId);
  const filled = await filledOf(tx, ownerId);
  if (tag) {
    // One is enough, whatever it is called.
    if (filled.some((list) => norm(list.tag) === norm(tag))) return { done: false, doubts: [] };
    const isTaken = (its: string) => own.some((list) => norm(list.name) === norm(its)) || filled.some((list) => norm(list.name) === norm(its));
    const called = [name, `All ${name.toLowerCase()}`, `Everything tagged #${tag}`].find((its) => !isTaken(its));
    if (!called) return { done: false, doubts: [] };
    await saveList(tx, ownerId, freshId(noteId, `list|${norm(name)}`), listSave.parse({ name: called, tag }), noteId);
    return { done: true, doubts: [] };
  }
  const there = own.find((list) => isSameList(list.name, name));
  // One that fills itself from a tag is there already, and nothing is put on it.
  if (!there && filled.some((list) => isSameList(list.name, name))) return { done: false, doubts: [] };
  const on = there ?? { id: freshId(noteId, `list|${norm(name)}`), name, ranked, ticksOff, suggests };
  if (!there) await saveList(tx, ownerId, on.id, listSave.parse({ name, ranked, ticksOff, suggests }), noteId);
  const sort = isOfWords(on) ? null : (on.suggests ?? suggests);
  const its = items.map((item): CheckedWish => ({ name: item.name, list: on.name, kind: item.asWords || !sort ? "other" : sort.kind, workMedium: sort?.medium ?? null, suggestedBy: null, notes: [] }));
  const { done, doubts } = await putAll(tx, asking, [...its, ...wishes], { ...options, on });
  return { done: done && (!there || its.length + wishes.length > 0), doubts };
}

/** Whether something could go on a list, going by what each of them is for. */
const mayHold = (list: OwnList, { kind, name, workMedium }: CheckedWish) =>
  kind === "other" ? !list.suggests && !list.ranked && !isUnderWay(list) : isToDo(list) && !isOfWords(list) && belongsOn(list.suggests, { kind, name, data: { medium: workMedium ?? "other" }, tags: [] });

/** Which list something goes on, when they name one there is not. */
function askWhere({ entryId, onlyList }: Asking, wishes: CheckedWish[], fitting: readonly OwnList[], make: AskedList | null): Doubt[] {
  const names = wishes.map(({ name }) => `"${name}"`);
  const said = listNames(names.length > 4 ? [...names.slice(0, 3), `${names.length - 3} more`] : names);
  const choices = [...fitting.slice(0, MOST_OFFERED).map(({ id, name }) => ({ value: id, label: name })), ...(make ? [{ value: MAKE, label: `A new one, "${make.name}"` }] : [])];
  if (choices.length === 0) return [];
  const about: AskedAbout = { wishes, ...(make ? { make } : {}), ...(onlyList ? { onlyList: true } : {}) };
  return [{ kind: "list", entryId, text: `Which list ${names.length > 1 ? "do" : "does"} ${said} go on?`, choices: [...choices, NO_LIST], about }];
}

/** Whether there is such a list already. One that fills itself is known by its tag, whatever it is called. */
async function isThere(tx: DbOrTx, ownerId: string, { name, tag }: AskedList): Promise<boolean> {
  const filled = await filledOf(tx, ownerId);
  if (tag) return filled.some((list) => norm(list.tag) === norm(tag));
  return [...(await listsOf(tx, ownerId)), ...filled].some((list) => isSameList(list.name, name));
}

/** Sees to everything a note asks for on your lists. */
export async function seeToLists(tx: DbOrTx, asking: Asking, wanted: { wishes: readonly CheckedWish[]; list: AskedList | null }, decided: Record<string, string>): Promise<Seen> {
  const seen: Seen[] = [];
  const { list, wishes } = wanted;
  if (list?.outright) seen.push(await makeList(tx, asking, list, [], { decided }));
  else if (list && !(await isThere(tx, asking.ownerId, list))) {
    const choices = [{ value: MAKE, label: "Yes, make it" }, { value: NO_LIST.value, label: "No" }];
    seen.push({ done: false, doubts: [{ kind: "list", entryId: asking.entryId, text: `Make a list called "${list.name}"?`, choices, about: { make: list, ...(asking.onlyList ? { onlyList: true as const } : {}) } }] });
  }
  const placed = wishes.filter((wish) => wish.list !== null);
  if (placed.length > 0) seen.push(await putAll(tx, asking, placed, { decided }));
  for (const [called, its] of Map.groupBy(wishes.filter((wish) => wish.list === null), (wish) => wish.called ?? "")) {
    const fitting = (await listsOf(tx, asking.ownerId)).filter((one) => its.every((wish) => mayHold(one, wish)));
    const make = called ? listCalled(called, its) : null;
    // The first "add milk to the shopping list" starts one, as long as no other could be meant.
    if (make && fitting.length === 0 && its.every(({ kind }) => kind === "other")) seen.push(await makeList(tx, asking, make, its, { decided }));
    else seen.push({ done: false, doubts: askWhere(asking, its, fitting, make) });
  }
  return { done: seen.length > 0 && seen.every(({ done }) => done), doubts: seen.flatMap(({ doubts }) => doubts) };
}
