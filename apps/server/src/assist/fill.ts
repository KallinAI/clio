import { type CheckedEntry, entrySave, type HeldUpDTO, type ReadLink } from "@forget-me-not/schema";
import { and, eq, ne, sql } from "drizzle-orm";
import type { Db, DbOrTx } from "../db/client.ts";
import { asked, notes } from "../db/schema.ts";
import { saveEntry } from "../entries.ts";
import { lookNext } from "../older.ts";
import { dropEntries, dropUnused, entriesOfNote, namedInAnswers, partOf, thingsIn, wordsOfNote } from "../placing.ts";
import { shownIn } from "../shown.ts";
import { SaveProblem } from "../things.ts";
import type { Save } from "./change.ts";
import { answerFromDay, applyAnswers, decisions } from "./clarify.ts";
import { tieDetails } from "./details.ts";
import { askGaps, askMedium, askWhich, type Doubt, guessIn, keepDoubts, oftenWith, placesAround } from "./doubts.ts";
import { BLANK } from "./fromPhotos.ts";
import { asSaid, isLeftOut, learnWho, namesBefore, withGuesses } from "./guess.ts";
import { filledOf, knownThings, listsOf, namesInLog, tagsInUse } from "./known.ts";
import { READ_WELL } from "./longNote.ts";
import { type BuiltLink, buildLinks, freshId, type KnownThing, nearlyCalled, norm, placeIn, resolveName } from "./match.ts";
import { nameNext, NAMING_VERSION } from "./nameEarlier.ts";
import { seeToLists } from "./onLists.ts";
import { askingWhile, type Assistant, AssistantProblem, NoLongerThere, type Trouble } from "./provider.ts";
import { type NotePart, type NoteReading, readNote } from "./readNote.ts";
import { seeToBirthdays } from "./seeToBirthdays.ts";
import { withStarters } from "./wishDrafts.ts";
import { asOne, namedByPhotos, withShown } from "./withPhotos.ts";

/**
 * Fills in the entries that notes are: who, where and what, from your words.
 *
 * The list of work is the notes table itself: a note whose `read_state` is
 * "waiting". Nothing is queued anywhere else, so a note cannot be forgotten by
 * a restart or a crash. What a model makes of it goes through the same save as
 * an entry of yours, and never over one that you changed.
 */

type NoteRow = typeof notes.$inferSelect;

/**
 * Goes up by one when notes are read noticeably better than before. Recent ones
 * are then read again, as long as nobody has changed what came of them.
 */
export const READING_VERSION = 11;
/**
 * What each version is better at says which notes that is about: 9 at long notes, 10 at several presents in one note, and
 * 11 at the people a short note names in passing. The rest stay as they are.
 */
const [BEFORE_LONG, BEFORE_SEVERAL] = [8, 9];
/** How far back that goes, in days. What stands in the log for longer has been seen. */
const READ_AGAIN_DAYS = 14;

/** A note nothing can be made of is left alone after this many tries. It stays an entry in your words. */
export const MOST_TRIES = 3;
/** A try that has not finished after this long is taken to have died, and the note is picked up again. */
const CLAIM_MS = 8 * 60_000;

/** A link the way the names in it are matched to the log. */
const asChecked = ({ role, kind, name, medium, detail, isTown, isPublic, relationship }: ReadLink): CheckedEntry["links"][number] => ({
  ...BLANK,
  role,
  kind,
  name,
  workMedium: medium,
  medium: detail.medium === "unknown" ? null : (detail.medium ?? null),
  reaction: detail.reaction ?? null,
  progress: detail.progress ?? null,
  season: detail.season ?? null,
  episodes: detail.episodes ?? null,
  ...(isTown ? { isTown } : {}),
  ...(isPublic ? { isPublic } : {}),
  ...(relationship ? { relationship } : {}),
});

/** Whoever you name about old photos was there with you, unless your words say otherwise. */
const wasThere = (part: NotePart): NotePart => ({
  ...part,
  links: part.links.map((link) => (link.role === "with" && (!link.detail.medium || link.detail.medium === "unknown") ? { ...link, detail: { ...link.detail, medium: "in_person" } } : link)),
});

const isPerson = ({ role, kind }: Pick<ReadLink, "role" | "kind">) => role === "with" || (role === "mentioned" && kind === "person");

