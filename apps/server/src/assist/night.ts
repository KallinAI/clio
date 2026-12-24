import { dayIsOver, type EntryDTO, firstWords, localDay } from "@forget-me-not/schema";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Connect } from "../connect/connections.ts";
import { distance, SAME_SPOT_M } from "../connect/stops.ts";
import type { Db, DbOrTx } from "../db/client.ts";
import { asked, days, entries, notes } from "../db/schema.ts";
import { isUntouched } from "../placing.ts";
import { hydrateEntries } from "../queries.ts";
import { townIds } from "../things.ts";
import { lookAround, RECENT_DAYS } from "./around.ts";
import { answerFromDay } from "./clarify.ts";
import { keepDoubts } from "./doubts.ts";
import { joinEntries } from "./join.ts";
import { type Assistant, AssistantProblem } from "./provider.ts";
import { type Told, whichTogether } from "./together.ts";

/**
 * Once a day is over, the assistant goes over it as a whole: notes about one
 * and the same thing become one entry, and names that were open are settled
 * where the rest of the day says who was meant. After that it looks at the
 * photos and the calendar of that day for who was there and where (around.ts).
 * Nobody has to open the day for that.
 *
 * What was changed since the last time is the list of work: a day whose notes
 * are newer than its `gone_over_at`. So a note that comes late has its day gone
 * over again, and nothing is forgotten by a restart.
 */

/** Someone may still be writing about that day. */
const QUIET_MS = 10 * 60_000;
/** More questions than this about what belongs together are no help. */
const MOST_PAIRS = 3;
/** Photos without words belong to what was written there within this time, or right then when it is not known where they were taken. */
const PHOTO_HOURS = 2;
const PHOTO_HOURS_ANYWHERE = 0.5;

interface DayEntry extends Told {
  id: string;
  title: string | null;
  untouched: boolean;
  /** One of its notes was taken out of an entry before, or is to stay in its own words. */
  alone: boolean;
  spot: { latitude: number; longitude: number } | null;
  hour: number | null;
}

/** By the clock where it was written: "19:05". Null when that was another day. */
function clockOf(entry: EntryDTO, day: string): string | null {
  const [note] = entry.sources.notes;
  if (!note) return null;
  const at = new Date(note.capturedAt);
  if (localDay(at, note.timezone) !== day) return null;
  try {
    return new Intl.DateTimeFormat("en-GB", { timeZone: note.timezone, hour: "2-digit", minute: "2-digit" }).format(at);
  } catch {
    return at.toISOString().slice(11, 16);
  }
}

/** The entries of a day that came from notes, in the order those were written. */
async function entriesOfDay(db: DbOrTx, ownerId: string, day: string): Promise<DayEntry[]> {
  const rows = await db
    .select({ row: entries, untouched: isUntouched })
    .from(entries)
    .where(and(eq(entries.ownerId, ownerId), eq(entries.day, day), eq(entries.datePrecision, "day"), eq(entries.status, "confirmed"), sql`exists (select 1 from entry_sources as s where s.entry_id = ${entries.id} and s.note_id is not null)`))
    .orderBy(sql`(select min(n.captured_at) from entry_sources as s join notes as n on n.id = s.note_id where s.entry_id = ${entries.id})`, asc(entries.createdAt), asc(entries.sourceId), asc(entries.id));
  const its = await hydrateEntries(db, ownerId, rows.map(({ row }) => row));
  const noteIds = its.flatMap(({ sources }) => sources.notes.map(({ id }) => id));
  const towns = await townIds(db, ownerId);
  const left = noteIds.length === 0 ? [] : await db.select({ id: notes.id }).from(notes).where(and(inArray(notes.id, noteIds), sql`(${notes.alone} or ${notes.readState} = 'off')`));
  return its.map((entry, at) => {
    const time = clockOf(entry, day);
    const [hour = 0, minute = 0] = (time ?? "").split(":").map(Number);
    const spot = time ? entry.sources.notes.map(({ location }) => location).find((location) => location !== null) : null;
    return {
      id: entry.id,
      title: entry.title,
      at: time,
      hour: time ? hour + minute / 60 : null,
      words: [entry.title, entry.body].filter(Boolean).join("\n"),
      // Whoever only comes up in both does not make them one.
      links: entry.links.filter(({ role }) => role !== "mentioned").map(({ role, thing, detail }) => ({ role, name: thing.name, medium: detail.medium, isTown: towns.has(thing.id) })),
      noteIds: entry.sources.notes.map(({ id }) => id),
      untouched: rows[at]?.untouched ?? false,
      alone: entry.sources.notes.some(({ id }) => left.some((one) => one.id === id)),
      spot: spot ? { latitude: spot.lat, longitude: spot.lng } : null,
    };
  });
}

