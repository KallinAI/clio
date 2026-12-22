import {
  type DayChange,
  type DayDTO,
  type DaySummaryDTO,
  type DayStatus,
  formatPartialDate,
  type OpenDaysDTO,
} from "@clio/schema";
import { and, asc, eq, exists, gt, inArray, ne, or, sql } from "drizzle-orm";
import { readSession } from "./assist/sessions.ts";
import type { Db, DbOrTx } from "./db/client.ts";
import { days, entries, entrySources, listItems, lists, media, notes } from "./db/schema.ts";
import { rankOffers, tickOffers } from "./lists.ts";
import { mediaForNotes, toNoteDTO } from "./notes.ts";
import { hydrateEntries } from "./queries.ts";

/** Every function here is scoped to one owner. Nothing reads or writes across accounts. */

/**
 * The day's notes that have something the last review did not see: the note
 * itself, one of its files, or a recording's words got here after it. Compared
 * inside the database, where the times keep their full precision.
 */
async function lateNoteIds(db: DbOrTx, ownerId: string, date: string): Promise<Set<string>> {
  const rows = await db
    .select({ id: notes.id })
    .from(notes)
    .innerJoin(days, and(eq(days.ownerId, notes.ownerId), eq(days.day, notes.day)))
    .where(
      and(
        eq(notes.ownerId, ownerId),
        eq(notes.day, date),
        ne(notes.status, "dismissed"),
        or(
          gt(notes.createdAt, days.reviewedAt),
          exists(
            db
              .select({ id: media.id })
              .from(media)
              .where(
                and(
                  eq(media.noteId, notes.id),
                  or(gt(media.storedAt, days.reviewedAt), gt(media.transcribedAt, days.reviewedAt)),
                ),
              ),
          ),
        ),
      ),
    );
  return new Set(rows.map((r) => r.id));
}

/**
 * One day: its quick notes in the order they were captured, the entries dated
 * to it, what you wrote about it, and what the assistant last suggested.
 * `assistant` says whether this server has a model set up at all.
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
          .select({ noteId: listItems.noteId, id: listItems.id, title: lists.name })
          .from(listItems)
          .innerJoin(lists, eq(lists.id, listItems.listId))
          .where(and(eq(lists.ownerId, ownerId), inArray(listItems.noteId, noteIds)))
          .orderBy(asc(listItems.createdAt), asc(listItems.id))
      : [];

  const entryRows = await db
    .select()
    .from(entries)
    .where(and(eq(entries.ownerId, ownerId), eq(entries.day, date), eq(entries.datePrecision, "day")))
    .orderBy(asc(entries.createdAt), asc(entries.id));

  // Late means it got here after the day was last marked done. Only a reopened day has any.
  const late = status === "reopened" ? await lateNoteIds(db, ownerId, date) : new Set<string>();

  return {
    date,
    status,
    reviewedAt: reviewedAt?.toISOString() ?? null,
    asOf,
    notes: noteRows.map((note) => {
      return {
        ...toNoteDTO(note, files.get(note.id) ?? []),
        late: late.has(note.id),
        usedIn: [
          ...usedRows.map((used) => ({ ...used, date: formatPartialDate(used.day, used.precision) })),
          ...wishedRows.map((used) => ({ ...used, date })),
        ]
          .filter((used) => used.noteId === note.id)
          .map((used) => ({ id: used.id, title: used.title, date: used.date })),
      };
    }),
    entries: await hydrateEntries(db, ownerId, entryRows),
    ticks: await tickOffers(db, ownerId, date),
    ranks: await rankOffers(db, ownerId, date),
    journal: row?.journal ?? null,
    assistant,
    session: await readSession(db, ownerId, date),
  };
}

/**
 * Marks a day reviewed or skipped, or opens it again. Entries are never touched
 * by this: it only records where you stand with the day.
 *
 * What you reviewed is what was on your screen. With `asOf`, the review counts
 * from the moment that page was read, so a note that reached the server while
 * you were looking at an older page brings the day straight back as reopened.
 */
export async function setDayStatus(db: Db, ownerId: string, date: string, change: DayChange): Promise<void> {
  await db.transaction(async (tx) => {
    // The database's clock, like every arrival time this is later compared with. Never later than now.
    const reviewedAt =
      change.status === "open" ? null : change.asOf ? sql`least(${change.asOf}::timestamptz, now())` : sql`now()`;
    await tx
      .insert(days)
      .values({ ownerId, day: date, status: change.status, reviewedAt })
      .onConflictDoUpdate({
        target: [days.ownerId, days.day],
        set: { status: change.status, reviewedAt, updatedAt: sql`now()` },
      });
    if (change.status === "open") return;
    const unseen = await lateNoteIds(tx, ownerId, date);
    if (unseen.size > 0) {
      await tx
        .update(days)
        .set({ status: "reopened" })
        .where(and(eq(days.ownerId, ownerId), eq(days.day, date)));
    }
  });
}

/**
 * The days that still need looking at: every date from the first day the log
 * was used until today that is open, or was reopened by something arriving
 * late. Newest first. `today` is the date where the person is, which the
 * server cannot know by itself; it is not believed past tomorrow.
 *
 * The log's first day is when it was first used: the first quick note, the
 * first day looked at, or the first entry written in the app. Entries brought
 * in from elsewhere do not count, or a backfill reaching back years would make
 * every day since then a missed one.
 */
export async function openDays(db: Db, ownerId: string, today: string): Promise<OpenDaysDTO> {
  const result = await db.execute<{ since: string | null; days: string[] | null }>(sql`
    with bounds as (
      select
        least(
          (select min(day) from notes where owner_id = ${ownerId}),
          (select min(created_at)::date from days where owner_id = ${ownerId}),
          (select min(created_at)::date from entries where owner_id = ${ownerId} and source in ('manual', 'session'))
        ) as since,
        least(${today}::date, (now() at time zone 'utc')::date + 1) as until
    )
    select
      to_char(bounds.since, 'YYYY-MM-DD') as "since",
      (
        select json_agg(to_char(d, 'YYYY-MM-DD') order by d desc)
        from generate_series(greatest(bounds.since, bounds.until - 365), bounds.until, interval '1 day') as d
        where not exists (
          select 1 from days
          where days.owner_id = ${ownerId} and days.day = d::date and days.status in ('reviewed', 'skipped')
        )
      ) as "days"
    from bounds
  `);
  const row = result.rows[0];
  const list = row?.since ? (row.days ?? []) : [];
  return { since: row?.since ?? null, days: list, count: list.length };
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