/** One part of a note as an entry to save, and what it leaves to ask about names. */
function drafted(note: NoteRow, entryId: string, { title, body, tags, details }: NotePart, built: readonly BuiltLink[], mine: readonly KnownThing[], decided: Record<string, string>) {
  const doubts: Doubt[] = [];
  const at = placeIn(built);
  const placeId = at?.link.thing.id ?? null;
  const isHeld = Boolean(at?.candidates);
  const sure = built.filter(({ link, candidates }) => !candidates && !(isHeld && link.thing.kind === "dish"));
  for (const one of built) {
    const { link, key, candidates, nearly } = one;
    const { id, kind, name, fresh } = link.thing;
    doubts.push(...guessIn(entryId, one, mine));
    if (!candidates) continue;
    // What was eaten there waits for the place, since a dish belongs to one.
    const dishes = id === placeId ? built.filter((one) => one.link.thing.kind === "dish").map((one) => ({ role: one.link.role, name: one.link.thing.name, detail: one.link.detail })) : [];
    if (isHeld && kind === "dish") continue;
    const detail = link.role === "with" && !link.detail.medium ? { ...link.detail, medium: "unknown" as const } : link.detail;
    const about = { link: { role: link.role, kind, name, key, placeId: kind === "dish" ? placeId : null, data: fresh?.data ?? {}, detail } };
    doubts.push(askWhich(entryId, { ...about, ...(nearly ? { nearly } : {}), ...(dishes.length > 0 ? { dishes } : {}) }, candidates));
  }
  const unsaid = sure.filter(({ link }) => link.role === "with" && !link.detail.medium);
  if (unsaid.length > 0) doubts.push(askMedium(entryId, unsaid.map(({ link: { thing }, said, guess }) => ({ id: thing.id, name: guess ? said : thing.name }))));

  const newThings = new Map(
    sure.flatMap(({ link: { thing } }) =>
      thing.fresh ? [[thing.id, { id: thing.id, kind: thing.kind, name: thing.name, ...thing.fresh, ...(thing.kind === "dish" && placeId ? { placeId } : {}) }] as const] : [],
    ),
  );
  const save = entrySave.parse({
    date: note.day,
    title,
    body,
    tags: [...note.tagsOn, ...tags.filter((tag) => !note.tagsOff.some((off) => norm(off) === norm(tag)))].slice(0, 30),
    links: sure.slice(0, 60).map(({ link: { role, detail, thing } }) => ({ role, thingId: thing.id, detail: role === "with" && !detail.medium ? { ...detail, medium: "unknown" } : detail })),
    newThings: [...newThings.values()],
    noteIds: [note.id],
    tagValues: tieDetails(details, sure, mine, decided),
  });
  return { save, doubts };
}

