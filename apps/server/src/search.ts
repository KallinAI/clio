import { type EntryDTO, formatEntryDate, type LogAllDTO, type LogDTO, type LogFiltersDTO, type LogQuery, MOST_PICKED, type TextHit } from "@forget-me-not/schema";
import { and, desc, eq, exists, gte, isNotNull, lte, ne, notInArray, or, type SQL, sql } from "drizzle-orm";
import { type AnyPgColumn, alias } from "drizzle-orm/pg-core";
import { words } from "./assist/match.ts";
import type { Db } from "./db/client.ts";
import { days, entries, entryLinks, entryWords, listItems, lists, logWords, media, notes, taggings, taggingValues, tags, things } from "./db/schema.ts";
import { listLists } from "./lists.ts";
import { dishPlace, hydrateEntries, isWithin, newestFirst, thingHits } from "./queries.ts";

/**
 * Looking through the log. Words are looked for in everything an entry says:
 * its title, its text, its tags with their details, and the names and other
 * names of whoever and whatever it is linked to, so "ramen Grandma" finds the
 * dinner where one was a dish and the other a guest.
 *
 * Each word is looked up by itself, in the indexes migration 0009 made. An
 * entry is found when all of them turn up somewhere in it. Names are read as
 * they are now, so a search is never out of step with a name that was changed.
 */

const PAGE = 30;
/** How many names to show for words you typed. Looking at all of a kind has room for more. */
const NAMES = 12;
const ALL_OF_A_KIND = 500;
const TEXTS = 20;

/** What was typed, as one question for the database per word: in any form, or as it is written. */
type Look = SQL[];

/** The last word is open at the end while it may still be half typed. Null when there are no words. */
export function lookFor(text: string | undefined, { typing }: { typing: boolean }): Look | null {
  const found = words(text ?? "").slice(0, 12);
  if (found.length === 0) return null;
  return found.map((word, index) => {
    const wanted = typing && index === found.length - 1 ? `${word}:*` : word;
    return sql`(to_tsquery('english', ${wanted}) || to_tsquery('simple', ${wanted}))`;
  });
}

const allOf = (look: Look) => sql`(${sql.join(look, sql` && `)})`;
const says = (text: SQL | AnyPgColumn, look: Look) => sql`${logWords(text)} @@ ${allOf(look)}`;

/** A thing with everything it goes by. */
const namesOf = (thing: { name: AnyPgColumn; aliases: AnyPgColumn; data: AnyPgColumn }) =>
  sql`concat_ws(' ', ${thing.name}, array_to_string(${thing.aliases}, ' '), ${thing.data} ->> 'creators')`;

/** A thing's own tags, such as "comedy" on a film. */
const tagsOf = (thing: { id: AnyPgColumn }) =>
  sql`(select string_agg(${tags.name}, ' ') from ${taggings} join ${tags} on ${tags.id} = ${taggings.tagId} where ${taggings.targetType} = 'thing' and ${taggings.targetId} = ${thing.id})`;

const taggedWith = (tag: SQL) => sql`select ${taggings.targetId} from ${taggings} join ${tags} on ${tags.id} = ${taggings.tagId} where ${taggings.targetType} = 'entry' and ${tag}`;

/** Entries in which every one of the words turns up: in what they say, in a name they are linked to, or in a tag. */
export function entriesSaying(db: Db, ownerId: string, look: Look): SQL {
  const said = alias(entries, "said");
  // Each word's entries are looked up once. Left to itself, Postgres may do it again for every entry that fits otherwise.
  const word = (wanted: SQL) => sql`${entries.id} in (with found as materialized (
    ${db.select({ id: said.id }).from(said).where(and(eq(said.ownerId, ownerId), sql`${entryWords(said)} @@ ${wanted}`))}
    union all ${db
      .select({ id: entryLinks.entryId })
      .from(entryLinks)
      .innerJoin(things, eq(things.id, entryLinks.thingId))
      .where(and(eq(things.ownerId, ownerId), sql`${logWords(namesOf(things))} @@ ${wanted}`))}
    union all ${db
      .select({ id: taggingValues.targetId })
      .from(taggingValues)
      .innerJoin(tags, eq(tags.id, taggingValues.tagId))
      .leftJoin(things, eq(things.id, taggingValues.thingId))
      .where(and(eq(tags.ownerId, ownerId), eq(taggingValues.targetType, "entry"), sql`${logWords(sql`concat_ws(' ', ${taggingValues.words}, ${namesOf(things)})`)} @@ ${wanted}`))}
    union all ${taggedWith(sql`${tags.ownerId} = ${ownerId} and ${logWords(tags.name)} @@ ${wanted}`)}) table found)`;
  return sql.join(look.map(word), sql` and `);
}

/** Entries with a tag. */
export const entriesTagged = (ownerId: string, tag: string): SQL => sql`${entries.id} in (${taggedWith(sql`${tags.ownerId} = ${ownerId} and lower(${tags.name}) = lower(${tag})`)})`;

type When = Pick<LogQuery, "year" | "from" | "to">;

