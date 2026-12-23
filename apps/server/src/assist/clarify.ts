import {
  type AskedAnswer,
  type AskedDTO,
  type AskedKind,
  type CheckedWish,
  type EntryDTO,
  type entrySave,
  LIST_STARTERS,
  listSave,
  type LinkDetail,
  type LinkRole,
  type newThing,
  type ThingKind,
} from "@clio/schema";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { z } from "zod";
import { distance, SAME_SPOT_M } from "../connect/stops.ts";
import type { Db, DbOrTx } from "../db/client.ts";
import { asked, type AskedAbout, entries, entryLinks, listItems, lists, notes, things } from "../db/schema.ts";
import { saveEntry } from "../entries.ts";
import { addItem, changeItem, saveList } from "../lists.ts";
import { mediaForNotes } from "../notes.ts";
import { dropEntries, isUntouched } from "../placing.ts";
import { hydrateEntries } from "../queries.ts";
import { sameNameThings, SaveProblem } from "../things.ts";
import { knownThings, listsOf } from "./known.ts";
import { type BuiltLink, freshId, type KnownThing, nameKey, nearlyCalled, norm, resolveName } from "./match.ts";
import { isSomewhere } from "./oldNoteRules.ts";
import type { NotePart } from "./readNote.ts";
import { buildWish, type OwnList } from "./wishDrafts.ts";
import { isToDo } from "./wishes.ts";

/**
 * What Clio is not sure about in a note, and what becomes of your answers. The
 * entry is in the log either way: a question waits for as long as you like.
 *
 * Every function here is scoped to one owner. Nothing reads or writes across accounts.
 */

type AskedRow = typeof asked.$inferSelect;
type Made = AskedRow["made"];
type Save = z.output<typeof entrySave>;
type NewThing = z.output<typeof newThing>;

/** Something to ask, before it is kept. */
export interface Doubt {
  kind: AskedKind;
  entryId: string | null;
  text: string;
  choices: { value: string; label: string }[];
  about: AskedAbout;
}

/** More than this about one note is an interrogation. The names come first: what is saved depends on them. */
export const MOST_QUESTIONS = 3;

const NEW_WORDS: Record<ThingKind, string> = { person: "Someone new", place: "A new place", dish: "A new dish", work: "Something new" };
const MEDIUM_CHOICES = [
  { value: "in_person", label: "In person" },
  { value: "call", label: "Call" },
  { value: "video", label: "Video call" },
  { value: "message", label: "Message" },
  { value: "mentioned", label: "Only talked about" },
  { value: "unknown", label: "Not sure" },
];
const REACTION_CHOICES = [
  { value: "loved", label: "Loved it" },
  { value: "liked", label: "Liked it" },
  { value: "fine", label: "It was fine" },
  { value: "disliked", label: "Didn't like it" },
];
const NOBODY = { value: "nobody", label: "Nobody to name" };
const NO_LIST = { value: "none", label: "Not on a list" };

const labelOf = (thing: KnownThing) => (thing.hint ? `${thing.name} (${thing.hint})` : thing.name);

function listNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "them";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

// ---------------------------------------------------------------------------
// What to ask
// ---------------------------------------------------------------------------

/** Which one a name means, when it could be several, or is nearly that of one. */
export function askWhich(entryId: string | null, about: AskedAbout & Required<Pick<AskedAbout, "link">>, candidates: readonly KnownThing[]): Doubt {
  const { name, kind } = about.link;
  const [only] = candidates;
  const someoneNew = { value: "new", label: NEW_WORDS[kind] };
  const base = { kind: "which" as const, entryId, about };
  if (about.nearly && only && candidates.length === 1) {
    return { ...base, text: `Is "${name}" ${only.name}?`, choices: [{ value: only.id, label: `Yes, ${only.name}` }, someoneNew] };
  }
  return {
    ...base,
    text: kind === "person" ? `Which ${name} do you mean?` : `Which "${name}" do you mean?`,
    choices: [...candidates.slice(0, 6).map((thing) => ({ value: thing.id, label: labelOf(thing) })), someoneNew],
  };
}