/** Makes entries of a note the way it was read, in place of the one in its own words. */
async function apply(tx: DbOrTx, note: NoteRow, words: string, reading: NoteReading): Promise<void> {
  const { ownerId, id: noteId } = note;
  // About old photos it is one entry with them, however much it tells.
  const shown = await shownIn(tx, ownerId, noteId);
  const read = shown ? reading.parts.map(wasThere) : reading.parts;
  const its = await entriesOfNote(tx, noteId);
  // You were quicker, or it is part of an entry with other notes: that stays as it is.
  if (its.length === 0 || its.some((entry) => !entry.untouched || entry.noteIds.length > 1)) return;
  const answered = await decisions(tx, ownerId, note.day);
  const keep = await namedInAnswers(tx, [noteId]);
  const had = [...(await thingsIn(tx, its.map(({ id }) => id))), ...keep];
  // What it asked for on a list was seen to the first time. You may have taken it off again since.
  const isAgain = note.readVersion > 0;
  await tx.delete(asked).where(and(eq(asked.noteId, noteId), eq(asked.state, "open"), isAgain ? sql`not ${asked.about} ?| array['wish', 'wishes', 'make', 'item']` : undefined));
  if (isAgain && read.length === 0) return;

  const doubts: Doubt[] = [];
  const asking = { ownerId, noteId, entryId: its[0]?.id ?? null, onlyList: !shown && (read.length === 0 || reading.onlyList) };
  const seen = isAgain ? null : await seeToLists(tx, asking, reading, answered);
  doubts.push(...(seen?.doubts ?? []));
  if (read.length === 0) {
    // Nothing in it but what is on a list now. As long as something is not, or there are photos, it stays an entry.
    if (seen?.done && !shown) {
      await dropEntries(tx, its.map(({ id }) => id));
      await dropUnused(tx, ownerId, had);
    }
    await keepDoubts(tx, ownerId, noteId, doubts);
    return;
  }

  const mine = await knownThings(tx, ownerId);
  const before = await namesBefore(tx, ownerId);
  // By the names the note has for them, since that is what there is to ask about.
  const named = read.map((part) => ({ ...part, links: part.links.map((link) => (isPerson(link) ? { ...link, name: asSaid(link.name, mine, part.words || words) } : link)) }));
  const decided = shown ? namedByPhotos(shown, named, mine, answered) : answered;
  const parts = named.map((part) => ({ ...part, links: part.links.filter((link) => !isPerson(link) || !isLeftOut(link.name, mine, decided, before)) }));
  const around = { often: await oftenWith(tx, ownerId, mine), places: await placesAround(tx, ownerId, note, mine) };
  const gaps: Doubt[] = [];
  const kept: string[] = [];
  const saves: Save[] = [];
  for (const [at, part] of parts.entries()) {
    const entryId = its[shown ? 0 : at]?.id ?? freshId(noteId, `entry|${at + 1}`);
    const entry: CheckedEntry = { title: part.title ?? "", body: part.body, tags: [], notes: [], photos: [], links: part.links.map(asChecked) };
    const links = buildLinks(noteId, entry, mine, decided);
    const placeId = placeIn(links)?.link.thing.id ?? null;
    const near = links.map((one): BuiltLink => {
      const { fresh, kind, name } = one.link.thing;
      if (!fresh || fresh.allowSameName || one.candidates || one.isTown || kind === "person") return one;
      const nearly = nearlyCalled(mine, { kind, name, placeId: kind === "dish" ? placeId : null });
      return nearly.length > 0 ? { ...one, candidates: nearly, nearly: true } : one;
    });
    const built = await withGuesses(tx, ownerId, near, mine, decided, before, note.day);
    const { save, doubts: names } = drafted(note, entryId, part, built, mine, decided);
    doubts.push(...names);
    await learnWho(tx, built);
    if (shown) {
      // The photos say who was there and where, so there is no more to ask.
      saves.push(save);
      continue;
    }
    await saveEntry(tx, ownerId, entryId, save, { sourceId: partOf(noteId, at), keep });
    kept.push(entryId);
    // Whoever comes up in it is the first guess at who "we" are.
    const comesUp = built.flatMap(({ link }) => (link.role === "mentioned" ? (mine.find(({ id, kind, isPublic }) => id === link.thing.id && kind === "person" && !isPublic) ?? []) : []));
    const setAside = part.setAside.flatMap((name) => {
      const found = resolveName(mine, { kind: "person", name, placeId: null }, undefined);
      return found.type === "known" ? [found.thing] : found.type === "unsure" ? found.candidates : [];
    });
    gaps.push(...askGaps({ entryId, part, links: built }, { ...around, often: [...new Set([...comesUp, ...setAside, ...around.often])].slice(0, 4) }));
  }
  const [first, ...others] = saves;
  if (shown && first && its[0]) {
    await saveEntry(tx, ownerId, its[0].id, withShown(asOne([first, ...others], words), shown), { sourceId: partOf(noteId, 0), keep });
    kept.push(its[0].id);
  }
  await dropEntries(tx, its.map(({ id }) => id).filter((id) => !kept.includes(id)));
  await applyAnswers(tx, ownerId, noteId, kept);
  await dropUnused(tx, ownerId, had);
  await keepDoubts(tx, ownerId, noteId, [...doubts, ...gaps.slice(0, 1)]);
  await answerFromDay(tx, ownerId, note.day);
}

/** Puts recent notes that an older version read back in line, once, when the server starts. Says how many. */
export async function readBetter(db: DbOrTx): Promise<number> {
  const howLong = sql`(
    select sum(array_length(regexp_split_to_array(trim(said.words), '\\s+'), 1)) from (select n.text as words union all select m.transcript from media as m where m.note_id = n.id) as said
  )`;
  const again = await db.execute(sql`
    update notes as n set read_state = 'waiting', read_attempts = 0, read_next_at = null, read_error = null
    where n.read_state = 'done' and n.read_version < ${READING_VERSION} and n.status = 'used' and n.day >= current_date - ${READ_AGAIN_DAYS}::int
      and exists (
        select 1 from entry_sources as s
        where s.note_id = n.id and (
          n.read_version <= ${BEFORE_LONG}
          or ${howLong} <= ${READ_WELL}
          or (n.read_version <= ${BEFORE_SEVERAL} and exists (
            select 1 from tagging_values as v join tag_details as d on d.id = v.detail_id
            where v.target_type = 'entry' and v.target_id = s.entry_id and d.id = (select f.id from tag_details as f where f.tag_id = d.tag_id order by f.position, f.id limit 1)
              and exists (select 1 from tag_details as f where f.tag_id = d.tag_id and f.id <> d.id)
            group by v.detail_id having count(*) > 1
          ))
        )
      )
      and not exists (
        select 1 from entry_sources as s join entries as e on e.id = s.entry_id
        where s.note_id = n.id and (e.clio_at is distinct from e.updated_at or (select count(*) from entry_sources as o where o.entry_id = e.id and o.note_id is not null) > 1)
      )`);
  return again.rowCount ?? 0;
}

