import { type AskedAnswer, type AskedDTO, type AskedKind, dayIsOver, type LinkDetail } from "@clio/schema";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { Db, DbOrTx } from "../db/client.ts";
import { asked, entries, entryLinks, notes, things } from "../db/schema.ts";
import { changeItem } from "../lists.ts";
import { mediaForNotes } from "../notes.ts";
import { dropEntries, entriesOfNote } from "../placing.ts";
import { tieWords } from "../tags.ts";
import { sameNameThings, SaveProblem } from "../things.ts";
import { changeEntry, freshThing, moveDishes, put, putDishes } from "./change.ts";
import { askWhich, type Doubt, NOBODY } from "./doubts.ts";
import { joinEntries } from "./join.ts";
import { knownThings, listsOf } from "./known.ts";
import { type KnownThing, nameKey, nearlyCalled, resolveName } from "./match.ts";
import { isSomewhere } from "./oldNoteRules.ts";
import { MAKE, makeList, NO_LIST, putAll, putOnList } from "./onLists.ts";

/**
 * What becomes of your answers to what Clio was not sure about (doubts.ts). The
 * entry is in the log either way: a question waits for as long as you like.
 *
 * Every function here is scoped to one owner. Nothing reads or writes across accounts.
 */

type AskedRow = typeof asked.$inferSelect;
type Made = AskedRow["made"];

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
    const answers = its.map((row) => ({ day: row.day, byYou: !row.about.fromDay, thing: row.made[0]?.thingId ?? row.answer })).sort((a, b) => Number(b.byYou) - Number(a.byYou));
    const [last, before] = answers.filter(({ byYou }) => byYou);
    const pick = answers.find((one) => one.day === day)?.thing ?? (last && last.thing === before?.thing ? last.thing : null);
    if (key && pick && pick !== "new") decided[key] = pick;
  }
  return decided;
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
  const { link, dishes = [], item, wish, nearly, fromDay } = question.about;
  if (!link) return { made: [] };
  const mine = await knownThings(tx, ownerId);
  const picked = mine.find(({ id }) => id === answer);
  if (!picked && answer !== "new") throw new SaveProblem(409, "That one is not in your log any more. Pick another.");
  const fresh = picked ? null : freshThing(question.noteId, { ...link, sameNameOk: true });
  const thingId = picked?.id ?? fresh?.id ?? "";
  if (picked && nearly && !fromDay) await alsoCalled(tx, picked, link.name, mine);
  const made: Made = [{ role: link.role, thingId, detail: link.detail }];

  if (item) {
    await changeItem(tx, ownerId, item.listId, item.itemId, { suggestedBy: thingId, newThings: fresh ? [fresh] : [] });
    return { made };
  }
  if (wish) {
    const { onlyList } = question.about;
    const { added, doubts } = await putOnList(tx, { ownerId, noteId: question.noteId, entryId: question.entryId, onlyList }, wish, { which: picked?.id ?? "new" });
    return { made: [], more: doubts, listed: added && onlyList === true };
  }
  await changeEntry(tx, ownerId, question.entryId, (save) => {
    if (fresh) save.newThings.push(fresh);
    put(save, { role: link.role, thingId, detail: link.detail });
    if (link.kind === "place") putDishes(save, question.noteId, thingId, dishes, mine);
  });
  if (question.entryId) await tieWords(tx, question.entryId, link, thingId);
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
  const { wish, wishes = wish ? [wish] : [], make, onlyList } = question.about;
  if (answer === NO_LIST.value) return { made: [] };
  const asking = { ownerId, noteId: question.noteId, entryId: question.entryId, onlyList };
  const on = (await listsOf(tx, ownerId)).find(({ id }) => id === answer);
  if (!on && !(answer === MAKE && make)) throw new SaveProblem(409, "That list is not here any more. Pick another.");
  const { done, doubts } = on ? await putAll(tx, asking, wishes, { on }) : await makeList(tx, asking, make!, wishes);
  return { made: [], more: doubts, listed: done && onlyList === true };
};

const same: Handler = async (tx, ownerId, question, answer) => {
  const earlier = question.about.same?.entryId;
  if (answer === "yes" && earlier && question.entryId) await joinEntries(tx, ownerId, [earlier, question.entryId]);
  return { made: [] };
};

const HOW: Record<AskedKind, Handler> = { which, medium, reaction, who, where, list, same };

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
    // Joined with another note, it has that one's words too.
    const entry = (await entriesOfNote(tx, question.noteId)).find(({ id }) => id === question.entryId);
    if (!open && entry?.untouched && entry.noteIds.length === 1) await dropEntries(tx, [entry.id]);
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

/**
 * Answers which one a name means where the rest of the day settles it: "Sam" is
 * Sam Okafor when he is in another entry of that day and no other Sam is. It
 * holds for that day only, and is not taken for an answer of yours. Says how many it answered.
 */
export async function answerFromDay(tx: DbOrTx, ownerId: string, day: string): Promise<number> {
  const open = await tx
    .select({ question: asked })
    .from(asked)
    .innerJoin(notes, eq(notes.id, asked.noteId))
    .where(and(eq(asked.ownerId, ownerId), eq(asked.kind, "which"), eq(asked.state, "open"), eq(notes.day, day)))
    .orderBy(asc(notes.capturedAt), asc(asked.position), asc(asked.id));
  if (open.length === 0) return 0;
  const there = await tx
    .selectDistinct({ id: entryLinks.thingId })
    .from(entryLinks)
    .innerJoin(entries, eq(entries.id, entryLinks.entryId))
    .where(and(eq(entries.ownerId, ownerId), eq(entries.day, day), eq(entries.datePrecision, "day"), eq(entries.status, "confirmed")));
  let answered = 0;
  for (const { question } of open) {
    const [only, another] = question.choices.map(({ value }) => value).filter((value) => there.some(({ id }) => id === value));
    if (!only || another) continue;
    const about = { ...question.about, fromDay: true as const };
    await tx.update(asked).set({ about }).where(eq(asked.id, question.id));
    await settle(tx, ownerId, { ...question, about }, only);
    answered += 1;
  }
  return answered;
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

/**
 * The open questions, of one day or of all that are over, the newest day first
 * and in the order the notes were written. While a day still goes on they stand
 * only on its own page: the rest of it may answer them.
 */
export async function openQuestions(db: DbOrTx, ownerId: string, day?: string, now: Date = new Date()): Promise<AskedDTO[]> {
  const all = await db
    .select({ question: asked, day: notes.day, timezone: notes.timezone, text: notes.text })
    .from(asked)
    .innerJoin(notes, eq(notes.id, asked.noteId))
    .where(and(eq(asked.ownerId, ownerId), eq(asked.state, "open"), day ? eq(notes.day, day) : undefined))
    .orderBy(desc(notes.day), asc(notes.capturedAt), asc(notes.id), asc(asked.position), asc(asked.createdAt), asc(asked.id))
    .limit(MOST_OPEN);
  const rows = day ? all : all.filter((row) => dayIsOver(row.day, row.timezone, now));
  const files = await mediaForNotes(db, ownerId, [...new Set(rows.map(({ question }) => question.noteId))]);
  return rows.map(({ question, day: date, text }) => ({
    id: question.id,
    kind: question.kind,
    text: question.text,
    choices: question.choices,
    typed: question.kind === "who" || question.kind === "where",
    date,
    entryId: question.entryId,
    noteId: question.noteId,
    words: [text, ...(files.get(question.noteId) ?? []).map(({ transcript }) => transcript)].map((part) => part?.trim()).filter(Boolean).join("\n\n"),
  }));
}
