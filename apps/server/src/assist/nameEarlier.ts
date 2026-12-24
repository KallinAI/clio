import type { CheckedEntry, LinkDetail, LinkRole, ReadLink } from "@forget-me-not/schema";
import { and, asc, desc, eq, lt, sql } from "drizzle-orm";
import type { Db, DbOrTx } from "../db/client.ts";
import { asked, entryLinks, notes, things } from "../db/schema.ts";
import { entriesOfNote, type PlacedEntry, wordsOfNote } from "../placing.ts";
import { shownIn } from "../shown.ts";
import { addThings, SaveProblem } from "../things.ts";
import { answerFromDay, decisions } from "./clarify.ts";
import { type Doubt, guessIn, keepDoubts } from "./doubts.ts";
import { BLANK } from "./fromPhotos.ts";
import { asGuessed, asSaid, isLeftOut, learnWho, namesBefore, withGuesses } from "./guess.ts";
import { knownThings, namesInLog } from "./known.ts";
import { type BuiltLink, buildLinks, type KnownThing, nameKey } from "./match.ts";
import { isNamedIn, mentionParts } from "./mentioned.ts";
import { askingWhile, type Assistant, AssistantProblem, NoLongerThere } from "./provider.ts";
import { namedByPhotos } from "./withPhotos.ts";

/**
 * Notes from before everybody in them was looked for (mentioned.ts) get that
 * later: whoever their entries name and do not have yet, and what there is to
 * ask about first names. Nothing else about those entries changes, so this may
 * go over ones that you wrote on yourself, too. It goes by the words they have now.
 *
 * The notes with an older `named_version` are the list of work. There is no
 * queue besides it.
 */

/** Goes up when everybody in a note is found noticeably better, for notes from before to be seen to again. */
export const NAMING_VERSION = 1;

interface Linked {
  entryId: string;
  role: LinkRole;
  detail: LinkDetail;
  id: string;
  name: string;
}

const peopleOn = (db: DbOrTx, noteId: string): Promise<Linked[]> =>
  db
    .select({ entryId: entryLinks.entryId, role: entryLinks.role, detail: entryLinks.detail, id: things.id, name: things.name })
    .from(entryLinks)
    .innerJoin(things, and(eq(things.id, entryLinks.thingId), eq(things.kind, "person")))
    .where(sql`${entryLinks.entryId} in (select s.entry_id from entry_sources as s where s.note_id = ${noteId})`)
    .orderBy(asc(entryLinks.position), asc(entryLinks.id));

/** What an entry says in your words. The title of a longer one is the assistant's, unless you changed something about it. */
function wordsIn({ title, body, untouched }: PlacedEntry, said: string): string {
  const isYours = title !== null && (!untouched || isNamedIn(said, title));
  return [isYours ? title : null, body].filter(Boolean).join("\n");
}

const mention = ({ name, isPublic, relationship }: ReadLink): CheckedEntry["links"][number] => ({
  ...BLANK,
  role: "mentioned",
  kind: "person",
  name,
  workMedium: null,
  medium: null,
  reaction: null,
  progress: null,
  season: null,
  episodes: null,
  ...(isPublic ? { isPublic } : {}),
  ...(relationship ? { relationship } : {}),
});

type NoteRow = typeof notes.$inferSelect;

