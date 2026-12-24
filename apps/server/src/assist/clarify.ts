import { addDays, type AskedAnswer, type AskedDTO, type AskedKind, dayIsOver, type EntryDTO, type LinkDetail } from "@forget-me-not/schema";
import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { leaveOutFace, lookAgain, setFace } from "../connect/connections.ts";
import { personOfFace } from "../connect/faces.ts";
import type { Db, DbOrTx } from "../db/client.ts";
import { asked, type AskedAbout, entries, entryLinks, notes, things } from "../db/schema.ts";
import { changeItem } from "../lists.ts";
import { mediaForNotes } from "../notes.ts";
import { dropEntries, entriesOfNote, wordsOfNote } from "../placing.ts";
import { tieWords } from "../tags.ts";
import { addThings, learnWhere, sameNameThings, SaveProblem } from "../things.ts";
import { changeEntry, dishesTo, freshThing, put, putDishes, type Save } from "./change.ts";
import { askWhich, type Doubt, NOBODY } from "./doubts.ts";
import { isGuessed, LEFT_OUT } from "./guess.ts";
import { dropSettled, joinEntries, once } from "./join.ts";
import { knownThings, listsOf } from "./known.ts";
import { type KnownThing, nameKey, nearlyCalled, resolveName } from "./match.ts";
import { isCrowd, isSomewhere } from "./oldNoteRules.ts";
import { MAKE, makeList, NO_LIST, putAll, putOnList } from "./onLists.ts";
import { barely, isFamily, whoSaid, withoutRelation } from "./relations.ts";
import { answerBirthday, seeToBirthdays } from "./seeToBirthdays.ts";
import { verify } from "./verify.ts";

/**
 * What becomes of your answers to what the assistant was not sure about
 * (doubts.ts). The entry is in the log either way: a question waits for as long
 * as you like.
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
 * you answered the last two times it was asked. By the key of the name. Without
 * `guesses`, what only the rest of the day says does not count.
 */
export async function decisions(db: DbOrTx, ownerId: string, day: string, { guesses = true } = {}): Promise<Record<string, string>> {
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
    const answers = its
      .map((row) => ({ day: row.day, byYou: !row.about.fromDay, thing: row.made[0]?.thingId ?? row.answer }))
      .filter(({ byYou }) => byYou || guesses)
      .sort((a, b) => Number(b.byYou) - Number(a.byYou));
    // One answer is for all of a day, and still only one.
    const [last, before] = answers.filter(({ byYou, day: its }, at) => byYou && answers.findIndex((one) => one.byYou && one.day === its) === at);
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
  /** What the question is about, with what came of it. */
  about?: AskedAbout;
}
type Handler = (tx: DbOrTx, ownerId: string, question: AskedRow, answer: string) => Promise<Outcome>;

/** A name that was written nearly right is known from then on, unless it is somebody else's. */
async function alsoCalled(tx: DbOrTx, thing: KnownThing, name: string, mine: readonly KnownThing[]): Promise<void> {
  if (sameNameThings(mine, { kind: thing.kind, name, placeId: thing.placeId }).length > 0) return;
  await tx.update(things).set({ aliases: sql`array_append(${things.aliases}, ${name})` }).where(eq(things.id, thing.id));
}

/** First of all with some, or they would go with the other questions about the same person. */
const markAnswered = (tx: DbOrTx, id: string) => tx.update(asked).set({ state: "answered" }).where(eq(asked.id, id));