/** Whether a note (`n`) is waiting for a model. One with a recording waits for its words first, but not for ever: the phone may never send it. */
const isUnread = (now: Date) => sql`
  n.read_state = 'waiting' and n.status <> 'dismissed' and not exists (
    select 1 from media as m
    where m.note_id = n.id and m.kind = 'audio' and (m.stored_at is null or m.transcript_state = 'waiting') and n.created_at > ${now}::timestamptz - interval '1 day'
  )`;

export type ReadOutcome =
  /** No note is waiting right now. */
  | "nothing"
  | "done"
  /** Nothing could be made of the answer. It will be tried again, up to the limit. */
  | "unusable"
  /** The model cannot be reached. Stop for now. */
  | "away";

/**
 * Reads one waiting note, if there is one.
 *
 * This is the one place that looks across accounts: it takes the oldest waiting
 * note whoever owns it. Everything after that names the owner.
 */
export async function readNext(db: Db, assistant: Assistant, now: Date = new Date()): Promise<ReadOutcome> {
  // Claim it by pushing its next-try time out, so that two workers never get the same note.
  const claimed = await db.execute<{ id: string }>(sql`
    update notes set read_next_at = ${new Date(now.getTime() + CLAIM_MS)}
    where id = (
      select n.id from notes as n
      where ${isUnread(now)} and (n.read_next_at is null or n.read_next_at <= ${now})
      order by n.created_at, n.captured_at, n.id
      limit 1
      for update skip locked
    )
    returning id
  `);
  const id = claimed.rows[0]?.id;
  if (!id) return "nothing";
  const [note] = await db.select().from(notes).where(eq(notes.id, id));
  if (!note) return "done";
  const waiting = and(eq(notes.id, id), eq(notes.readState, "waiting"), ne(notes.status, "dismissed"));
  // Reading it takes several requests. What you delete or write anew meanwhile goes no further.
  const asking = askingWhile(assistant, async () => (await db.select({ text: notes.text }).from(notes).where(waiting))[0]?.text === note.text);
  const finish = { readState: "done" as const, readVersion: READING_VERSION, namedVersion: NAMING_VERSION, readAttempts: 0, readNextAt: null, readError: null };

  try {
    const words = await wordsOfNote(db, note);
    // A photo says nothing to read.
    if (words === "") {
      await db.update(notes).set(finish).where(waiting);
      return "done";
    }
    const [names, own] = [await namesInLog(db, note.ownerId), await listsOf(db, note.ownerId)];
    const aboutPhotos = (await shownIn(db, note.ownerId, note.id)) !== null;
    const reading = await readNote(asking, { date: note.day, text: words, aboutPhotos }, { ...names, lists: withStarters(own), filled: await filledOf(db, note.ownerId), inUse: await tagsInUse(db, note.ownerId) });
    await db.transaction(async (tx) => {
      const [now] = await tx.select().from(notes).where(waiting).for("update");
      // It was deleted meanwhile, or its words changed. Then it is still waiting, and read again.
      if (!now || (await wordsOfNote(tx, now)) !== words) return;
      await apply(tx, now, words, reading);
      // Whoever only the rest of the day says is meant is a guess, and a page is no place for one.
      await seeToBirthdays(tx, now, words, await decisions(tx, now.ownerId, now.day, { guesses: false }));
      await tx.update(notes).set(finish).where(eq(notes.id, id));
    });
    return "done";
  } catch (error) {
    if (error instanceof NoLongerThere) return "done";
    const message = error instanceof AssistantProblem ? (error.detail ?? error.message) : error instanceof Error ? error.message : String(error);
    if (error instanceof AssistantProblem && error.away) {
      await db.update(notes).set({ readNextAt: new Date(now.getTime() + 60_000), readError: message }).where(waiting);
      return "away";
    }
    if (!(error instanceof AssistantProblem || error instanceof SaveProblem)) console.error("a note could not be filled in:", error);
    const attempts = note.readAttempts + 1;
    await db
      .update(notes)
      .set({ readState: attempts >= MOST_TRIES ? "failed" : "waiting", readAttempts: attempts, readNextAt: attempts >= MOST_TRIES ? null : new Date(now.getTime() + attempts * 60_000), readError: message })
      .where(waiting);
    return "unusable";
  }
}