/** Puts them on the entries, straight, so that these are as old and as much the assistant's or yours as they were. */
async function putThere(tx: DbOrTx, note: NoteRow, its: readonly PlacedEntry[], words: string, parts: readonly { words: string; links: ReadLink[] }[]): Promise<void> {
  const { ownerId, id: noteId } = note;
  const mine = await knownThings(tx, ownerId);
  const before = await namesBefore(tx, ownerId);
  const shown = await shownIn(tx, ownerId, noteId);
  const answered = await decisions(tx, ownerId, note.day);
  // By the names your words have for them.
  const named = parts.map((part) => ({ ...part, links: part.links.map((link) => ({ ...link, name: asSaid(link.name, mine, part.words) })) }));
  const decided = shown ? namedByPhotos(shown, named, mine, answered) : answered;
  const linked = await peopleOn(tx, noteId);
  const questions = await tx.select({ about: asked.about }).from(asked).where(and(eq(asked.noteId, noteId), eq(asked.kind, "which")));
  const wasAsked = new Set(questions.flatMap(({ about }) => about.link?.key ?? []));
  const doubts: Doubt[] = [];

  for (const [at, entry] of its.entries()) {
    const part = parts[at];
    if (!part) continue;
    const there = linked.filter(({ entryId }) => entryId === entry.id);
    const known = there.map(({ role, detail, id, name }, position): BuiltLink => {
      const said = asSaid(name, mine, part.words);
      const relationship = part.links.find((link) => link.role === role && link.name === name)?.relationship;
      return { link: { role, detail, thing: { id, kind: "person", name } }, position, said, key: nameKey({ kind: "person", name: said, placeId: null }), candidates: null, ...(relationship ? { relationship } : {}) };
    });
    // Several notes may have become this entry. Whoever another one names comes with that one.
    const isOfNote = (name: string) => entry.noteIds.length < 2 || isNamedIn(words, name);
    const links = part.links.filter(({ role, name }) => role === "mentioned" && isOfNote(name)).map((link) => ({ ...link, name: asSaid(link.name, mine, part.words) }));
    const fresh = buildLinks(noteId, { title: "", body: null, tags: [], notes: [], photos: [], links: links.filter(({ name }) => !isLeftOut(name, mine, decided, before)).map(mention) }, mine, decided);
    const all = (await withGuesses(tx, ownerId, [...known, ...fresh], mine, decided, before, note.day)).filter(({ link: { role, thing } }) => role === "mentioned" && !there.some(({ id }) => id === thing.id));

    await addThings(tx, ownerId, all.flatMap(({ link: { thing } }) => (thing.fresh ? [{ id: thing.id, kind: thing.kind, name: thing.name, ...thing.fresh }] : [])), "note");
    if (all.length > 0) await tx.insert(entryLinks).values(all.map(({ link }, index) => ({ entryId: entry.id, thingId: link.thing.id, role: link.role, detail: link.detail, position: 100 + index })));
    await learnWho(tx, [...known, ...all]);
    // Whoever is on an entry of yours is there because you left them there.
    const old = entry.untouched ? known.filter(({ link: { detail } }) => !detail.from).map((one) => asGuessed(one, mine, decided, before)) : [];
    doubts.push(...[...old, ...all].filter(({ key }) => !wasAsked.has(key)).flatMap((one) => guessIn(entry.id, one, mine)));
  }
  await keepDoubts(tx, ownerId, noteId, doubts, questions.length);
  await answerFromDay(tx, ownerId, note.day);
}

/** The same entries, saying the same. */
const isSame = (some: readonly PlacedEntry[], others: readonly PlacedEntry[]) => JSON.stringify(some) === JSON.stringify(others);

/**
 * Sees to one note from before, the newest first. Like `readNext`, this takes
 * the next one whoever owns it. Everything after that names the owner.
 */
export async function nameNext(db: Db, assistant: Assistant): Promise<"nothing" | "done" | "away"> {
  const waiting = and(eq(notes.readState, "done"), eq(notes.status, "used"), lt(notes.namedVersion, NAMING_VERSION), sql`exists (select 1 from entry_sources as s where s.note_id = ${notes.id})`);
  const [note] = await db.select().from(notes).where(waiting).orderBy(desc(notes.day), desc(notes.capturedAt), asc(notes.id)).limit(1);
  if (!note) return "nothing";
  const { ownerId, id } = note;
  const its = and(eq(notes.id, id), waiting);
  // That is nothing you did, so the note is as old as it was, and its day is not gone over again.
  const finish = (tx: DbOrTx) => tx.update(notes).set({ namedVersion: NAMING_VERSION, updatedAt: sql`${notes.updatedAt}` }).where(its);
  // What you delete or write anew meanwhile goes no further.
  const asking = askingWhile(assistant, async () => (await db.select({ text: notes.text }).from(notes).where(its))[0]?.text === note.text);
  try {
    const [words, before] = [await wordsOfNote(db, note), await entriesOfNote(db, id)];
    const linked = await peopleOn(db, id);
    const parts = before.map((entry) => ({
      words: wordsIn(entry, words),
      links: linked.filter(({ entryId }) => entryId === entry.id).map(({ role, detail, name }): ReadLink => ({ role, kind: "person", name, medium: null, detail })),
    }));
    const told = parts.map((part) => part.words).filter(Boolean).join("\n\n") || words;
    await mentionParts(asking, told, parts, (await namesInLog(db, ownerId)).people);
    await db.transaction(async (tx) => {
      const [now] = await tx.select().from(notes).where(its).for("update");
      // Something about it changed meanwhile, so it is looked at once more.
      if (!now || (await wordsOfNote(tx, now)) !== words || !isSame(await entriesOfNote(tx, id), before)) return;
      await putThere(tx, now, before, words, parts);
      await finish(tx);
    });
  } catch (error) {
    if (error instanceof NoLongerThere) return "done";
    if (error instanceof AssistantProblem && error.away) return "away";
    // It stays the way it is. What is written down about that is never what the note says.
    console.error("everybody in an earlier note could not be looked for:", error instanceof AssistantProblem ? (error.detail ?? error.message) : error instanceof SaveProblem ? `refused with ${error.status}` : error);
    await finish(db);
  }
  return "done";
}
