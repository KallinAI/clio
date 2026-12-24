import { type EntryDTO, type LinkDetail, type LinkRole, setsBeside, type TagValueDTO, type TagValueSave } from "@forget-me-not/schema";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { DbOrTx } from "../db/client.ts";
import { asked, entries, entryLinks, listItems, notes } from "../db/schema.ts";
import { saveEntry } from "../entries.ts";
import { dropEntries, dropUnused, isUntouched, thingsIn } from "../placing.ts";
import { hydrateEntries } from "../queries.ts";
import { townIds } from "../things.ts";
import { asSave, bothDetails, moveDishes, type Save } from "./change.ts";
import { fewEnough } from "./doubts.ts";
import { fullest } from "./held.ts";
import { knownThings } from "./known.ts";
import { norm } from "./match.ts";

/**
 * Making one entry of several that are about the same thing. The words of all
 * of them are kept, each in its own paragraph, and so is everyone and
 * everything they name. `takeApart` in placing.ts is the way back.
 *
 * Every function here is scoped to one owner. Nothing reads or writes across accounts.
 */

const ABOUT: readonly LinkRole[] = ["with", "at"];
/** Who comes first, then where, then the rest as it comes. */
const rank = (role: LinkRole) => (ABOUT.includes(role) ? ABOUT.indexOf(role) : ABOUT.length);

/** What both say about one link. The later one counts, but "not sure" says nothing. */
function mergedDetail(before: LinkDetail, after: LinkDetail): LinkDetail {
  const { medium, ...rest } = after;
  return bothDetails(before, { ...rest, ...(medium && (medium !== "unknown" || !before.medium) ? { medium } : {}) });
}

/** Each of them once, with all that is said about it. */
export function once(links: Save["links"]): Save["links"] {
  const kept: Save["links"] = [];
  for (const link of links) {
    const there = kept.find(({ role, thingId }) => role === link.role && thingId === link.thingId);
    if (there) there.detail = mergedDetail(there.detail, link.detail);
    else kept.push({ ...link });
  }
  // Someone who was there did not only come up.
  return kept
    .filter(({ role, thingId }) => role !== "mentioned" || !kept.some((other) => other.role !== "mentioned" && other.thingId === thingId))
    .sort((a, b) => rank(a.role) - rank(b.role));
}

/** What entries say for the details of their tags, as one of them would. What was one gift in two notes is one still, and "wool blanket" is what "blanket" was. */
export function valuesTogether(all: readonly Pick<EntryDTO, "tagValues">[]): TagValueSave[] {
  const said = all.reduce<TagValueDTO[]>((before, { tagValues }) => [...before, ...setsBeside(before, tagValues, ({ name }) => name)], []);
  const isBest = ({ detailId, words, set }: TagValueDTO) => words === null || fullest(said.flatMap((one) => (one.detailId === detailId && one.set === set ? (one.words ?? []) : []))).includes(words);
  return said.filter(isBest).map(({ tag, name, thing, words, set }) => ({ tag, detail: name, ...(thing ? { thingId: thing.id } : { words: words ?? "" }), set }));
}

/** An entry with whether the assistant wrote it, title and all. */
export interface Part {
  entry: EntryDTO;
  byAssistant: boolean;
}

/** Your words in an entry. Its title is among them, unless the model made that up for a longer text. */
export function saidIn({ entry: { title, body, sources }, byAssistant }: Part): string[] {
  const written = sources.notes.flatMap(({ text, media }) => [text, ...media.map(({ transcript }) => transcript)]).join("\n\n");
  const isYours = title !== null && !body?.includes(title) && (!body || !byAssistant || written.includes(title));
  return [isYours ? title : null, body].map((words) => words?.trim() ?? "").filter(Boolean);
}

/** The one the others become part of: yours, or else the first that says who, where or what. It keeps its title. */
const mainOf = (all: readonly Part[]): Part | undefined =>
  all.find(({ entry, byAssistant }) => entry.title && !byAssistant) ?? all.find(({ entry }) => entry.title && entry.links.length > 0) ?? all.find(({ entry }) => entry.title) ?? all[0];

/** Whether an entry says by now what is asked about it. */
function isSaid({ kind, about }: Pick<typeof asked.$inferSelect, "kind" | "about">, links: Save["links"], joined: readonly string[], towns: ReadonlySet<string>): boolean {
  const its = (thingId: string) => links.filter((link) => link.thingId === thingId);
  const thingIds = about.thingIds ?? [];
  if (kind === "who") return links.some(({ role }) => role === "with");
  if (kind === "where") return links.some(({ role, thingId }) => role === "at" && !towns.has(thingId));
  if (kind === "medium") return thingIds.every((id) => its(id).every(({ role, detail }) => role !== "with" || (detail.medium && detail.medium !== "unknown")));
  if (kind === "reaction") return thingIds.some((id) => its(id).length === 0 || its(id).some(({ detail }) => detail.reaction));
  return kind === "same" && joined.includes(about.same?.entryId ?? "");
}