const which: Handler = async (tx, ownerId, question, answer) => {
  const { link, dishes = [], item, wish, nearly, fromDay } = question.about;
  if (!link) return { made: [] };
  if (question.about.guess !== undefined) {
    await markAnswered(tx, question.id);
    return verify(tx, ownerId, question, answer);
  }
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
/** You were asked who it was with, and there was nobody to name. */
export const saidNobody = (answer: string | null) => answer !== null && (answer === NOBODY.value || NOBODY_SAID.test(answer));

/** The one that was picked, or undefined when the answer is in your own words. */
function pickedFrom({ choices }: AskedRow, mine: readonly KnownThing[], answer: string): KnownThing | undefined {
  const picked = mine.find(({ id }) => id === answer);
  if (!picked && choices.some(({ value }) => value === answer)) throw new SaveProblem(409, "That one is not in your log any more. Pick another.");
  return picked;
}

/** Whom you name in an answer. "My brother" and "some friends" were there too, and are nobody to look up later. */
function namesIn(answer: string): { name: string; relationship: string | null }[] {
  const pieces = answer.replace(/^with\s+/i, "").split(/\s*(?:[,;&+]|\band\b)\s*/i).map((piece) => piece.replace(/[.!?]+$/, "").trim()).filter((piece) => piece !== "" && !NOBODY_SAID.test(piece));
  const named = pieces.filter((piece) => barely(piece) === null);
  if (pieces.length > 0 && named.length === 0) throw new SaveProblem(400, `"${answer}" does not say who that was. Write a name, or skip this one.`);
  return named.slice(0, 12).flatMap((piece) => {
    const said = whoSaid(piece);
    const bare = withoutRelation(piece);
    const name = said.name ?? (/^\p{Lu}/u.test(bare) || isFamily(bare) ? bare : null);
    return name === null || isCrowd(name) ? [] : [{ name: name.slice(0, 200), relationship: said.name ? said.relationship : null }];
  });
}

const who: Handler = async (tx, ownerId, question, answer) => {
  if (saidNobody(answer)) return { made: [] };
  const mine = await knownThings(tx, ownerId);
  const chosen = pickedFrom(question, mine, answer);
  const names = chosen ? [] : namesIn(answer);
  const made: Made = [];
  const more: Doubt[] = [];
  const detail: LinkDetail = { medium: "in_person" };
  await changeEntry(tx, ownerId, question.entryId, (save) => {
    if (chosen) made.push({ role: "with", thingId: chosen.id, detail });
    for (const { name, relationship } of names) {
      const want = { kind: "person" as const, name, placeId: null };
      const found = resolveName(mine, want, undefined);
      if (found.type === "known") made.push({ role: "with", thingId: found.thing.id, detail });
      else if (found.type === "unsure") more.push(askWhich(question.entryId, { typed: true, link: { role: "with", ...want, key: nameKey(want), data: {}, detail } }, found.candidates));
      else {
        const nearly = nearlyCalled(mine, want);
        const fresh = freshThing(question.noteId, { ...want, data: relationship ? { relationship } : {} });
        if (nearly.length > 0) more.push(askWhich(question.entryId, { typed: true, nearly: true, link: { role: "with", ...want, key: nameKey(want), data: {}, detail } }, nearly));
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
  const chosen = pickedFrom(question, mine, answer);
  const want = { kind: "place" as const, name, placeId: null };
  const found = chosen ? { type: "known" as const, thing: chosen } : resolveName(mine, want, undefined);
  // "At home" is an answer, and no place to look up later.
  if (!name || (found.type === "new" && isSomewhere(name, answer))) return { made: [] };
  if (found.type === "unsure") return { made: [], more: [askWhich(question.entryId, { typed: true, link: { role: "at", ...want, key: nameKey(want), data: {}, detail: {} } }, found.candidates)] };
  const fresh = found.type === "new" ? freshThing(question.noteId, want) : null;
  const thingId = found.type === "known" ? found.thing.id : (fresh?.id ?? "");
  const link: Made[number] = { role: "at", thingId, detail: {} };
  await changeEntry(tx, ownerId, question.entryId, (save) => {
    if (fresh) save.newThings.push(fresh);
    put(save, link);
  });
  await dishesTo(tx, ownerId, question.entryId, thingId);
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

/** Whether photos, or a plan, are of an entry. After a yes, what they say is as good as said by you. */
const ofIt =
  (take: (save: Save, entry: EntryDTO, about: AskedAbout) => void): Handler =>
  async (tx, ownerId, question, answer) => {
    const { adds, spot, photos = [] } = question.about;
    const [note] = await tx.select({ day: notes.day }).from(notes).where(eq(notes.id, question.noteId));
    // With a no they may be of something else. What was written after midnight is about the day before.
    if (note) await lookAgain(tx, ownerId, [addDays(note.day, -1), note.day]);
    if (answer !== "yes") return { made: [] };
    const isThere = new Set((await knownThings(tx, ownerId)).map(({ id }) => id));
    const fresh = (adds?.newThings ?? []).filter(({ id }) => !isThere.has(id));
    const made = (adds?.links ?? []).filter(({ thingId }) => isThere.has(thingId) || fresh.some(({ id }) => id === thingId));
    await changeEntry(tx, ownerId, question.entryId, (save, entry) => {
      save.newThings.push(...fresh.map((thing) => ({ ...thing, data: {}, allowSameName: true })));
      for (const link of made) put(save, link);
      save.links = once(save.links);
      take(save, entry, question.about);
    });
    for (const { thingId } of made.filter(({ role }) => role === "at")) await dishesTo(tx, ownerId, question.entryId, thingId);
    if (spot) await learnWhere(tx, [spot], photos);
    if (question.entryId) await dropSettled(tx, ownerId, question.entryId);
    return { made };
  };

const photos = ofIt((save, { sources }, about) => {
  save.photos = [...new Map([...sources.photos, ...(about.photos ?? [])].map((photo) => [photo.id, photo])).values()].slice(0, 500);
});

const event = ofIt((save, { sources }, about) => {
  save.events = [...sources.events.filter(({ id }) => id !== about.event?.id), ...(about.event ? [about.event] : [])];
});

const face: Handler = async (tx, ownerId, question, answer) => {
  const its = question.about.face;
  if (!its) return { made: [] };
  await markAnswered(tx, question.id);
  if (answer === NOBODY.value) {
    await leaveOutFace(tx, ownerId, its.immichId);
    return { made: [] };
  }
  const picked = (await knownThings(tx, ownerId)).find(({ id, kind }) => id === answer && kind === "person");
  if (!picked && answer !== "new") throw new SaveProblem(409, "That one is not in your log any more. Pick another.");
  const personId = picked?.id ?? personOfFace(ownerId, its.immichId);
  if (!picked) await addThings(tx, ownerId, [{ id: personId, kind: "person", name: its.name.slice(0, 200), data: {}, allowSameName: true }]);
  await setFace(tx, ownerId, its.immichId, personId);
  await changeEntry(tx, ownerId, question.entryId, (save) => put(save, { role: "with", thingId: personId, detail: { medium: "in_person", from: "photos" } }));
  return { made: [] };
};

const birthday: Handler = async (tx, ownerId, question, answer) => {
  await markAnswered(tx, question.id);
  const { name, personId } = question.about.birthday ?? {};
  const picked = question.about.nearly && name && !personId ? (await knownThings(tx, ownerId)).find(({ id }) => id === answer) : undefined;
  if (picked && name) await alsoCalled(tx, picked, name, await knownThings(tx, ownerId));
  return { made: [], ...(await answerBirthday(tx, ownerId, question, answer)) };
};

const HOW: Record<AskedKind, Handler> = { which, medium, reaction, who, where, list, same, photos, event, face, birthday };
/** Answered in your own words too. */
const isTyped = ({ kind, about }: Pick<AskedRow, "kind" | "about">) => kind === "who" || kind === "where" || about.guess !== undefined || about.birthday?.ask === "when";

/** Acts on an answer, keeps it, and keeps what it leaves to ask. */
async function settle(tx: DbOrTx, ownerId: string, question: AskedRow, answer: string): Promise<Made> {
  const { made, more = [], listed = false, about } = await HOW[question.kind](tx, ownerId, question, answer);
  await tx.update(asked).set({ state: "answered", answer, made, ...(about ? { about } : {}) }).where(eq(asked.id, question.id));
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
  if (question.about.link?.kind === "person" && !question.about.typed) {
    // Now it is clear whose birthday the note means, if it means one.
    const [note] = await tx.select().from(notes).where(eq(notes.id, question.noteId));
    if (note) await seeToBirthdays(tx, note, await wordsOfNote(tx, note), await decisions(tx, ownerId, note.day, { guesses: false }));
  }
  return made;
}

/** Whether nobody else in the log could be meant by a name that the assistant made its guess about. */
const isAlone = ({ about: { guess }, choices }: Pick<AskedRow, "about" | "choices">) => guess !== undefined && choices.every(({ value }) => value === guess || value === "new" || value === LEFT_OUT);

/** Other questions that the answer to this one settles too: the same name in another note of that day, and on any other day where nobody else can be meant. */
async function settledWith(tx: DbOrTx, ownerId: string, question: AskedRow, day: string): Promise<string[]> {
  const key = question.about.link?.key;
  if (question.kind !== "which" || !key) return [];
  const same = await tx
    .select({ question: asked, day: notes.day })
    .from(asked)
    .innerJoin(notes, eq(notes.id, asked.noteId))
    .where(and(eq(asked.ownerId, ownerId), eq(asked.kind, "which"), eq(asked.state, "open"), ne(asked.id, question.id), sql`${asked.about} -> 'link' ->> 'key' = ${key}`))
    .orderBy(asc(notes.capturedAt), asc(asked.id));
  return same.filter((other) => other.day === day || (isAlone(question) && isAlone(other.question) && other.question.about.guess === question.about.guess)).map((other) => other.question.id);
}

/** Acts on an answer, for the question it is to and for every other one that it settles. */
async function settleWith(tx: DbOrTx, ownerId: string, question: AskedRow, answer: string, others: readonly string[]): Promise<void> {
  const [made] = await settle(tx, ownerId, question, answer);
  const meant = made?.thingId ?? (answer === LEFT_OUT ? LEFT_OUT : null);
  for (const other of meant ? others : []) {
    // The answer may have changed it, or done away with it.
    const [its] = await tx.select().from(asked).where(and(eq(asked.id, other), eq(asked.state, "open")));
    if (!its || !meant) continue;
    // Nobody at all is no answer to who recommended something.
    if (meant === LEFT_OUT && its.about.guess === undefined) await tx.update(asked).set({ state: "skipped" }).where(eq(asked.id, its.id));
    else await settle(tx, ownerId, its, meant);
  }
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
    const others = await settledWith(tx, ownerId, question, note.day);
    // "No idea" is no name: you do not know either, so there is no more to ask.
    const isTold = !("skip" in input) && question.choices.some(({ value }) => value === input.answer);
    if ("skip" in input || (!isTold && isTyped(question) && barely(input.answer) === "unknown")) {
      await tx.update(asked).set({ state: "skipped" }).where(inArray(asked.id, [id, ...others]));
      return;
    }
    if (!isTyped(question) && !question.choices.some(({ value }) => value === input.answer)) throw new SaveProblem(400, "Pick one of the answers.");
    await settleWith(tx, ownerId, question, input.answer, others);
  });
}

/** "That's right" about an entry: whoever the assistant had guessed is who was meant. */
export async function confirmGuesses(tx: DbOrTx, ownerId: string, entryId: string): Promise<void> {
  const open = await tx
    .select({ question: asked, day: notes.day })
    .from(asked)
    .innerJoin(notes, eq(notes.id, asked.noteId))
    .where(and(eq(asked.ownerId, ownerId), eq(asked.kind, "which"), eq(asked.state, "open"), sql`${asked.about} ? 'guess'`, sql`exists (select 1 from entry_sources as s where s.entry_id = ${entryId} and s.note_id = ${asked.noteId})`))
    .orderBy(asc(asked.position), asc(asked.id));
  for (const { question, day } of open) {
    const guess = question.about.guess ?? "";
    const [there] = await tx.select({ id: entryLinks.id }).from(entryLinks).where(and(eq(entryLinks.entryId, entryId), eq(entryLinks.thingId, guess))).limit(1);
    const [isOpen] = await tx.select({ id: asked.id }).from(asked).where(and(eq(asked.id, question.id), eq(asked.state, "open")));
    if (there && isOpen) await settleWith(tx, ownerId, question, guess, await settledWith(tx, ownerId, question, day));
  }
}

/** Answers which one a name means, going by the rest of the day. It holds for that day only, and is not taken for an answer of yours. */
export async function settleByDay(tx: DbOrTx, ownerId: string, question: AskedRow, thingId: string): Promise<void> {
  const about = { ...question.about, fromDay: true as const };
  await tx.update(asked).set({ about }).where(eq(asked.id, question.id));
  await settle(tx, ownerId, { ...question, about }, thingId);
}

/**
 * Answers which one a name means where the rest of the day settles it: "Sam" is
 * Sam Okafor when he is in another entry of that day and no other Sam is. Says how many it answered.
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
    .where(and(eq(entries.ownerId, ownerId), eq(entries.day, day), eq(entries.datePrecision, "day"), eq(entries.status, "confirmed"), sql`not ${isGuessed(entryLinks)}`));
  let answered = 0;
  for (const { question } of open) {
    const [only, another] = question.choices.map(({ value }) => value).filter((value) => there.some(({ id }) => id === value));
    if (!only || another) continue;
    await settleByDay(tx, ownerId, question, only);
    answered += 1;
  }
  return answered;
}

/** Puts what you answered before back on the entries of a note that was read again. */
export async function applyAnswers(tx: DbOrTx, ownerId: string, noteId: string, entryIds: readonly string[]): Promise<void> {
  const answered = await tx.select().from(asked).where(and(eq(asked.noteId, noteId), eq(asked.state, "answered"))).orderBy(asc(asked.updatedAt));
  for (const { kind, entryId, made, about } of answered) {
    // The names in the note were settled with `decisions` already, and lists have what they were given.
    if ((kind === "which" && !about.typed) || kind === "list" || made.length === 0 || !entryId || !entryIds.includes(entryId)) continue;
    const there = await tx.select({ id: things.id }).from(things).where(inArray(things.id, made.map(({ thingId }) => thingId)));
    const isThere = new Set(there.map(({ id }) => id));
    await changeEntry(tx, ownerId, entryId, (save) => {
      for (const link of made.filter(({ thingId }) => isThere.has(thingId))) {
        const has = save.links.some(({ thingId }) => thingId === link.thingId);
        if (kind !== "medium" && kind !== "reaction") put(save, link);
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
/** Questions whose choices are people and places of the log, by their ids. */
const OF_THINGS: ReadonlySet<AskedKind> = new Set(["which", "who", "where", "face"]);
const IS_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/** So many photos of a question are enough to see what they are of. */
const MOST_SHOWN = 12;

/** Some of many, spread over all of them. */
const someOf = <T>(all: readonly T[]): T[] => all.filter((_, at) => at % Math.ceil(all.length / MOST_SHOWN) === 0);

/** What one answer settles is asked once: a name in several notes of a day, and one on other days where nobody else can be meant. */
function onceEach<T extends { question: AskedRow; day: string }>(rows: readonly T[]): T[] {
  const seen = new Set<string>();
  return rows.filter(({ question, day }) => {
    const key = question.kind === "which" ? question.about.link?.key : undefined;
    if (!key) return true;
    const its = [`${key} ${day}`, ...(isAlone(question) ? [`${key} ${question.about.guess}`] : [])];
    const isShown = its.some((one) => seen.has(one));
    for (const one of its) seen.add(one);
    return !isShown;
  });
}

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
  const rows = onceEach(day ? all : all.filter((row) => dayIsOver(row.day, row.timezone, now)));
  const files = await mediaForNotes(db, ownerId, [...new Set(rows.map(({ question }) => question.noteId))]);
  // Whoever was offered and is not in the log any more is no answer.
  const offered = rows.flatMap(({ question }) => (OF_THINGS.has(question.kind) ? question.choices.map(({ value }) => value).filter((value) => IS_ID.test(value)) : []));
  const there = offered.length === 0 ? [] : await db.select({ id: things.id }).from(things).where(and(eq(things.ownerId, ownerId), inArray(things.id, [...new Set(offered)])));
  const isGone = ({ kind }: AskedRow, value: string) => OF_THINGS.has(kind) && IS_ID.test(value) && !there.some(({ id }) => id === value);
  return rows.map(({ question, day: date, text }) => ({
    id: question.id,
    kind: question.kind,
    text: question.text,
    choices: question.choices.filter(({ value }) => !isGone(question, value)),
    typed: isTyped(question),
    date,
    entryId: question.entryId,
    noteId: question.noteId,
    ...(question.about.photos?.length ? { photos: someOf(question.about.photos) } : {}),
    words: [text, ...(files.get(question.noteId) ?? []).map(({ transcript }) => transcript)].map((part) => part?.trim()).filter(Boolean).join("\n\n"),
  }));
}