export const askMedium = (entryId: string, people: readonly { id: string; name: string }[]): Doubt => ({
  kind: "medium",
  entryId,
  text: `How were you with ${listNames(people.map(({ name }) => name))}?`,
  choices: MEDIUM_CHOICES,
  about: { thingIds: people.map(({ id }) => id) },
});

const MEAL = /\b(breakfast|brunch|lunch|dinner|supper|coffee|drinks)\b/i;
const WE = /\b(?:we|us|our|ours|together)\b/i;
/** Company without a name. Asking who that was helps nobody find it again. */
const COMPANY =
  /\b(?:family|friends?|everyone|everybody|team|crew|gang|group|kids|children|parents|coworkers|colleagues|neighbou?rs?|guests?|cousins?|siblings|roommates?|husband|wife|partner|boyfriend|girlfriend|fianc[eé]e?|brothers?|sisters?|sons?|daughters?|baby|dog|office|class|club)\b/i;

/** Who a meal or an outing was with, when the note only says "we". */
function askWho({ entryId, part, links }: Filled, often: readonly KnownThing[]): Doubt[] {
  const roles = links.map(({ link }) => link.role);
  const isOuting = roles.some((role) => role === "at" || role === "ate" || role === "drank") || MEAL.test(part.words);
  if (!isOuting || roles.includes("with") || roles.includes("mentioned") || !WE.test(part.words) || COMPANY.test(part.words)) return [];
  const place = links.find(({ link }) => link.role === "at")?.link.thing.name;
  const meal = MEAL.exec(part.words)?.[1]?.toLowerCase();
  const text = place ? `Who were you with at ${place}?` : meal ? `Who was the ${meal} with?` : "Who were you with?";
  return [{ kind: "who", entryId, text, choices: [...often.map((person) => ({ value: person.id, label: person.name })), NOBODY], about: {} }];
}

/** How something was that you had, saw or read for the first time, when the note says nothing of the sort. */
function askReaction({ entryId, part, links }: Filled): Doubt[] {
  if (links.some(({ link }) => link.detail.reaction)) return [];
  const fresh = links.map(({ link }) => link).filter(({ thing }) => thing.fresh);
  const work = fresh.find(({ role, detail }) => (role === "watched" || role === "read" || role === "played" || role === "listened") && (!detail.progress || detail.progress === "finished"));
  const hadSomething = links.some(({ link }) => link.role === "ate" || link.role === "drank") || MEAL.test(part.words);
  const place = hadSomething ? fresh.find(({ role }) => role === "at") : undefined;
  const isOut = links.some(({ link }) => link.role === "at");
  const dish = isOut ? fresh.find(({ role }) => role === "ate") : undefined;
  const about = work ?? place ?? dish;
  if (!about) return [];
  const name = about === dish ? `the ${about.thing.name.replace(/^\p{Lu}(?=\p{Ll})/u, (letter) => letter.toLowerCase())}` : about.thing.name;
  return [{ kind: "reaction", entryId, text: `How was ${name}?`, choices: REACTION_CHOICES, about: { thingIds: [about.thing.id] } }];
}

/** An entry as it was filled in. */
export interface Filled {
  entryId: string;
  part: NotePart;
  links: BuiltLink[];
}

/** What a filled-in entry leaves open: at most one of who, where and how it was. */
export function askGaps(filled: Filled, near: { often: readonly KnownThing[]; places: readonly KnownThing[] }): Doubt[] {
  const { entryId, part } = filled;
  const where: Doubt[] = part.where ? [{ kind: "where", entryId, text: part.where, choices: near.places.map((place) => ({ value: place.id, label: labelOf(place) })), about: {} }] : [];
  return [...askWho(filled, near.often), ...where, ...askReaction(filled)].slice(0, 1);
}