/** Takes back what an entry says by now, what was asked twice, and what is more than anyone wants to be asked about it. */
export async function dropSettled(tx: DbOrTx, ownerId: string, entryId: string, joined: readonly string[] = []): Promise<void> {
  const open = await tx.select().from(asked).where(and(eq(asked.entryId, entryId), eq(asked.state, "open"))).orderBy(asc(asked.position), asc(asked.createdAt), asc(asked.id));
  if (open.length === 0) return;
  const links = await tx.select({ role: entryLinks.role, thingId: entryLinks.thingId, detail: entryLinks.detail }).from(entryLinks).where(eq(entryLinks.entryId, entryId));
  const towns = await townIds(tx, ownerId);
  const left = open.filter((one, at) => !isSaid(one, links, joined, towns) && open.findIndex(({ text }) => text === one.text) === at);
  const asks = fewEnough(left);
  const needless = open.filter((one) => !asks.includes(one)).map(({ id }) => id);
  if (needless.length > 0) await tx.delete(asked).where(inArray(asked.id, needless));
}

/**
 * Makes one entry of several of a day, given in the order they were written.
 * Answers with its id, or null when one of them is not there any more. It stays
 * the assistant's unless one of them was yours already.
 */
export async function joinEntries(tx: DbOrTx, ownerId: string, entryIds: readonly string[]): Promise<string | null> {
  const ids = [...new Set(entryIds)];
  const rows = await tx
    .select({ row: entries, untouched: isUntouched })
    .from(entries)
    .where(and(eq(entries.ownerId, ownerId), inArray(entries.id, ids)))
    .orderBy(asc(entries.id))
    .for("update");
  if (ids.length < 2 || rows.length !== ids.length) return null;
  const all = await hydrateEntries(tx, ownerId, ids.flatMap((id) => rows.find(({ row }) => row.id === id)?.row ?? []));
  const parts = all.map((entry): Part => ({ entry, byAssistant: rows.some(({ row }) => row.id === entry.id && row.clioAt !== null) }));
  const main = mainOf(parts)?.entry;
  if (!main) return null;
  const others = all.filter(({ id }) => id !== main.id).map(({ id }) => id);
  const body = parts.flatMap((part) => (part.entry === main ? (main.body?.trim() ?? []) : saidIn(part))).filter(Boolean).join("\n\n");
  if (body.length > 50_000) return null;

  const unique = (values: readonly string[]) => [...new Set(values)];
  const noteIds = unique(all.flatMap(({ sources }) => sources.notes.map(({ id }) => id)));
  // A tag you took off one of them does not come back with another, unless you put it there.
  const byHand = noteIds.length > 0 ? await tx.select({ on: notes.tagsOn, off: notes.tagsOff }).from(notes).where(inArray(notes.id, noteIds)) : [];
  const off = byHand.flatMap(({ off }) => off.map(norm)).filter((tag) => !byHand.some(({ on }) => on.map(norm).includes(tag)));
  const save: Save = {
    ...asSave(main),
    body: body || null,
    tags: unique(parts.flatMap(({ entry, byAssistant }) => entry.tags.filter((tag) => !byAssistant || !off.includes(norm(tag))))).slice(0, 30),
    links: once(all.flatMap((entry) => asSave(entry).links)).slice(0, 60),
    noteIds,
    mediaIds: unique(all.flatMap(({ sources }) => sources.media.map(({ id }) => id))),
    photos: all.flatMap(({ sources }) => sources.photos),
    events: all.flatMap(({ sources }) => sources.events),
    tagValues: valuesTogether(all).slice(0, 100),
  };
  // "Short rib is unreal" did not say where. Now it does.
  const towns = await townIds(tx, ownerId);
  const places = save.links.filter(({ role, thingId }) => role === "at" && !towns.has(thingId)).map(({ thingId }) => thingId);
  if (places.length === 1 && places[0]) {
    await moveDishes(tx, ownerId, save, places[0], await knownThings(tx, ownerId));
    save.links = once(save.links);
  }

  // Whatever points at the others points at this one from now on. For a list that is no change of its own.
  const same = { updatedAt: sql`${listItems.updatedAt}` };
  await tx.update(asked).set({ entryId: main.id }).where(inArray(asked.entryId, others));
  await tx.update(listItems).set({ doneEntryId: main.id, ...same }).where(inArray(listItems.doneEntryId, others));
  await tx.update(listItems).set({ notBy: sql`array_append(${listItems.notBy}, ${main.id}::uuid)`, ...same }).where(sql`${listItems.notBy} && ${sql.param(others)}::uuid[] and not ${main.id}::uuid = any(${listItems.notBy})`);
  const before = await thingsIn(tx, others);
  await saveEntry(tx, ownerId, main.id, save, { severalPlaces: true });
  await dropEntries(tx, others);
  await dropUnused(tx, ownerId, before);
  if (rows.some(({ untouched }) => !untouched)) await tx.update(entries).set({ clioAt: null }).where(eq(entries.id, main.id));
  await dropSettled(tx, ownerId, main.id, ids);
  return main.id;
}
