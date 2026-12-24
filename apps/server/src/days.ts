import {
  type DayChange,
  type DayDTO,
  type DaySummaryDTO,
  type DayStatus,
  formatEntryDate,
  localDay,
} from "@forget-me-not/schema";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { openQuestions } from "./assist/clarify.ts";
import { birthdaysOfNotes } from "./birthdays.ts";
import type { Db } from "./db/client.ts";
import { days, entries, entrySources, listItems, lists, notes, tags, things } from "./db/schema.ts";
import { lineAsThing, rankOffers, tickOffers } from "./lists.ts";
import { mediaForNotes, toNoteDTO } from "./notes.ts";
import { hydrateEntries } from "./queries.ts";

/** Every function here is scoped to one owner. Nothing reads or writes across accounts. */

/** An entry goes where the first of its notes was written, and one without any where it was saved. */
const inOrderOfNotes = sql`coalesce(
  (select min(n.captured_at) from entry_sources as s join notes as n on n.id = s.note_id where s.entry_id = ${entries.id}),
  ${entries.createdAt})`;

/**
 * One day: its entries in the order they were written down, what the assistant
 * was not sure about in them, and its notes, with what each became. `assistant`
 * says whether this server has a model set up at all.
 */
export async function getDay(db: Db, ownerId: string, date: string, assistant = false): Promise<DayDTO> {
  // Read the clock before the notes: whatever arrives after this moment is not on the page.
  const clock = await db.execute<{ as_of: string }>(
    sql`select to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as as_of`,
  );
  const asOf = clock.rows[0]?.as_of;
  if (!asOf) throw new Error("the database did not say what time it is");

  const [row] = await db
    .select()
    .from(days)
    .where(and(eq(days.ownerId, ownerId), eq(days.day, date)));
  const status: DayStatus = row?.status ?? "open";
  const reviewedAt = row?.reviewedAt ?? null;

  const noteRows = await db
    .select()
    .from(notes)
    .where(and(eq(notes.ownerId, ownerId), eq(notes.day, date)))
    .orderBy(asc(notes.capturedAt), asc(notes.id));
  const noteIds = noteRows.map((n) => n.id);
  const files = await mediaForNotes(db, ownerId, noteIds);

  const usedRows =
    noteIds.length > 0
      ? await db
          .select({
            noteId: entrySources.noteId,
            id: entries.id,
            title: entries.title,
            day: entries.day,
            precision: entries.datePrecision,
          })
          .from(entrySources)
          .innerJoin(entries, eq(entries.id, entrySources.entryId))
          .where(and(eq(entries.ownerId, ownerId), inArray(entrySources.noteId, noteIds)))
          .orderBy(asc(entries.createdAt), asc(entries.id))
      : [];

  // "Add Dune to my watch list" is used up by the list.
  const wishedRows =
    noteIds.length > 0
      ? await db
          .select({ noteId: listItems.noteId, item: listItems.id, line: listItems.line, id: lists.id, title: lists.name, thing: { id: things.id, kind: things.kind, name: things.name } })
          .from(listItems)
          .innerJoin(lists, eq(lists.id, listItems.listId))
          .leftJoin(things, eq(things.id, listItems.thingId))
          .where(and(eq(lists.ownerId, ownerId), inArray(listItems.noteId, noteIds)))
          .orderBy(asc(lists.createdAt), asc(lists.id), asc(listItems.position), asc(listItems.id))
      : [];
  const madeRows =
    noteIds.length > 0
      ? await db
          .select({ noteId: lists.noteId, id: lists.id, title: lists.name, tag: tags.name })
          .from(lists)
          .leftJoin(tags, eq(tags.id, lists.tagId))
          .where(and(eq(lists.ownerId, ownerId), inArray(lists.noteId, noteIds)))
          .orderBy(asc(lists.name))
      : [];

  const birthdays = await birthdaysOfNotes(db, ownerId, noteIds);

  const entryRows = await db
    .select()
    .from(entries)
    .where(and(eq(entries.ownerId, ownerId), eq(entries.day, date), eq(entries.datePrecision, "day")))
    .orderBy(asc(inOrderOfNotes), asc(entries.createdAt), asc(entries.sourceId), asc(entries.id));

  return {
    date,
    status,
    reviewedAt: reviewedAt?.toISOString() ?? null,
    asOf,
    notes: noteRows.map((note) => {
      return {
        ...toNoteDTO(note, files.get(note.id) ?? []),
        late: false,
        usedIn: [
          ...usedRows.filter(({ noteId }) => noteId === note.id).map(({ id, title, day, precision }) => ({ id, title, date: formatEntryDate(day, precision) })),
          ...madeRows.filter(({ noteId }) => noteId === note.id).map(({ id, title, tag }) => ({ id, title, date, list: true as const, made: true as const, ...(tag === null ? {} : { tag }) })),
          ...wishedRows.filter(({ noteId }) => noteId === note.id).map(({ id, title, thing, item, line }) => ({ id, title, date, list: true as const, thing: thing ?? lineAsThing(item, line), item })),
        ],
        birthdays: birthdays.filter(({ noteId }) => noteId === note.id).map(({ id, person, birthday }) => ({ id, person, birthday })),
      };
    }),
    entries: await hydrateEntries(db, ownerId, entryRows),
    asked: await openQuestions(db, ownerId, date),
    ticks: await tickOffers(db, ownerId, date),
    ranks: await rankOffers(db, ownerId, date),
    journal: row?.journal ?? null,
    assistant,
    session: null,
  };
}