/** A whole day in the time asked for. */
const isDayOf = (day: typeof entries.day | typeof notes.day | typeof days.day, { year, from, to }: When) =>
  and(year === undefined ? undefined : sql`extract(year from ${day}) = ${year}`, from ? gte(day, from) : undefined, to ? lte(day, to) : undefined);

/** Your entries that are what is asked for. */
const fitting = (db: Db, ownerId: string, query: LogQuery, look: Look | null) =>
  and(
    eq(entries.ownerId, ownerId),
    eq(entries.status, "confirmed"),
    isDayOf(entries.day, { year: query.year }),
    isWithin(query),
    // Being talked about is not being there, and a film that came up was not watched.
    query.kind
      ? exists(
          db
            .select({ id: entryLinks.id })
            .from(entryLinks)
            .innerJoin(things, eq(things.id, entryLinks.thingId))
            .where(and(eq(entryLinks.entryId, entries.id), eq(things.kind, query.kind), ne(entryLinks.role, "mentioned"))),
        )
      : undefined,
    query.tag ? entriesTagged(ownerId, query.tag) : undefined,
    look ? entriesSaying(db, ownerId, look) : undefined,
  );

async function findEntries(db: Db, ownerId: string, query: LogQuery, look: Look | null): Promise<Pick<LogDTO, "entries" | "more">> {
  const rows = await db
    .select()
    .from(entries)
    .where(fitting(db, ownerId, query, look))
    .orderBy(...newestFirst)
    .limit(PAGE + 1)
    .offset(query.offset ?? 0);
  return { entries: await hydrateEntries(db, ownerId, rows.slice(0, PAGE)), more: rows.length > PAGE };
}

/** People, places, dishes and works by name or by their own tags. A dish is also found by the place it belongs to. */
function findNames(db: Db, ownerId: string, { kind }: LogQuery, look: Look | null) {
  return thingHits(db, ownerId, {
    where: and(kind ? eq(things.kind, kind) : undefined, look ? says(sql`concat_ws(' ', ${namesOf(things)}, ${dishPlace.name}, ${tagsOf(things)})`, look) : undefined),
    // Someone who goes by the words comes before a dish that is merely served at a place that does.
    first: look ? sql`${says(namesOf(things), look)} desc` : undefined,
    limit: look ? NAMES : ALL_OF_A_KIND,
  });
}

/** Lists that go by the words, or with plain words on them that say them. Whatever else is on a list is found by its own name. */
function findLists(db: Db, ownerId: string, look: Look) {
  const its = alias(listItems, "its");
  const line = db.select({ id: its.id }).from(its).where(and(eq(its.listId, lists.id), says(its.line, look)));
  return listLists(db, ownerId, or(says(sql`concat_ws(' ', ${lists.name}, ${lists.description})`, look), exists(line)));
}

/** Marks around the words found, as characters nobody types. */
const [START, STOP] = ["\u0002", "\u0003"];
const AROUND = `StartSel=${START}, StopSel=${STOP}, MaxFragments=1, MaxWords=26, MinWords=10`;

/** "had the \u0002ramen\u0003 at" as what was found and what is around it. */
function toParts(marked: string): TextHit["parts"] {
  return marked
    .replace(/\s+/g, " ")
    .split(new RegExp(`(${START}[^${STOP}]*${STOP})`))
    .filter((part) => part !== "")
    .map((part) => (part.startsWith(START) ? { text: part.slice(1, -1), found: true } : { text: part, found: false }));
}

/**
 * Quick notes and what you told about a day. What was said into a voice note
 * counts as its text. A day that has an entry saying the same is left out: the
 * entry is already in the list, and it opens that day.
 */
async function findTexts(db: Db, ownerId: string, look: Look, when: When): Promise<TextHit[]> {
  const written = alias(notes, "written");
  const word = (wanted: SQL) => sql`${notes.id} in (
    ${db.select({ id: written.id }).from(written).where(and(eq(written.ownerId, ownerId), sql`${logWords(written.text)} @@ ${wanted}`))}
    union all ${db.select({ id: media.noteId }).from(media).where(and(eq(media.ownerId, ownerId), sql`${logWords(media.transcript)} @@ ${wanted}`))})`;
  const noEntrySaysSo = (day: typeof notes.day | typeof days.day) =>
    notInArray(
      day,
      db
        .select({ day: entries.day })
        .from(entries)
        .where(and(eq(entries.ownerId, ownerId), eq(entries.status, "confirmed"), eq(entries.datePrecision, "day"), entriesSaying(db, ownerId, look))),
    );
  const said = db
    .select({ words: sql<string | null>`string_agg(${media.transcript}, ' ' order by ${media.position})`.as("words") })
    .from(media)
    .where(eq(media.noteId, notes.id))
    .as("said");

  // Cutting out the part around the words is slow, so it is done for what is shown and nothing else.
  const around = (text: SQL) => sql<string>`ts_headline('english', ${text}, ${allOf(look)}, ${AROUND})`;
  const inNotes = db
    .select({ date: notes.day, text: sql<string>`concat_ws(' ', ${notes.text}, ${said.words})`.as("text") })
    .from(notes)
    .leftJoinLateral(said, sql`true`)
    .where(and(eq(notes.ownerId, ownerId), ne(notes.status, "dismissed"), isDayOf(notes.day, when), ...look.map(word), noEntrySaysSo(notes.day)))
    .orderBy(desc(notes.day), desc(notes.capturedAt))
    .limit(TEXTS)
    .as("in_notes");
  const inDays = db
    .select({ date: days.day, text: sql<string>`${days.journal}`.as("text") })
    .from(days)
    .where(and(eq(days.ownerId, ownerId), isDayOf(days.day, when), says(days.journal, look), noEntrySaysSo(days.day)))
    .orderBy(desc(days.day))
    .limit(TEXTS)
    .as("in_days");
  const [fromNotes, fromDays] = await Promise.all([
    db.select({ date: inNotes.date, marked: around(sql`${inNotes.text}`) }).from(inNotes),
    db.select({ date: inDays.date, marked: around(sql`${inDays.text}`) }).from(inDays),
  ]);
  return [
    ...fromDays.map((hit) => ({ ...hit, from: "day" as const })),
    ...fromNotes.map((hit) => ({ ...hit, from: "note" as const })),
  ]
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
    .slice(0, TEXTS)
    .map(({ from, date, marked }) => ({ from, date, parts: toParts(marked) }));
}