/** Whom you are with the most, lately. */
export async function oftenWith(db: DbOrTx, ownerId: string, mine: readonly KnownThing[]): Promise<KnownThing[]> {
  const rows = await db
    .select({ id: entryLinks.thingId })
    .from(entryLinks)
    .innerJoin(entries, eq(entries.id, entryLinks.entryId))
    .where(and(eq(entries.ownerId, ownerId), eq(entries.status, "confirmed"), eq(entryLinks.role, "with"), sql`${entryLinks.detail} ->> 'medium' = 'in_person'`, sql`${entries.day} > current_date - 120`))
    .groupBy(entryLinks.thingId)
    .orderBy(desc(sql`count(*)`), asc(entryLinks.thingId))
    .limit(3);
  return rows.flatMap(({ id }) => mine.find((thing) => thing.id === id) ?? []);
}

/** The places you know around where a note was written. */
export async function placesAround(db: DbOrTx, ownerId: string, note: { lat: number | null; lng: number | null }, mine: readonly KnownThing[]): Promise<KnownThing[]> {
  const { lat, lng } = note;
  if (lat === null || lng === null) return [];
  const rows = await db
    .select({ id: things.id, data: things.data })
    .from(things)
    .where(and(eq(things.ownerId, ownerId), eq(things.kind, "place"), sql`${things.data} ? 'latitude'`, sql`${things.data} ->> 'category' is distinct from 'city'`, sql`${things.data} -> 'routine' is distinct from 'true'`));
  return rows
    .flatMap(({ id, data }) => (typeof data.latitude === "number" && typeof data.longitude === "number" ? [{ id, away: distance({ latitude: lat, longitude: lng }, { latitude: data.latitude, longitude: data.longitude }) }] : []))
    .filter(({ away }) => away <= SAME_SPOT_M)
    .sort((a, b) => a.away - b.away)
    .slice(0, 3)
    .flatMap(({ id }) => mine.find((thing) => thing.id === id) ?? []);
}

/** Keeps what to ask about a note. What was asked about it before is not asked again. */
export async function keepDoubts(tx: DbOrTx, ownerId: string, noteId: string, doubts: readonly Doubt[]): Promise<void> {
  const before = await tx.select({ text: asked.text }).from(asked).where(eq(asked.noteId, noteId));
  const known = new Set(before.map(({ text }) => text));
  const fresh = doubts.filter(({ text }, index) => !known.has(text) && doubts.findIndex((other) => other.text === text) === index).slice(0, MOST_QUESTIONS);
  if (fresh.length > 0) await tx.insert(asked).values(fresh.map((doubt, position) => ({ ...doubt, ownerId, noteId, position })));
}

// ---------------------------------------------------------------------------
// What was answered before
// ---------------------------------------------------------------------------

/**
 * Which thing a name turned out to be: as you said for this day, or else what
 * you answered the last two times it was asked. By the key of the name.
 */
export async function decisions(db: DbOrTx, ownerId: string, day: string): Promise<Record<string, string>> {
  const rows = await db
    .select({ about: asked.about, made: asked.made, answer: asked.answer, day: notes.day })
    .from(asked)
    .innerJoin(notes, eq(notes.id, asked.noteId))
    .where(and(eq(asked.ownerId, ownerId), eq(asked.kind, "which"), eq(asked.state, "answered")))
    .orderBy(desc(asked.updatedAt))
    .limit(1000);
  const decided: Record<string, string> = {};
  for (const [key, its] of Map.groupBy(rows, ({ about }) => about.link?.key ?? "")) {
    // Somebody new was made with the first answer, and is who is meant from then on.
    const answers = its.map((row) => ({ day: row.day, thing: row.made[0]?.thingId ?? row.answer }));
    const [last, before] = answers;
    const pick = answers.find((one) => one.day === day)?.thing ?? (last && last.thing === before?.thing ? last.thing : null);
    if (key && pick && pick !== "new") decided[key] = pick;
  }
  return decided;
}

// ---------------------------------------------------------------------------
// Changing an entry the way an answer says
// ---------------------------------------------------------------------------

