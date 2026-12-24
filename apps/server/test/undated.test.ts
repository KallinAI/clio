import { randomBytes, randomUUID } from "node:crypto";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AnswerDTO, AskedReading, DayDTO, EntryDTO, EntrySave, ImportUndoneDTO, ListPageDTO, LogDTO, LogFiltersDTO, ThingPageDTO } from "@forget-me-not/schema";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Assistant } from "../src/assist/provider.ts";
import { createDb, defaultMigrationsDir, runMigrations } from "../src/db/client.ts";
import { importRecordsOf, importText, readImport } from "../src/import/load.ts";
import { undoImport } from "../src/import/batches.ts";
import { createUser } from "../src/users.ts";
import { goodreadsFile } from "./goodreads-file.ts";
import { BASE_URL, createTestContext, type TestContext } from "./helpers.ts";

/** Things you did without knowing when: "read it years ago". */

const TODAY = "2026-12-22";
let ctx: TestContext;
let cookie: string;
let reply: AskedReading;
const model: Assistant = { provider: "test", model: "stand-in", extract: async () => ({ value: reply, model: "stand-in", usage: null }) };

async function send<T>(method: string, path: string, body?: unknown, status?: number): Promise<T> {
  const res = await ctx.app.request(path, {
    method,
    headers: { "content-type": "application/json", origin: BASE_URL, cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (status) expect(res.status, text).toBe(status);
  else expect(res.status, text).toBeLessThan(300);
  return JSON.parse(text) as T;
}
const get = <T>(path: string) => send<T>("GET", path);
const save = (entry: EntrySave, id = randomUUID()) => send<EntryDTO>("PUT", `/api/entries/${id}`, entry);
const ask = (question: string, some: Partial<AskedReading>) => {
  reply = { want: "list", show: "entries", did: "anything", names: [], workMedium: null, reaction: null, progress: null, from: null, to: null, words: [], ...some };
  return send<AnswerDTO>("POST", "/api/log/ask", { question, today: TODAY });
};

const [frankenstein, dune, emma, heat] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
const book = (id: string, name: string) => ({ id, kind: "work" as const, name, data: { medium: "book" } });
const undatedId = randomUUID();

beforeAll(async () => {
  ctx = await createTestContext({}, { assistant: model });
  await createUser(ctx.db, { email: "me@example.com", name: "Me" });
  await createUser(ctx.db, { email: "other@example.com", name: "Other" });
  cookie = await ctx.login("me@example.com");
  await save({ date: "2026-12-05", title: "Read Dune", newThings: [book(dune, "Dune")], links: [{ thingId: dune, role: "read", detail: { progress: "finished", reaction: "loved" } }] });
  await save({ date: "unknown", title: "Read Frankenstein", newThings: [book(frankenstein, "Frankenstein")], links: [{ thingId: frankenstein, role: "read", detail: { progress: "finished", reaction: "liked" } }] }, undatedId);
  await save({ date: "2014", title: "Read Emma", newThings: [book(emma, "Emma")], links: [{ thingId: emma, role: "read", detail: { progress: "finished" } }] });
  await save({ date: "unknown", title: "Dune, back in school", links: [{ thingId: dune, role: "read", detail: { reaction: "fine" } }] });
  await save({ date: "2026-12-06", title: "Watched Heat", newThings: [{ id: heat, kind: "work", name: "Heat", data: { medium: "movie" } }], links: [{ thingId: heat, role: "watched" }] });
});
afterAll(() => ctx.cleanup());

describe("an entry without a date", () => {
  it("is part of the log, after everything that has one, by its title", async () => {
    const log = await get<EntryDTO[]>("/api/entries");
    expect(log.map(({ title, date, precision }) => [title, date, precision])).toEqual([
      ["Watched Heat", "2026-12-06", "day"],
      ["Read Dune", "2026-12-05", "day"],
      ["Read Emma", "2014", "year"],
      ["Dune, back in school", "unknown", "unknown"],
      ["Read Frankenstein", "unknown", "unknown"],
    ]);
    expect(await get<EntryDTO>(`/api/entries/${undatedId}`)).toEqual(log[4]);
    const found = await get<LogDTO>("/api/log?q=frankenstein");
    expect(found.entries.map(({ title }) => title)).toEqual(["Read Frankenstein"]);
  });

  it("is in no year and on no day", async () => {
    expect((await get<LogFiltersDTO>("/api/log/filters")).years).toEqual([2026, 2014]);
    expect((await get<LogDTO>("/api/log?year=2014")).entries.map(({ title }) => title)).toEqual(["Read Emma"]);
    expect((await get<DayDTO>("/api/days/2026-12-05")).entries.map(({ title }) => title)).toEqual(["Read Dune"]);
    expect((await get<{ date: string }[]>("/api/days")).map(({ date }) => date)).toEqual(["2026-12-06", "2026-12-05"]);
  });

  it("counts, says how you liked it, and is never the last time", async () => {
    const hits = (await get<LogDTO>("/api/log?kind=work")).things.map(({ name, last, times, reaction }) => ({ name, last: last?.date ?? null, times, reaction }));
    expect(hits).toEqual([
      { name: "Heat", last: "2026-12-06", times: 1, reaction: null },
      { name: "Dune", last: "2026-12-05", times: 2, reaction: "loved" },
      { name: "Emma", last: "2014", times: 1, reaction: null },
      { name: "Frankenstein", last: null, times: 1, reaction: "liked" },
    ]);
    const page = await get<ThingPageDTO>(`/api/things/${frankenstein}`);
    expect(page).toMatchObject({ last: null, times: 1 });
    expect(page.entries.map(({ title }) => title)).toEqual(["Read Frankenstein"]);
    expect(await get<ThingPageDTO>(`/api/things/${dune}`)).toMatchObject({ last: { date: "2026-12-05" }, times: 2 });
  });

  it("answers whether and how many, and says nothing about when", async () => {
    const work = (name: string) => ({ name, kind: "work" as const });
    expect((await ask("How many books have I read?", { want: "count", show: "works", did: "read" })).inShort).toEqual({ type: "count", count: 3 });
    expect((await ask("How many books did I read in 2026?", { want: "count", show: "works", did: "read", from: "2026-01-01", to: "2026-12-31" })).inShort).toEqual({ type: "count", count: 1 });
    expect((await ask("How many books did I read before 2020?", { want: "count", show: "works", did: "read", from: null, to: "2019-12-31" })).inShort).toEqual({ type: "count", count: 1 });

    const whether = await ask("Have I read Frankenstein?", { want: "last", did: "read", names: [work("Frankenstein")] });
    expect(whether.inShort).toEqual({ type: "found" });
    expect(whether.entries.map(({ title, date }) => [title, date])).toEqual([["Read Frankenstein", "unknown"]]);
    expect((await ask("How was Frankenstein?", { names: [work("Frankenstein")] })).inShort).toEqual({ type: "how", reaction: "liked" });
  });

  it("is neither the first nor the last where something else has a date", async () => {
    const work = (name: string) => ({ name, kind: "work" as const });
    expect((await ask("When did I last read Dune?", { want: "last", did: "read", names: [work("Dune")] })).inShort).toEqual({ type: "when", date: "2026-12-05" });
    expect((await ask("When did I first read Dune?", { want: "first", did: "read", names: [work("Dune")] })).inShort).toEqual({ type: "when", date: "2026-12-05" });
    const last = await ask("What was the last book I read?", { want: "last", show: "works", did: "read" });
    expect(last.inShort).toMatchObject({ type: "which", date: "2026-12-05", things: [{ name: "Dune" }] });
    const first = await ask("What was the first book I read?", { want: "first", show: "works", did: "read" });
    expect(first.inShort).toMatchObject({ type: "which", date: "2014", things: [{ name: "Emma" }] });
  });

  it("can finish something on a list, which is then done from the day you say so", async () => {
    const list = `/api/lists/${randomUUID()}`;
    await send("PUT", list, { name: "Books to read", ticksOff: true, suggests: { kind: "work", medium: "book" } });
    const [item, middlemarch, entry] = [randomUUID(), randomUUID(), randomUUID()];
    await send("PUT", `${list}/items/${item}`, { thingId: middlemarch, newThings: [book(middlemarch, "Middlemarch")] });
    await save({ date: "unknown", title: "Read Middlemarch", links: [{ thingId: middlemarch, role: "read", detail: { progress: "finished" } }] }, entry);
    expect((await get<ListPageDTO>(list)).items[0]?.maybeDone).toEqual({ date: "unknown", entryId: entry });
    const ticked = await send<ListPageDTO>("PATCH", `${list}/items/${item}`, { done: { entryId: entry, date: TODAY } });
    expect(ticked.items[0]?.done).toEqual({ date: TODAY, entryId: entry });
    // Once the entry says when, that is when.
    await save({ date: "2012-07", title: "Read Middlemarch", links: [{ thingId: middlemarch, role: "read", detail: { progress: "finished" } }] }, entry);
    expect((await get<ListPageDTO>(list)).items[0]?.done).toEqual({ date: "2012-07", entryId: entry });
    await send("DELETE", list);
    await send("DELETE", `/api/entries/${entry}`);
  });

  it("can get a date later, and lose it again", async () => {
    const links = [{ thingId: frankenstein, role: "read" as const, detail: { progress: "finished" as const, reaction: "liked" as const } }];
    expect(await save({ date: "2012", title: "Read Frankenstein", links }, undatedId)).toMatchObject({ date: "2012", precision: "year" });
    expect(await get<ThingPageDTO>(`/api/things/${frankenstein}`)).toMatchObject({ last: { date: "2012", precision: "year" }, times: 1 });
    expect(await save({ date: "unknown", title: "Read Frankenstein", links }, undatedId)).toMatchObject({ date: "unknown", precision: "unknown" });
    await send("PUT", `/api/entries/${undatedId}`, { date: "", title: "Read Frankenstein", links }, 400);
    await send("PUT", `/api/entries/${undatedId}`, { date: "sometime", title: "Read Frankenstein", links }, 400);
  });

  it("says how far you got, and a book you did not finish is not one you have read", async () => {
    const [ulysses, stoner, gaveUp, started] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    await save({ date: "unknown", title: "Stopped reading Ulysses", newThings: [book(ulysses, "Ulysses")], links: [{ thingId: ulysses, role: "read", detail: { progress: "abandoned" } }] }, gaveUp);
    await save({ date: "2026-12-10", title: "Started Stoner", newThings: [book(stoner, "Stoner")], links: [{ thingId: stoner, role: "read", detail: { progress: "started" } }] }, started);
    expect((await get<LogDTO>("/api/log?q=ulysses")).things).toMatchObject([{ name: "Ulysses", last: null, times: 1, progress: "abandoned" }]);
    expect((await get<LogDTO>("/api/log?q=stoner")).things).toMatchObject([{ name: "Stoner", last: { date: "2026-12-10" }, times: 1, progress: "started" }]);

    const work = (name: string) => ({ name, kind: "work" as const });
    expect((await ask("How many books have I read?", { want: "count", show: "works", did: "read" })).inShort).toEqual({ type: "count", count: 3 });
    expect((await ask("How many books have I read this month?", { want: "count", show: "works", did: "read", workMedium: "book", from: "2026-12-01", to: "2026-12-31" })).inShort).toEqual({ type: "count", count: 1 });
    expect((await ask("How many books did I give up on?", { want: "count", show: "works", did: "read", progress: "abandoned" })).inShort).toEqual({ type: "count", count: 1 });
    expect((await ask("How many times have I read Stoner?", { want: "count", did: "read", names: [work("Stoner")] })).inShort).toEqual({ type: "nothing" });
    // What you read in between is still something you read.
    expect((await ask("What did I read this month?", { show: "works", did: "read", from: "2026-12-01", to: "2026-12-31" })).things.map(({ name }) => name)).toEqual(["Stoner", "Dune"]);
    for (const entry of [gaveUp, started]) await send("DELETE", `/api/entries/${entry}`);
  });

  it("is only yours", async () => {
    const theirs = await ctx.login("other@example.com");
    expect((await ctx.get(`/api/entries/${undatedId}`, { cookie: theirs })).status).toBe(404);
    expect((await ctx.get(`/api/entries/${randomUUID()}`, { cookie })).status).toBe(404);
    expect((await ctx.get("/api/entries/nonsense", { cookie })).status).toBe(404);
  });
});

describe("importing what has no date", () => {
  let ownerId: string;
  const line = (record: object) => JSON.stringify(record);
  const HEADER = line({ type: "header", format: 1, source: "mine" });
  const BOOKS = ["Dune", "Emma", "Persuasion"].map((name) => line({ type: "thing", id: name, kind: "work", name, data: { medium: "book" } }));
  const read = (id: string, date: string, progress = "finished") => line({ type: "entry", id: `${id} ${date} ${progress}`, date, title: `Read ${id}`, links: [{ thing: id, role: "read", detail: { progress } }] });

  beforeAll(async () => {
    ownerId = (await createUser(ctx.db, { email: "import@example.com", name: "Import" })).id;
    // Dune is read, with its date. Emma is only begun.
    await importText(ctx.db, ownerId, [HEADER, ...BOOKS, read("Dune", "2019-05-14"), read("Emma", "2020", "started")].join("\n"));
  });

  it("adds nothing about something the log knows you did", async () => {
    const report = await importText(ctx.db, ownerId, [HEADER, ...BOOKS, read("Dune", "unknown"), read("Emma", "unknown"), read("Persuasion", "unknown")].join("\n"), { dryRun: true });
    expect(report).toMatchObject({ ok: true, inserted: { entries: 2 }, skipped: { entries: 1 } });
    expect(report.entries).toEqual({ dated: null, undated: 2, latest: [{ date: "unknown", title: "Read Emma" }, { date: "unknown", title: "Read Persuasion" }] });
  });

  it("goes by the date when the same file has one further down", async () => {
    const report = await importText(ctx.db, ownerId, [HEADER, ...BOOKS, read("Persuasion", "unknown"), read("Persuasion", "2021-03")].join("\n"), { dryRun: true });
    expect(report).toMatchObject({ ok: true, inserted: { entries: 1 }, skipped: { entries: 1 } });
    expect(report.entries).toEqual({ dated: { first: "2021-03", last: "2021-03" }, undated: 0, latest: [{ date: "2021-03", title: "Read Persuasion" }] });
  });

  it("knows it again, and takes it out again", async () => {
    const file = [HEADER, ...BOOKS, read("Persuasion", "unknown")].join("\n");
    const done = await importText(ctx.db, ownerId, file);
    expect(done).toMatchObject({ ok: true, inserted: { entries: 1 } });
    expect(await importText(ctx.db, ownerId, file)).toMatchObject({ ok: true, inserted: { entries: 0 }, skipped: { entries: 1 }, conflicts: [] });
    expect(await undoImport(ctx.db, ownerId, done.batchId ?? "")).toMatchObject({ removed: { entries: 1 }, kept: [] });
  });
});

describe("the books an earlier import put on a list", () => {
  const admin = process.env.TEST_DATABASE_ADMIN_URL ?? "postgres://lml:lml@127.0.0.1:54329/postgres";
  const name = `lml_test_${randomBytes(6).toString("hex")}`;
  const url = Object.assign(new URL(admin), { pathname: `/${name}` }).toString();
  let folder: string;
  let old: ReturnType<typeof createDb>;
  const onAdmin = async (statement: string) => {
    const client = new pg.Client({ connectionString: admin });
    await client.connect();
    await client.query(statement);
    await client.end();
  };
  const rows = async (query: ReturnType<typeof sql>) => (await old.db.execute<Record<string, unknown>>(query)).rows;
  /** The library as it was imported then, and the same file now. */
  const LIBRARY = goodreadsFile([
    { id: 1, title: "Frankenstein", rating: 4, review: "Fast.", added: "2012/03/04" },
    { id: 2, title: "Emma", added: "2012/03/05" },
    { id: 3, title: "Dune", rating: 5, added: "2012/03/06" },
    { id: 4, title: "Persuasion", shelf: "to-read" },
    { id: 5, title: "Walden", rating: 2, added: "2012/03/07" },
  ]);

  beforeAll(async () => {
    await onAdmin(`create database ${name}`);
    // The database as it was before 0015.
    folder = await mkdtemp(join(tmpdir(), "log-migrations-"));
    await cp(defaultMigrationsDir(), folder, { recursive: true });
    const journal = JSON.parse(await readFile(join(folder, "meta/_journal.json"), "utf8")) as { entries: { idx: number }[] };
    await writeFile(join(folder, "meta/_journal.json"), JSON.stringify({ ...journal, entries: journal.entries.filter(({ idx }) => idx < 15) }));
    old = createDb(url);
    await migrate(old.db, { migrationsFolder: folder });

    const run = (statement: string) => old.db.execute(sql.raw(statement));
    const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
    const books = ["Frankenstein", "Emma", "Dune", "Persuasion", "Walden"];
    await run(`insert into "user" (id, name, email, email_verified) values ('me', 'Me', 'me@example.com', true)`);
    await run(`insert into import_batches (id, owner_id, source, filename, counts) values ('${id(900)}', 'me', 'goodreads', 'library.csv',
      '{"inserted":{"things":5,"entries":0,"lists":2,"items":5},"skipped":{"things":0,"entries":0,"lists":0,"items":0},"matched":{"things":0}}')`);
    await run(`insert into lists (id, owner_id, name) values ('${id(101)}', 'me', 'Read'), ('${id(102)}', 'me', 'To read')`);
    await run(`insert into import_records (batch_id, owner_id, source, type, source_id, record, target_id, made) values
      ('${id(900)}', 'me', 'goodreads', 'list', 'shelf:read', null, '${id(101)}', true),
      ('${id(900)}', 'me', 'goodreads', 'list', 'shelf:to-read', null, '${id(102)}', true)`);
    for (const [index, title] of books.entries()) {
      const n = index + 1;
      await run(`insert into things (id, owner_id, kind, name, data, source, source_id, import_batch_id) values ('${id(n)}', 'me', 'work', '${title}', '{"medium":"book"}', 'goodreads', 'book:${n}', '${id(900)}')`);
      await run(`insert into thing_ids (thing_id, source, external_id) values ('${id(n)}', 'goodreads', '${n}')`);
      await run(`insert into import_records (batch_id, owner_id, source, type, source_id, record, target_id, made) values ('${id(900)}', 'me', 'goodreads', 'thing', 'book:${n}', null, '${id(n)}', true)`);
      const shelf = title === "Persuasion" ? "to-read" : "read";
      // Walden was taken off the list since.
      if (title !== "Walden") {
        const [note, reaction] = { "Frankenstein": ["'4 of 5 stars.\n\nFast.'", "'liked'"], Dune: ["'5 of 5 stars.'", "'loved'"] }[title] ?? ["null", "null"];
        await run(`insert into list_items (id, list_id, thing_id, position, note, reaction) values ('${id(200 + n)}', '${id(shelf === "read" ? 101 : 102)}', '${id(n)}', ${n}, ${note}, ${reaction})`);
      }
      await run(`insert into import_records (batch_id, owner_id, source, type, source_id, record, target_id, made) values ('${id(900)}', 'me', 'goodreads', 'item', '["shelf:${shelf}","book:${n}"]', null, '${id(200 + n)}', true)`);
    }
    // Dune has an entry by hand since, with its date. Emma has one of being begun.
    await run(`insert into entries (id, owner_id, day, title) values ('${id(301)}', 'me', '2026-12-05', 'Dune again'), ('${id(302)}', 'me', '2026-12-06', 'Started Emma')`);
    await run(`insert into entry_links (entry_id, thing_id, role, detail) values ('${id(301)}', '${id(3)}', 'read', '{}'), ('${id(302)}', '${id(2)}', 'read', '{"progress":"started"}')`);

    await runMigrations(old.db);
  });
  afterAll(async () => {
    await old.pool.end();
    await rm(folder, { recursive: true, force: true });
    await onAdmin(`drop database if exists ${name} with (force)`);
  });

  it("have an entry each now, with what the list says, and stay on it", async () => {
    expect(
      await rows(sql`select e.title, e.body, e.day, e.date_precision, e.status, e.source, e.source_id, l.role, l.detail, t.name from entries e join entry_links l on l.entry_id = e.id join things t on t.id = l.thing_id where e.source = 'goodreads' order by e.title`),
    ).toEqual([
      { title: "Read Emma", body: null, day: null, date_precision: "unknown", status: "confirmed", source: "goodreads", source_id: "read:2", role: "read", detail: { progress: "finished" }, name: "Emma" },
      { title: "Read Frankenstein", body: "4 of 5 stars.\n\nFast.", day: null, date_precision: "unknown", status: "confirmed", source: "goodreads", source_id: "read:1", role: "read", detail: { progress: "finished", reaction: "liked" }, name: "Frankenstein" },
    ]);
    expect(await rows(sql`select l.name, count(i.id)::int as n from lists l join list_items i on i.list_id = l.id group by l.name order by l.name`)).toEqual([{ name: "Read", n: 3 }, { name: "To read", n: 1 }]);
    expect(await rows(sql`select counts #> '{inserted}' as inserted from import_batches`)).toEqual([{ inserted: { things: 5, entries: 2, lists: 2, items: 5 } }]);
  });

  it("are not doubled when the file comes in again, and go when the import is undone", async () => {
    const report = await importRecordsOf(old.db, "me", readImport("goodreads", LIBRARY), { dryRun: true });
    // Walden is new to it: it is off the list, but the file still says it was read.
    expect(report).toMatchObject({ ok: true, inserted: { things: 0, entries: 1, lists: 0, items: 0 }, skipped: { things: 5, entries: 3 }, conflicts: [] });
    expect(report.entries?.latest).toEqual([{ date: "unknown", title: "Read Walden" }]);

    const undone = (await undoImport(old.db, "me", "00000000-0000-4000-8000-000000000900")) as ImportUndoneDTO;
    expect(undone.removed).toEqual({ things: 3, entries: 2, lists: 2, items: 4, days: 0, tags: 0 });
    expect(await rows(sql`select title from entries order by title`)).toEqual([{ title: "Dune again" }, { title: "Started Emma" }]);
  });
});