export async function searchLog(db: Db, ownerId: string, query: LogQuery): Promise<LogDTO> {
  const look = lookFor(query.q, { typing: true });
  // Something was typed, but nothing in it can be looked for.
  if (query.q && !look) return { things: [], lists: [], entries: [], texts: [], more: false };
  const firstPage = !query.offset;
  // A name has no tag and no time of its own.
  const wantsNames = firstPage && (look !== null || query.kind !== undefined) && [query.tag, query.year, query.from, query.to].every((one) => one === undefined);
  const [found, names, named, texts] = await Promise.all([
    findEntries(db, ownerId, query, look),
    wantsNames ? findNames(db, ownerId, query, look) : [],
    wantsNames && look && !query.kind ? findLists(db, ownerId, look) : [],
    firstPage && look && !query.kind && !query.tag ? findTexts(db, ownerId, look, query) : [],
  ]);
  return { ...found, things: names, lists: named, texts };
}

/** Every entry that fits, the newest first, by nothing but its id and its date. */
export async function allThatFit(db: Db, ownerId: string, query: LogQuery): Promise<LogAllDTO> {
  const look = lookFor(query.q, { typing: true });
  if (query.q && !look) return { entries: [], more: false };
  const rows = await db
    .select({ id: entries.id, day: entries.day, precision: entries.datePrecision })
    .from(entries)
    .where(fitting(db, ownerId, query, look))
    .orderBy(...newestFirst)
    .limit(MOST_PICKED + 1);
  return { entries: rows.slice(0, MOST_PICKED).map(({ id, day, precision }) => ({ id, date: formatEntryDate(day, precision) })), more: rows.length > MOST_PICKED };
}

/** What the log can be narrowed down by. Only tags and years that confirmed entries have. */
export async function logFilters(db: Db, ownerId: string, asks: boolean): Promise<LogFiltersDTO> {
  const [kindRows, tagRows, yearRows] = await Promise.all([
    db
      .select({ kind: things.kind, count: sql<number>`count(*)::int`.as("count") })
      .from(things)
      .where(eq(things.ownerId, ownerId))
      .groupBy(things.kind),
    db
      .select({ name: tags.name, count: sql<number>`count(*)::int`.as("count") })
      .from(tags)
      .innerJoin(taggings, and(eq(taggings.tagId, tags.id), eq(taggings.targetType, "entry")))
      .innerJoin(entries, and(eq(entries.id, taggings.targetId), eq(entries.status, "confirmed")))
      .where(eq(tags.ownerId, ownerId))
      .groupBy(tags.id, tags.name)
      .orderBy(sql`count(*) desc`, tags.name)
      .limit(60),
    db
      .selectDistinct({ year: sql<number>`extract(year from ${entries.day})::int`.as("year") })
      .from(entries)
      .where(and(eq(entries.ownerId, ownerId), eq(entries.status, "confirmed"), isNotNull(entries.day)))
      .orderBy(sql`year desc`),
  ]);
  const kinds = { person: 0, place: 0, dish: 0, work: 0 };
  for (const { kind, count } of kindRows) kinds[kind] = count;
  return { kinds, tags: tagRows, years: yearRows.map((row) => row.year), asks };
}

/** What happened on this date in earlier years. Only what is dated to the day. */
export async function onThisDay(db: Db, ownerId: string, date: string): Promise<EntryDTO[]> {
  const rows = await db
    .select()
    .from(entries)
    .where(
      and(
        eq(entries.ownerId, ownerId),
        eq(entries.status, "confirmed"),
        eq(entries.datePrecision, "day"),
        sql`${entries.day} < ${date}`,
        sql`to_char(${entries.day}, 'MM-DD') = ${date.slice(5)}`,
      ),
    )
    .orderBy(...newestFirst)
    .limit(20);
  return hydrateEntries(db, ownerId, rows);
}