/** An entry as it is, ready to be saved with a change. Photos and events are left out, which keeps them. */
export const asSave = (entry: EntryDTO): Save => ({
  date: entry.date,
  title: entry.title,
  body: entry.body,
  status: entry.status,
  tags: entry.tags,
  links: entry.links.map(({ role, detail, thing }) => ({ role, detail, thingId: thing.id })),
  newThings: [],
  noteIds: entry.sources.notes.map(({ id }) => id),
  mediaIds: entry.sources.media.map(({ id }) => id),
  photoPeople: [],
});

/** Adds a link, or what is new about one that is there. Where it was goes first. */
function put(save: Save, link: Save["links"][number]): void {
  const there = save.links.find((other) => other.role === link.role && other.thingId === link.thingId);
  if (there) there.detail = { ...there.detail, ...link.detail };
  else if (link.role === "at") save.links.unshift(link);
  else save.links.push(link);
}

/** Changes an entry as it is now. One that nobody touched since Clio wrote it stays Clio's. */
export async function changeEntry(tx: DbOrTx, ownerId: string, entryId: string | null, change: (save: Save) => void | Promise<void>): Promise<void> {
  if (!entryId) return;
  const mine = and(eq(entries.id, entryId), eq(entries.ownerId, ownerId));
  const rows = await tx.select().from(entries).where(mine).for("update");
  const [state] = await tx.select({ untouched: isUntouched }).from(entries).where(mine);
  const [entry] = await hydrateEntries(tx, ownerId, rows);
  if (!entry || !state) throw new SaveProblem(404, "That entry is no longer here.");
  const save = asSave(entry);
  await change(save);
  await saveEntry(tx, ownerId, entryId, save, state.untouched ? {} : undefined);
}

/** The new thing a name stands for. Its id is worked out from the note, so that it is made once however often this runs. */
const freshThing = (noteId: string, { kind, name, data = {}, placeId, sameNameOk = false }: { kind: ThingKind; name: string; data?: Record<string, unknown>; placeId: string | null; sameNameOk?: boolean }): NewThing => ({
  id: freshId(noteId, nameKey({ kind, name, placeId })),
  kind,
  name,
  data,
  ...(placeId ? { placeId } : {}),
  allowSameName: sameNameOk,
});

/** Puts what was had at a place on an entry, once it is clear which place that is. */
function putDishes(save: Save, noteId: string, placeId: string, dishes: NonNullable<AskedAbout["dishes"]>, mine: readonly KnownThing[]): void {
  for (const { role, name, detail } of dishes) {
    const found = resolveName(mine, { kind: "dish", name, placeId }, undefined);
    if (found.type === "known") put(save, { role, thingId: found.thing.id, detail });
    else {
      const fresh = freshThing(noteId, { kind: "dish", name, placeId });
      if (!save.newThings.some(({ id }) => id === fresh.id)) save.newThings.push(fresh);
      put(save, { role, thingId: fresh.id, detail });
    }
  }
}

/** The dishes of an entry that Clio made without knowing where they were had belong to the place, now that it is known. */
async function moveDishes(tx: DbOrTx, ownerId: string, save: Save, placeId: string, mine: readonly KnownThing[]): Promise<void> {
  const eaten = save.links.filter(({ role }) => role === "ate" || role === "drank").map(({ thingId }) => thingId);
  if (eaten.length === 0) return;
  const loose = await tx
    .select({ id: things.id, name: things.name })
    .from(things)
    .where(
      and(
        eq(things.ownerId, ownerId),
        inArray(things.id, eaten),
        eq(things.source, "note"),
        sql`${things.placeId} is null and ${things.updatedAt} = ${things.createdAt}`,
        sql`(select count(*) from entry_links where thing_id = ${things.id}) = 1`,
        sql`not exists (select 1 from list_items where thing_id = ${things.id})`,
      ),
    );
  for (const { id, name } of loose) {
    const [same] = sameNameThings(mine, { kind: "dish", name, placeId });
    if (same) for (const link of save.links.filter(({ thingId }) => thingId === id)) link.thingId = same.id;
    // Still only Clio's, so its time of change stays what it was.
    else await tx.update(things).set({ placeId, updatedAt: sql`${things.createdAt}` }).where(eq(things.id, id));
  }
}

