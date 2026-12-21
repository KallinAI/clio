import { readFileSync } from "node:fs";
import type { EntryDTO, ThingDTO } from "@clio/schema";
import { count } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { entries, entryLinks, things } from "../src/db/schema.ts";
import { importText } from "../src/import/load.ts";
import { createUser } from "../src/users.ts";
import { createTestContext, type TestContext } from "./helpers.ts";

let t: TestContext;
let ownerId: string;
let otherId: string;
const OWNER = "owner@example.com";
const OTHER = "other@example.com";
const SAMPLE = readFileSync(new URL("../../../fixtures/sample.jsonl", import.meta.url), "utf8");

const counts = async () => ({
  things: (await t.db.select({ n: count() }).from(things))[0]?.n ?? 0,
  entries: (await t.db.select({ n: count() }).from(entries))[0]?.n ?? 0,
  links: (await t.db.select({ n: count() }).from(entryLinks))[0]?.n ?? 0,
});

beforeAll(async () => {
  t = await createTestContext();
  ownerId = (await createUser(t.db, { email: OWNER, name: "Owner" })).id;
  otherId = (await createUser(t.db, { email: OTHER, name: "Other" })).id;
});
afterAll(async () => {
  await t.cleanup();
});

describe("loading the fixture", () => {
  it("changes nothing on a dry run", async () => {
    const summary = await importText(t.db, ownerId, SAMPLE, { dryRun: true });
    expect(summary).toMatchObject({ ok: true, dryRun: true, inserted: { things: 6, entries: 3 }, batchId: null });
    expect(await counts()).toEqual({ things: 0, entries: 0, links: 0 });
  });

  it("inserts every record", async () => {
    const summary = await importText(t.db, ownerId, SAMPLE);
    expect(summary).toMatchObject({ ok: true, errors: [], inserted: { things: 6, entries: 3 }, skipped: { things: 0, entries: 0 } });
    expect(await counts()).toEqual({ things: 6, entries: 3, links: 5 });
  });

  it("creates no duplicates when the same file is loaded again", async () => {
    const summary = await importText(t.db, ownerId, SAMPLE);
    expect(summary).toMatchObject({ ok: true, inserted: { things: 0, entries: 0 }, skipped: { things: 6, entries: 3 } });
    expect(await counts()).toEqual({ things: 6, entries: 3, links: 5 });
  });

  it("shows the records to their owner", async () => {
    const cookie = await t.login(OWNER);
    const thingList = (await (await t.get("/api/things", { cookie })).json()) as ThingDTO[];
    expect(thingList.map((x) => x.name).sort()).toEqual(["Grandma Jo", "Home", "Joe's Diner", "Medium Raw", "Sam Rivera", "Short rib"]);
    const dish = thingList.find((x) => x.kind === "dish");
    expect(dish?.place?.name).toBe("Joe's Diner");

    const entryList = (await (await t.get("/api/entries", { cookie })).json()) as EntryDTO[];
    expect(entryList.map((e) => e.date)).toEqual(["2026-12-01", "2026-12", "2019-05"]);
    const dinner = entryList.find((e) => e.title === "Dinner at Joe's");
    expect(dinner?.precision).toBe("month");
    expect(dinner?.tags).toEqual(["birthday"]);
    expect(dinner?.links.map((l) => `${l.role}:${l.thing.name}`)).toEqual(["at:Joe's Diner", "with:Grandma Jo", "ate:Short rib"]);
    expect(dinner?.links.find((l) => l.role === "with")?.detail.medium).toBe("in_person");
    expect(dinner?.links.find((l) => l.role === "ate")?.detail.reaction).toBe("loved");
  });

  it("finds the dinner under both Grandma and Joe's", async () => {
    const cookie = await t.login(OWNER);
    const thingList = (await (await t.get("/api/things", { cookie })).json()) as ThingDTO[];
    const grandma = thingList.find((x) => x.name === "Grandma Jo");
    const joes = thingList.find((x) => x.name === "Joe's Diner");
    const underGrandma = (await (await t.get(`/api/entries?thing=${grandma?.id}`, { cookie })).json()) as EntryDTO[];
    const underJoes = (await (await t.get(`/api/entries?thing=${joes?.id}`, { cookie })).json()) as EntryDTO[];
    expect(underGrandma.map((e) => e.title)).toEqual(["Called Grandma", "Dinner at Joe's"]);
    expect(underJoes.map((e) => e.title)).toEqual(["Dinner at Joe's"]);
  });

  it("shows nothing to another account", async () => {
    const cookie = await t.login(OTHER);
    expect(await (await t.get("/api/things", { cookie })).json()).toEqual([]);
    expect(await (await t.get("/api/entries", { cookie })).json()).toEqual([]);
    const thingList = await t.db.select({ id: things.id }).from(things).limit(1);
    expect(await (await t.get(`/api/entries?thing=${thingList[0]?.id}`, { cookie })).json()).toEqual([]);
  });
});