/** Why the model cannot be asked, and since when. */
export interface ModelTrouble {
  why: Trouble;
  since: Date;
}

/** What is wrong, and what somebody has to do about it where that is needed. */
const WRONG: Record<Trouble, string> = {
  key: "The key for the model was turned down. Put one that works into the settings on the server.",
  credit: "The account that pays for the model has no credit left, or has reached its spending limit. Add credit or raise the limit there.",
  model: "The model named in the settings on the server was not found. Put its name right there.",
  busy: "The model is busy.",
  away: "The server cannot reach the model.",
};
/** What goes by itself has mostly gone after this long, and until then there is nothing to say. */
const GOES_BY_MS = 5 * 60_000;
const goesBy = ({ why, since }: ModelTrouble, now: Date) => (why === "busy" || why === "away") && now.getTime() - since.getTime() < GOES_BY_MS;

/** How many notes of somebody's wait to be filled in, and what to tell them about it. */
export async function heldUp(db: Db, ownerId: string, trouble: ModelTrouble | null, now: Date = new Date()): Promise<HeldUpDTO> {
  const found = await db.execute<{ waiting: number }>(sql`select count(*)::int as waiting from notes as n where n.owner_id = ${ownerId} and ${isUnread(now)}`);
  return { waiting: found.rows[0]?.waiting ?? 0, problem: trouble && !goesBy(trouble, now) ? WRONG[trouble.why] : null };
}

export interface NoteReader {
  /** Call when a note has arrived or got its words, so it is not left until the next check. */
  nudge(): void;
  /** Resolves once nothing is being read. For tests, and for shutting down. */
  idle(): Promise<void>;
  /** Why the model cannot be asked, going by the last time it was. Kept only here: after a restart the first note finds out anew. */
  trouble(): ModelTrouble | null;
  stop(): Promise<void>;
}

/**
 * Works through waiting notes one at a time (the graphics card is shared),
 * checking again every so often for ones that became due. While none is waiting,
 * it sees to notes from before everybody in them was looked for, and then to
 * entries from before a tag was there that fits them.
 */
export function startNoteReader(options: { db: Db; assistant: Assistant; everyMs?: number; log?: (line: string) => void }): NoteReader {
  const { db, assistant, everyMs = 30_000, log = console.log } = options;
  let running: Promise<void> | null = null;
  let again = false;
  let stopped = false;
  let trouble: ModelTrouble | null = null;
  const answers = () => {
    if (trouble) log("The model answers again.");
    trouble = null;
  };
  const asking: Assistant = {
    ...assistant,
    async extract(request) {
      try {
        const reply = await assistant.extract(request);
        answers();
        return reply;
      } catch (error) {
        if (error instanceof AssistantProblem && error.trouble) {
          // Say it once, not every half minute.
          if (trouble?.why !== error.trouble) log(`The model cannot be asked, so notes wait until it can. ${error.message}`);
          trouble = { why: error.trouble, since: trouble?.since ?? new Date() };
        } else if (error instanceof AssistantProblem) answers();
        throw error;
      }
    },
  };

  async function drain() {
    while (!stopped) {
      const read = await readNext(db, asking);
      const named = read === "nothing" ? await nameNext(db, asking) : read;
      const outcome = named === "nothing" ? await lookNext(db, asking) : named;
      if (outcome === "nothing" || outcome === "away") return;
    }
  }

  function kick() {
    if (stopped) return;
    if (running) {
      again = true;
      return;
    }
    running = drain()
      .catch((error) => log(`Looking for notes to fill in failed: ${error instanceof Error ? error.message : String(error)}`))
      .finally(() => {
        running = null;
        if (again) {
          again = false;
          kick();
        }
      });
  }

  const timer = setInterval(kick, everyMs);
  timer.unref();
  kick();

  return {
    nudge: kick,
    async idle() {
      while (running) await running;
    },
    trouble: () => trouble,
    async stop() {
      stopped = true;
      clearInterval(timer);
      await running;
    },
  };
}