// ---------------------------------------------------------------------------
// Lists
// ---------------------------------------------------------------------------

/**
 * Puts something a note wants on a list there, or on the list `on` that you
 * picked. Answers with what is left to ask, and whether it is on the list now because of this note.
 * `which` is the one of that name you meant, or "new".
 */
export async function putOnList(
  tx: DbOrTx,
  ownerId: string,
  noteId: string,
  wish: CheckedWish,
  options: { decided: Record<string, string>; entryId: string | null; onlyList?: boolean | undefined; on?: OwnList; which?: string },
): Promise<{ added: boolean; doubts: Doubt[] }> {
  const { decided, entryId } = options;
  const [mine, own] = [await knownThings(tx, ownerId), await listsOf(tx, ownerId)];
  const wanted = options.on ? { ...wish, list: options.on.name } : wish;
  const made = buildWish(noteId, wanted, mine, own, decided);
  const about: AskedAbout = { wish: wanted, ...(options.onlyList ? { onlyList: true } : {}) };
  if (!made.list) {
    const fitting = own.filter(isToDo).slice(0, 6);
    return { added: false, doubts: [{ kind: "list", entryId, text: `Which list does "${wish.name}" go on?`, choices: [...fitting.map(({ id, name }) => ({ value: id, label: name })), NO_LIST], about }] };
  }
  // Several go by exactly this name. One that only has it in a longer one is something else.
  const { thing } = made;
  const same = thing.fresh?.allowSameName ? mine.filter(({ id }) => thing.choices.some((choice) => choice.id === id)) : [];
  if (!options.which && same.length > 1) {
    const { kind, name, fresh } = thing;
    const link = { role: "mentioned" as const, kind, name, key: `wish|${nameKey({ kind, name, placeId: null })}`, placeId: null, data: fresh?.data ?? {}, detail: {} };
    return { added: false, doubts: [askWhich(entryId, { ...about, link }, same)] };
  }

  const { list, suggestedBy } = made;
  if (list.fresh) {
    const starter = LIST_STARTERS.find(({ name }) => name === list.name);
    if (starter) await saveList(tx, ownerId, list.id, listSave.parse(starter));
  }
  const thingId = options.which && options.which !== "new" ? options.which : thing.id;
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
  return { added: true, doubts: [askWhich(options.onlyList ? null : entryId, { link, item: { listId: list.id, itemId } }, candidates)] };
}

// ---------------------------------------------------------------------------
// Answers
// ---------------------------------------------------------------------------

interface Outcome {
  made: Made;
  /** What the answer leaves to ask. */
  more?: Doubt[];
  /** The note asked for something on a list and nothing else, and that is there now. */
  listed?: boolean;
}
type Handler = (tx: DbOrTx, ownerId: string, question: AskedRow, answer: string) => Promise<Outcome>;

/** A name that was written nearly right is known from then on, unless it is somebody else's. */
async function alsoCalled(tx: DbOrTx, thing: KnownThing, name: string, mine: readonly KnownThing[]): Promise<void> {
  if (sameNameThings(mine, { kind: thing.kind, name, placeId: thing.placeId }).length > 0) return;
  await tx.update(things).set({ aliases: sql`array_append(${things.aliases}, ${name})` }).where(eq(things.id, thing.id));
}