describe("import rules", () => {
  const header = (source: string) => `{"type":"header","format":1,"source":"${source}"}`;

  it("lists a same-named thing as a candidate and does not merge or duplicate it", async () => {
    const text = [header("second"), '{"type":"thing","id":"x:g","kind":"person","name":"Grandma"}'].join("\n");
    const before = await counts();
    const summary = await importText(t.db, ownerId, text);
    expect(summary.ok).toBe(false);
    expect(summary.candidates).toHaveLength(1);
    expect(summary.candidates[0]?.existing.map((e) => e.name)).toEqual(["Grandma Jo"]);
    expect(await counts()).toEqual(before);
  });

  it("creates the same-named thing only when told to", async () => {
    const text = [header("third"), '{"type":"thing","id":"x:g","kind":"person","name":"Grandma"}'].join("\n");
    const summary = await importText(t.db, otherId, text, { allowNameMatches: true });
    expect(summary).toMatchObject({ ok: true, inserted: { things: 1 } });
  });

  it("treats a same-named dish at another place as a different dish", async () => {
    const text = [
      header("fourth"),
      '{"type":"thing","id":"pl:other","kind":"place","name":"The Other Place"}',
      '{"type":"thing","id":"d:sr","kind":"dish","name":"Short rib","data":{"place":"pl:other"}}',
    ].join("\n");
    const summary = await importText(t.db, ownerId, text, { dryRun: true });
    expect(summary.candidates).toEqual([]);
    expect(summary.inserted.things).toBe(2);
  });

  it("matches by an outside id without duplicating", async () => {
    const text = [
      header("fifth"),
      '{"type":"thing","id":"b:mr","kind":"work","name":"Medium Raw (paperback)","data":{"medium":"book"},"ids":{"isbn13":"9780000000000"}}',
      '{"type":"entry","id":"e:finished","date":"2027-01-10","links":[{"thing":"b:mr","role":"read","detail":{"progress":"finished"}}]}',
    ].join("\n");
    const before = await counts();
    const summary = await importText(t.db, ownerId, text);
    expect(summary).toMatchObject({ ok: true, matched: { things: 1 }, inserted: { things: 0, entries: 1 } });
    expect((await counts()).things).toBe(before.things);
  });

  it("rejects a link to something that does not exist, and writes nothing", async () => {
    const text = [header("sixth"), '{"type":"entry","id":"e:1","date":"2020","links":[{"thing":"nope","role":"at"}]}'].join("\n");
    const before = await counts();
    const summary = await importText(t.db, ownerId, text);
    expect(summary.ok).toBe(false);
    expect(summary.errors[0]).toMatchObject({ line: 2 });
    expect(await counts()).toEqual(before);
  });

  it("rejects a role that cannot point at that kind of thing", async () => {
    const text = [
      header("seventh"),
      '{"type":"thing","id":"pl:x","kind":"place","name":"Somewhere Else"}',
      '{"type":"entry","id":"e:1","date":"2020","links":[{"thing":"pl:x","role":"ate"}]}',
    ].join("\n");
    const summary = await importText(t.db, ownerId, text);
    expect(summary.ok).toBe(false);
    expect(summary.errors[0]?.message).toContain('role "ate" cannot point at a place');
  });

  it("refuses, at the database, a with link that does not say how", async () => {
    const [entry] = await t.db.insert(entries).values({ ownerId, day: "2020-01-01" }).returning({ id: entries.id });
    const [grandma] = await t.db.select({ id: things.id }).from(things).limit(1);
    await expect(
      t.db.insert(entryLinks).values({ entryId: entry?.id as string, thingId: grandma?.id as string, role: "with", detail: {} }),
    ).rejects.toThrow();
  });
});