/** What a photo without words was taken at: whatever was written closest to it, there or right then. */
function whereTaken(photo: DayEntry, others: readonly DayEntry[]): DayEntry | undefined {
  const { hour, spot } = photo;
  if (hour === null) return undefined;
  const away = (other: DayEntry) => Math.abs((other.hour ?? Number.POSITIVE_INFINITY) - hour);
  return others
    .filter((other) => other.words !== "" && (spot && other.spot ? distance(spot, other.spot) <= SAME_SPOT_M && away(other) <= PHOTO_HOURS : away(other) <= PHOTO_HOURS_ANYWHERE))
    .sort((a, b) => away(a) - away(b))[0];
}

/** Whether you were asked about these two before and did not say that they are one. */
async function saidApart(tx: DbOrTx, ownerId: string, day: string): Promise<(a: DayEntry, b: DayEntry) => boolean> {
  const before = await tx
    .select({ noteId: asked.noteId, about: asked.about })
    .from(asked)
    .innerJoin(notes, eq(notes.id, asked.noteId))
    .where(and(eq(asked.ownerId, ownerId), eq(asked.kind, "same"), eq(notes.day, day), sql`(${asked.state} <> 'open' and ${asked.answer} is distinct from 'yes')`));
  const isPair = (a: DayEntry, b: DayEntry) => before.some(({ noteId, about }) => a.noteIds.includes(noteId) && b.noteIds.some((id) => about.same?.noteIds.includes(id)));
  return (a, b) => isPair(a, b) || isPair(b, a);
}

export interface WentOver {
  /** Entries that were put together from several. */
  joined: number;
  /** Questions about whether two are one. */
  asked: number;
  /** Names the rest of the day settled. */
  named: number;
}