const which: Handler = async (tx, ownerId, question, answer) => {
  const { link, dishes = [], item, wish, nearly } = question.about;
  if (!link) return { made: [] };
  const mine = await knownThings(tx, ownerId);
  const picked = mine.find(({ id }) => id === answer);
  if (!picked && answer !== "new") throw new SaveProblem(409, "That one is not in your log any more. Pick another.");
  const fresh = picked ? null : freshThing(question.noteId, { ...link, sameNameOk: true });
  const thingId = picked?.id ?? fresh?.id ?? "";
  if (picked && nearly) await alsoCalled(tx, picked, link.name, mine);
  const made: Made = [{ role: link.role, thingId, detail: link.detail }];

  if (item) {
    await changeItem(tx, ownerId, item.listId, item.itemId, { suggestedBy: thingId, newThings: fresh ? [fresh] : [] });
    return { made };
  }
  if (wish) {
    const { onlyList } = question.about;
    const { added, doubts } = await putOnList(tx, ownerId, question.noteId, wish, { decided: {}, entryId: question.entryId, onlyList, which: picked?.id ?? "new" });
    return { made: [], more: doubts, listed: added && onlyList === true };
  }
  await changeEntry(tx, ownerId, question.entryId, (save) => {
    if (fresh) save.newThings.push(fresh);
    put(save, { role: link.role, thingId, detail: link.detail });
    if (link.kind === "place") putDishes(save, question.noteId, thingId, dishes, mine);
  });
  return { made };
};

const medium: Handler = async (tx, ownerId, question, answer) => {
  const about = question.about.thingIds ?? [];
  const made: Made = [];
  await changeEntry(tx, ownerId, question.entryId, (save) => {
    for (const thingId of about) {
      const at = save.links.findIndex((link) => link.role === "with" && link.thingId === thingId);
      if (at < 0) continue;
      const link: Made[number] = answer === "mentioned" ? { role: "mentioned", thingId, detail: {} } : { role: "with", thingId, detail: { medium: answer as LinkDetail["medium"] } };
      made.push(link);
      save.links.splice(at, 1);
      put(save, link);
    }
  });
  return { made };
};

const reaction: Handler = async (tx, ownerId, question, answer) => {
  const about = question.about.thingIds ?? [];
  const made: Made = [];
  await changeEntry(tx, ownerId, question.entryId, (save) => {
    for (const link of save.links.filter(({ role, thingId }) => about.includes(thingId) && role !== "with" && role !== "mentioned")) {
      const detail = { reaction: answer as LinkDetail["reaction"] };
      made.push({ role: link.role, thingId: link.thingId, detail });
      put(save, { ...link, detail });
    }
  });
  return { made };
};

const NOBODY_SAID = /^(?:just )?(?:me|myself|nobody|no one|no-one|none|alone|by myself|on my own)[.!]?$/i;

const who: Handler = async (tx, ownerId, question, answer) => {
  if (answer === NOBODY.value || NOBODY_SAID.test(answer)) return { made: [] };
  const mine = await knownThings(tx, ownerId);
  const chosen = question.choices.some(({ value }) => value === answer) ? mine.find(({ id }) => id === answer) : undefined;
  const names = chosen ? [] : answer.replace(/^with\s+/i, "").split(/\s*(?:[,;&+]|\band\b)\s*/i).map((name) => name.replace(/[.!]+$/, "").trim()).filter((name) => name !== "" && !NOBODY_SAID.test(name)).slice(0, 12);
  const made: Made = [];
  const more: Doubt[] = [];
  const detail: LinkDetail = { medium: "in_person" };
  await changeEntry(tx, ownerId, question.entryId, (save) => {
    if (chosen) made.push({ role: "with", thingId: chosen.id, detail });
    for (const name of names) {
      const want = { kind: "person" as const, name: name.slice(0, 200), placeId: null };
      const found = resolveName(mine, want, undefined);
      if (found.type === "known") made.push({ role: "with", thingId: found.thing.id, detail });
      else if (found.type === "unsure") more.push(askWhich(question.entryId, { link: { role: "with", ...want, key: nameKey(want), data: {}, detail } }, found.candidates));
      else {
        const nearly = nearlyCalled(mine, want);
        const fresh = freshThing(question.noteId, want);
        if (nearly.length > 0) more.push(askWhich(question.entryId, { nearly: true, link: { role: "with", ...want, key: nameKey(want), data: {}, detail } }, nearly));
        else {
          if (!save.newThings.some(({ id }) => id === fresh.id)) save.newThings.push(fresh);
          made.push({ role: "with", thingId: fresh.id, detail });
        }
      }
    }
    for (const link of made) put(save, link);
  });
  return { made, more };
};