/**
 * Marks a day done, for an app from before days ended by themselves. Nothing
 * else goes by it any more.
 */
export async function setDayStatus(db: Db, ownerId: string, date: string, change: DayChange): Promise<void> {
  const reviewedAt = change.status === "open" ? null : sql`now()`;
  await db
    .insert(days)
    .values({ ownerId, day: date, status: change.status, reviewedAt })
    .onConflictDoUpdate({ target: [days.ownerId, days.day], set: { status: change.status, reviewedAt, updatedAt: sql`now()` } });
}

/**
 * The day you began to keep this log: when the first note, day or entry was
 * made in it, whatever day that was about. What came in from elsewhere does
 * not count. Null when it was not used yet.
 */
export async function logSince(db: Db, ownerId: string): Promise<string | null> {
  const { rows } = await db.execute<{ since: string | null }>(sql`
    select to_char(least(
      (select min(created_at)::date from days where owner_id = ${ownerId}),
      (select min(created_at)::date from entries where owner_id = ${ownerId} and source in ('manual', 'note', 'session'))
    ), 'YYYY-MM-DD') as "since"`);
  const [note] = await db.select({ at: notes.capturedAt, timezone: notes.timezone }).from(notes).where(eq(notes.ownerId, ownerId)).orderBy(asc(notes.capturedAt)).limit(1);
  return [rows[0]?.since ?? [], note ? localDay(note.at, note.timezone) : []].flat().sort()[0] ?? null;
}

/** Days that have anything to them: notes, entries, a narration, or a decision. Newest first. */
export async function listDays(db: Db, ownerId: string, filter: { limit?: number } = {}): Promise<DaySummaryDTO[]> {
  const limit = Math.min(filter.limit ?? 30, 366);
  const result = await db.execute<DaySummaryDTO & Record<string, unknown>>(sql`
    with seen as (
      select day from notes where owner_id = ${ownerId} and status <> 'dismissed'
      union
      select day from entries where owner_id = ${ownerId} and date_precision = 'day'
      union
      select day from days where owner_id = ${ownerId} and (status <> 'open' or journal is not null)
    )
    select
      to_char(seen.day, 'YYYY-MM-DD') as "date",
      coalesce(d.status, 'open') as "status",
      (select count(*) from notes n
        where n.owner_id = ${ownerId} and n.day = seen.day and n.status <> 'dismissed')::int as "notes",
      (select count(*) from notes n
        where n.owner_id = ${ownerId} and n.day = seen.day and n.status = 'inbox')::int as "waiting",
      (select count(*) from entries e
        where e.owner_id = ${ownerId} and e.day = seen.day and e.date_precision = 'day' and e.status = 'confirmed')::int as "entries",
      (d.journal is not null) as "told"
    from seen
    left join days d on d.owner_id = ${ownerId} and d.day = seen.day
    order by seen.day desc
    limit ${limit}
  `);
  return result.rows.map((row) => ({
    date: row.date,
    status: row.status,
    notes: row.notes,
    waiting: row.waiting,
    entries: row.entries,
    told: row.told,
  }));
}