/** Goes over one day. "changed" when something about it changed meanwhile: then nothing was done, and it is still to do. */
export async function goOver(db: Db, assistant: Assistant, ownerId: string, day: string): Promise<WentOver | "changed"> {
  // A little earlier than now, for a note whose save began before this and ends after it.
  const clock = await db.execute<{ at: string }>(sql`select (clock_timestamp() - interval '1 minute')::text as at`);
  const began = clock.rows[0]?.at;
  const before = await entriesOfDay(db, ownerId, day);
  const told = before.filter(({ words, alone }) => words !== "" && !alone);
  const together = told.some(({ untouched }) => untouched) ? await whichTogether(assistant, told) : { groups: [], unsure: [] };
  const groups = together.groups.map((group) => group.flatMap((at) => told[at] ?? []));
  for (const photo of before.filter(({ words, alone, untouched }) => words === "" && !alone && untouched)) {
    const main = whereTaken(photo, told);
    const group = groups.find((its) => main && its.includes(main));
    if (group) group.push(photo);
    else if (main?.untouched) groups.push([main, photo]);
  }

  return db.transaction(async (tx) => {
    // Its notes first, like everything else that changes their entries.
    await tx.select({ id: notes.id }).from(notes).where(and(eq(notes.ownerId, ownerId), eq(notes.day, day))).orderBy(asc(notes.id)).for("update");
    if (JSON.stringify(await entriesOfDay(tx, ownerId, day)) !== JSON.stringify(before)) return "changed";
    const areApart = await saidApart(tx, ownerId, day);
    const went: WentOver = { joined: 0, asked: 0, named: 0 };
    const became = new Map<string, string>();
    const pairs = together.unsure.flatMap(([a, b]): [DayEntry, DayEntry][] => {
      const [earlier, later] = [told[a], told[b]];
      return earlier && later ? [[earlier, later]] : [];
    });
    for (const group of groups) {
      const inOrder = before.filter((one) => group.includes(one));
      const its: DayEntry[] = [];
      for (const one of inOrder) if (one.untouched && !its.some((other) => areApart(other, one))) its.push(one);
      const main = its.length > 1 ? await joinEntries(tx, ownerId, its.map(({ id }) => id)) : null;
      if (main) {
        went.joined += 1;
        for (const { id } of its) became.set(id, main);
      }
      // One that is yours is not changed without asking.
      const [first] = its;
      for (const yours of inOrder.filter(({ untouched }) => !untouched)) if (first) pairs.push(before.indexOf(yours) < before.indexOf(first) ? [yours, first] : [first, yours]);
    }
    for (const [earlier, later] of pairs) {
      const [one, other] = [earlier, later].map(({ id }) => became.get(id) ?? id);
      const [noteId] = later.noteIds;
      if (went.asked >= MOST_PAIRS || !one || !other || one === other || !noteId || areApart(earlier, later)) continue;
      const text = `Is this about the same thing as "${firstWords(earlier.title ?? earlier.words)}"?`;
      const choices = [{ value: "yes", label: "Yes, make it one" }, { value: "no", label: "No, two things" }];
      await keepDoubts(tx, ownerId, noteId, [{ kind: "same", entryId: other, text, choices, about: { same: { entryId: one, noteIds: [...earlier.noteIds] } } }]);
      went.asked += 1;
    }
    went.named = await answerFromDay(tx, ownerId, day);
    // Whatever is new in it is worth a look at its photos, without waiting for the next try.
    const over = { goneOverAt: sql`${began}::timestamptz`, lookTries: 0, lookNextAt: null };
    await tx
      .insert(days)
      .values({ ownerId, day, ...over })
      // Not something you did to the day, so an import of it can still be undone.
      .onConflictDoUpdate({ target: [days.ownerId, days.day], set: { ...over, updatedAt: sql`${days.updatedAt}` } });
    return went;
  });
}

/** Days that are over, were changed since the assistant last went over them, and have nothing left to read. The oldest first. */
export async function daysToGoOver(db: DbOrTx, { now = new Date(), quietMs = QUIET_MS, ownerId }: { now?: Date; quietMs?: number; ownerId?: string } = {}): Promise<{ ownerId: string; day: string }[]> {
  const found = await db.execute<{ owner_id: string; day: string; timezone: string }>(sql`
    select n.owner_id, n.day::text as day, (array_agg(n.timezone order by n.captured_at desc))[1] as timezone
    from notes as n left join days as d on d.owner_id = n.owner_id and d.day = n.day
    where n.status <> 'dismissed' ${ownerId ? sql`and n.owner_id = ${ownerId}` : sql``}
    group by n.owner_id, n.day, d.gone_over_at
    having bool_and(n.read_state <> 'waiting')
      and max(n.updated_at) > coalesce(d.gone_over_at, '-infinity')
      and max(n.updated_at) <= ${new Date(now.getTime() - quietMs)}
    order by n.day, n.owner_id`);
  return found.rows.filter(({ day, timezone }) => dayIsOver(day, timezone, now)).map(({ owner_id, day }) => ({ ownerId: owner_id, day }));
}