const where: Handler = async (tx, ownerId, question, answer) => {
  const name = answer.replace(/^(?:it was |we were )?(?:at|in)\s+(?=\S)/i, "").replace(/[.!]+$/, "").trim().slice(0, 200);
  const mine = await knownThings(tx, ownerId);
  const chosen = question.choices.some(({ value }) => value === answer) ? mine.find(({ id }) => id === answer) : undefined;
  const want = { kind: "place" as const, name, placeId: null };
  const found = chosen ? { type: "known" as const, thing: chosen } : resolveName(mine, want, undefined);
  // "At home" is an answer, and no place to look up later.
  if (!name || (found.type === "new" && isSomewhere(name, answer))) return { made: [] };
  if (found.type === "unsure") return { made: [], more: [askWhich(question.entryId, { link: { role: "at", ...want, key: nameKey(want), data: {}, detail: {} } }, found.candidates)] };
  const fresh = found.type === "new" ? freshThing(question.noteId, want) : null;
  const thingId = found.type === "known" ? found.thing.id : (fresh?.id ?? "");
  const link: Made[number] = { role: "at", thingId, detail: {} };
  await changeEntry(tx, ownerId, question.entryId, (save) => {
    if (fresh) save.newThings.push(fresh);
    put(save, link);
  });
  // The place has to be there before a dish can belong to it.
  const now = await knownThings(tx, ownerId);
  await changeEntry(tx, ownerId, question.entryId, (save) => moveDishes(tx, ownerId, save, thingId, now));
  return { made: [link] };
};

const list: Handler = async (tx, ownerId, question, answer) => {
  const { wish, onlyList } = question.about;
  if (!wish || answer === NO_LIST.value) return { made: [] };
  const on = (await listsOf(tx, ownerId)).find(({ id }) => id === answer);
  if (!on) throw new SaveProblem(409, "That list is not here any more. Pick another.");
  const { added, doubts } = await putOnList(tx, ownerId, question.noteId, wish, { decided: {}, entryId: question.entryId, onlyList, on });
  return { made: [], more: doubts, listed: added && onlyList === true };
};

const HOW: Record<AskedKind, Handler> = { which, medium, reaction, who, where, list };

/** Acts on an answer, keeps it, and keeps what it leaves to ask. */
async function settle(tx: DbOrTx, ownerId: string, question: AskedRow, answer: string): Promise<Made> {
  const { made, more = [], listed = false } = await HOW[question.kind](tx, ownerId, question, answer);
  await tx.update(asked).set({ state: "answered", answer, made }).where(eq(asked.id, question.id));
  if (more.length > 0) {
    await tx.insert(asked).values(more.map((doubt, index) => ({ ...doubt, ownerId, noteId: question.noteId, position: question.position + index })));
  }
  if (listed && question.entryId) {
    // A note that only asks for something on a list is no entry once all of it is there.
    const [open] = await tx.select({ id: asked.id }).from(asked).where(and(eq(asked.entryId, question.entryId), eq(asked.state, "open"))).limit(1);
    const [entry] = await tx.select({ untouched: isUntouched }).from(entries).where(eq(entries.id, question.entryId));
    if (!open && entry?.untouched) await dropEntries(tx, [question.entryId]);
  }
  return made;
}

/** Records an answer or a skip. The same answer sent again changes nothing. */
export async function answerAsked(db: Db, ownerId: string, id: string, input: AskedAnswer): Promise<void> {
  await db.transaction(async (tx) => {
    const [found] = await tx.select({ noteId: asked.noteId }).from(asked).where(and(eq(asked.id, id), eq(asked.ownerId, ownerId)));
    if (!found) throw new SaveProblem(404, "That question is no longer here.");
    // The note first, like everything else that changes its entries.
    const [note] = await tx.select({ day: notes.day }).from(notes).where(eq(notes.id, found.noteId)).for("update");
    const [question] = await tx.select().from(asked).where(and(eq(asked.id, id), eq(asked.state, "open"))).for("update");
    if (!note || !question) return;
    if ("skip" in input) {
      await tx.update(asked).set({ state: "skipped" }).where(eq(asked.id, id));
      return;
    }
    const isTyped = question.kind === "who" || question.kind === "where";
    if (!isTyped && !question.choices.some(({ value }) => value === input.answer)) throw new SaveProblem(400, "Pick one of the answers.");
    const [made] = await settle(tx, ownerId, question, input.answer);

    // The same name in another note of that day is the same one.
    const key = question.about.link?.key;
    if (question.kind !== "which" || !made || !key) return;
    const same = await tx
      .select({ question: asked })
      .from(asked)
      .innerJoin(notes, eq(notes.id, asked.noteId))
      .where(and(eq(asked.ownerId, ownerId), eq(asked.kind, "which"), eq(asked.state, "open"), eq(notes.day, note.day), sql`${asked.about} -> 'link' ->> 'key' = ${key}`));
    for (const other of same) await settle(tx, ownerId, other.question, made.thingId);
  });
}

/** Puts what you answered before back on the entries of a note that was read again. */
export async function applyAnswers(tx: DbOrTx, ownerId: string, noteId: string, entryIds: readonly string[]): Promise<void> {
  const answered = await tx.select().from(asked).where(and(eq(asked.noteId, noteId), eq(asked.state, "answered"))).orderBy(asc(asked.updatedAt));
  for (const { kind, entryId, made } of answered) {
    // Names were settled with `decisions` already, and lists have what they were given.
    if (kind === "which" || kind === "list" || made.length === 0 || !entryId || !entryIds.includes(entryId)) continue;
    const there = await tx.select({ id: things.id }).from(things).where(inArray(things.id, made.map(({ thingId }) => thingId)));
    const isThere = new Set(there.map(({ id }) => id));
    await changeEntry(tx, ownerId, entryId, (save) => {
      for (const link of made.filter(({ thingId }) => isThere.has(thingId))) {
        const has = save.links.some(({ thingId }) => thingId === link.thingId);
        if (kind === "who" || kind === "where") put(save, link);
        else if (has) {
          if (link.role === "mentioned") save.links = save.links.filter(({ role, thingId }) => role !== "with" || thingId !== link.thingId);
          put(save, link);
        }
      }
    });
  }
}

// ---------------------------------------------------------------------------
// Reading them
// ---------------------------------------------------------------------------

const MOST_OPEN = 200;

/** The open questions, of one day or of all of them, the newest day first and in the order the notes were written. */
export async function openQuestions(db: DbOrTx, ownerId: string, day?: string): Promise<AskedDTO[]> {
  const rows = await db
    .select({ question: asked, day: notes.day, text: notes.text })
    .from(asked)
    .innerJoin(notes, eq(notes.id, asked.noteId))
    .where(and(eq(asked.ownerId, ownerId), eq(asked.state, "open"), day ? eq(notes.day, day) : undefined))
    .orderBy(desc(notes.day), asc(notes.capturedAt), asc(notes.id), asc(asked.position), asc(asked.createdAt), asc(asked.id))
    .limit(MOST_OPEN);
  const files = await mediaForNotes(db, ownerId, [...new Set(rows.map(({ question }) => question.noteId))]);
  return rows.map(({ question, day: date, text }) => ({
    id: question.id,
    kind: question.kind,
    text: question.text,
    choices: question.choices,
    typed: question.kind === "who" || question.kind === "where",
    date,
    entryId: question.entryId,
    words: [text, ...(files.get(question.noteId) ?? []).map(({ transcript }) => transcript)].map((part) => part?.trim()).filter(Boolean).join("\n\n"),
  }));
}