/**
 * Days that the assistant went over and whose photos and calendar are still to
 * be looked at, the newest first: after each time it went over one, when a
 * connection or who somebody is was changed, and for a while now and then all
 * the same, since photos often arrive days later. The older the day, the less
 * often. One with a note from a moment ago waits until that is gone over too,
 * unless `evenNow`.
 *
 * One where Immich or a calendar did not answer comes up until they do, however
 * old it is, each time after a longer wait. Those that nobody tried yet come
 * first, and then whichever waited longest: a calendar that is gone for good
 * must not keep the other days from getting their photos.
 */
export async function daysToLookAround(db: DbOrTx, { now = new Date(), ownerId, evenNow = false }: { now?: Date; ownerId?: string; evenNow?: boolean } = {}): Promise<{ ownerId: string; day: string }[]> {
  const at = sql`${now.toISOString()}::timestamptz`;
  const found = await db.execute<{ owner_id: string; day: string }>(sql`
    select d.owner_id, d.day::text as day from days as d
    where d.gone_over_at is not null ${ownerId ? sql`and d.owner_id = ${ownerId}` : sql``}
      and (d.looked_around_at is null or d.looked_around_at < d.gone_over_at or d.look_next_at is not null
        or (d.day > ${at}::date - ${RECENT_DAYS}::int and d.looked_around_at < ${at} - greatest(${at}::date - d.day, 1) * interval '1 hour'))
      ${evenNow ? sql`` : sql`and (d.look_next_at is null or d.look_next_at <= ${at})`}
      and exists (select 1 from connector_accounts as c where c.owner_id = d.owner_id)
      ${evenNow ? sql`` : sql`and not exists (select 1 from notes as n where n.owner_id = d.owner_id and n.day = d.day and n.status <> 'dismissed' and n.updated_at > d.gone_over_at)`}
    order by d.look_next_at nulls first, d.day desc, d.owner_id`);
  return found.rows.map(({ owner_id, day }) => ({ ownerId: owner_id, day }));
}

export interface Nights {
  stop(): Promise<void>;
}

/** Looks every so often for a day to go over. Most come up at four in the morning, and one you add to later a while after that. */
export function startNights(options: { db: Db; assistant: Assistant; connect: Connect; everyMs?: number; log?: (line: string) => void }): Nights {
  const { db, assistant, connect, everyMs = QUIET_MS, log = console.log } = options;
  /** A day that cannot be gone over is left alone after a few tries, until the server starts again. */
  const failed = new Map<string, number>();
  let running: Promise<void> | null = null;
  let stopped = false;

  /** Does something with each of some days in turn, until it says that there is no point in going on for that owner. */
  async function each(what: string, all: readonly { ownerId: string; day: string }[], work: (ownerId: string, day: string) => Promise<boolean>) {
    const left = new Set<string>();
    for (const { ownerId, day } of all) {
      const key = `${what} ${ownerId} ${day}`;
      if (stopped || left.has(ownerId) || (failed.get(key) ?? 0) >= 3) continue;
      try {
        if (!(await work(ownerId, day))) left.add(ownerId);
      } catch (error) {
        failed.set(key, (failed.get(key) ?? 0) + 1);
        log(`A day could not be ${what}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }

  async function look() {
    let isAway = false;
    await each("gone over", await daysToGoOver(db), async (ownerId, day) => {
      if (isAway) return false;
      try {
        await goOver(db, assistant, ownerId, day);
      } catch (error) {
        // Without the model there is nothing to go over a day with. The next look tries again.
        if (!(error instanceof AssistantProblem && error.away)) throw error;
        isAway = true;
      }
      return true;
    });
    // One that could not be looked at is not worth the wait for all the others. They come up again.
    await each("held against photos and calendar", await daysToLookAround(db), async (ownerId, day) => !(await lookAround(db, connect, ownerId, day)).isAway);
  }

  const timer = setInterval(() => {
    running ??= look()
      .catch((error) => log(`Looking for days to go over failed: ${error instanceof Error ? error.message : String(error)}`))
      .finally(() => (running = null));
  }, everyMs);
  timer.unref();
  return {
    async stop() {
      stopped = true;
      clearInterval(timer);
      await running;
    },
  };
}
