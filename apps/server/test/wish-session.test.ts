import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import type { DayDTO, ListDTO, ListPageDTO, NoteDTO, NoteUploadResult, SessionDTO, ThingDTO, WishDTO } from "@clio/schema";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Assistant, AssistantRequest } from "../src/assist/provider.ts";
import { importText } from "../src/import/load.ts";
import { createUser } from "../src/users.ts";
import { BASE_URL, createTestContext, type TestContext } from "./helpers.ts";

/** Things you say you want on a list, from the narration or a quick note to the list itself. */

const SAMPLE = readFileSync(new URL("../../../fixtures/sample.jsonl", import.meta.url), "utf8");
const asked: AssistantRequest[] = [];
const replies: unknown[] = [];
const assistant: Assistant = {
  provider: "fake",
  model: "fake-1",
  async extract(request) {
    asked.push(request);
    if (replies.length === 0) throw new Error("the test lined up no reply");
    return { value: replies.shift(), model: "fake-1", usage: null };
  },
};

let ctx: TestContext;
let cookie: string;
let other: string;

beforeAll(async () => {
  ctx = await createTestContext({}, { assistant });
  const owner = await createUser(ctx.db, { email: "owner@example.com", name: "Owner" });
  await createUser(ctx.db, { email: "other@example.com", name: "Other" });
  expect((await importText(ctx.db, owner.id, SAMPLE)).ok).toBe(true);
  cookie = await ctx.login("owner@example.com");
  other = await ctx.login("other@example.com");
});
afterAll(() => ctx.cleanup());

const send = (method: string, path: string, body?: unknown, as = cookie) =>
  ctx.app.request(path, { method, headers: { "content-type": "application/json", origin: BASE_URL, cookie: as }, body: body === undefined ? undefined : JSON.stringify(body) });
async function read<T>(path: string, as = cookie): Promise<T> {
  const res = await ctx.get(path, { cookie: as });
  expect(res.status).toBe(200);
  return (await res.json()) as T;
}
const day = (date: string) => read<DayDTO>(`/api/days/${date}`);
const thing = async (name: string) => (await read<ThingDTO[]>("/api/things")).find((one) => one.name === name);

const item = (name: string, more: Record<string, unknown> = {}) => ({ line: 1, name, list: null, kind: "work", workMedium: "movie", suggestedBy: null, ...more });
const entry = (title: string, more: Record<string, unknown> = {}) => ({ title, body: null, tags: [], notes: [], photos: [], links: [], ...more });

async function suggest(date: string, journal: string, ...lined: unknown[]): Promise<SessionDTO> {
  replies.push(...lined);
  expect((await send("POST", `/api/days/${date}/suggest`, { journal })).status).toBe(202);
  await ctx.sessions.idle();
  expect(replies).toEqual([]);
  const { session } = await day(date);
  if (session?.status !== "done") throw new Error("the run did not finish");
  return session;
}
async function note(date: string, text: string, as = cookie): Promise<NoteDTO> {
  const res = await send("PUT", `/api/notes/${randomUUID()}`, { capturedAt: `${date}T12:00:00.000-06:00`, timezone: "America/Chicago", text }, as);
  expect(res.status).toBe(201);
  return ((await res.json()) as NoteUploadResult).note;
}

/** What the app sends to accept a wish: the list if it is not there yet, and then the item under the wish's id. */
async function accept({ id, thing: wanted, list, suggestedBy, noteId }: WishDTO): Promise<ListPageDTO> {
  if (!list) throw new Error("the wish has no list");
  if (list.fresh) expect((await send("PUT", `/api/lists/${list.id}`, list.fresh)).status).toBe(200);
  const fresh = [wanted, suggestedBy].flatMap((one) => (one?.fresh ? [{ id: one.id, kind: one.kind, name: one.name, ...one.fresh }] : []));
  const res = await send("PUT", `/api/lists/${list.id}/items/${id}`, { thingId: wanted.id, newThings: fresh, suggestedBy: suggestedBy?.id ?? null, ...(noteId ? { noteId } : {}) });
  expect(res.status).toBe(200);
  return (await res.json()) as ListPageDTO;
}

describe("something for a list, said while telling the day", () => {
  const date = "2026-05-01";

  it("is offered, and nothing is made before you accept it", async () => {
    const session = await suggest(date, "Add Dune to my watch list.", { items: [item("Dune")] });
    expect(session).toMatchObject({ proposals: [], questions: [{ kind: "text" }], wishes: [{ status: "open", noteId: null, suggestedBy: null, thing: { name: "Dune" }, list: { name: "To watch" } }] });
    expect(asked.at(-1)?.shape).toBe("lists");
    expect(await read<ListDTO[]>("/api/lists")).toEqual([]);
    expect(await thing("Dune")).toBeUndefined();
  });

  it("starts the list the first time, and stays accepted", async () => {
    const [wish] = (await day(date)).session?.wishes ?? [];
    const page = await accept(wish!);
    expect(page).toMatchObject({ name: "To watch", ticksOff: true, items: [{ id: wish?.id, thing: { name: "Dune" }, data: { medium: "movie" } }] });
    // The same press again, because its answer got lost.
    expect((await accept(wish!)).items).toHaveLength(1);
    const now = (await day(date)).session?.wishes[0];
    expect(now).toMatchObject({ status: "accepted", list: { id: page.id, name: "To watch" }, thing: { id: page.items[0]?.thing.id } });
    expect(now?.thing.fresh).toBeUndefined();
    // Taken off again, it is not offered all over.
    expect((await send("DELETE", `/api/lists/${page.id}/items/${wish?.id}`)).status).toBe(200);
    expect((await day(date)).session?.wishes[0]).toMatchObject({ status: "accepted", list: null });
  });

  it("says where you put it when that is another list", async () => {
    const id = randomUUID();
    expect((await send("PUT", `/api/lists/${id}`, { name: "Someday", ticksOff: true })).status).toBe(200);
    const session = await suggest("2026-05-05", "I want to watch Sinners.", { items: [item("Sinners")] });
    expect(session.wishes[0]?.list?.name).toBe("To watch");
    await accept({ ...session.wishes[0]!, list: { id, name: "Someday" } });
    expect((await day("2026-05-05")).session?.wishes).toMatchObject([{ status: "accepted", list: { id, name: "Someday" }, thing: { name: "Sinners", choices: [] } }]);
  });

  it("goes with the entries of the day, each with its own number", async () => {
    const session = await suggest("2026-05-02", "Made tacos. I want to watch Arrival.", { items: [item("Arrival")] }, { outline: [], entries: [entry("Tacos", { body: "They were great." })], questions: [] });
    expect(session.proposals.map(({ title }) => title)).toEqual(["Tacos"]);
    expect(session.wishes.map((wish) => wish.thing.name)).toEqual(["Arrival"]);
    expect(asked.at(-1)?.text).not.toContain("Arrival");
    const [proposal] = session.proposals;
    expect((await send("PUT", `/api/entries/${proposal?.id}`, { date: "2026-05-02", title: "Tacos", links: [] })).status).toBe(201);
    expect((await day("2026-05-02")).session).toMatchObject({ proposals: [{ status: "accepted" }], wishes: [{ status: "open" }] });
  });

  it("is not offered again once you turned it down", async () => {
    const [wish] = (await day("2026-05-02")).session?.wishes ?? [];
    expect((await send("PUT", `/api/proposals/${wish?.id}`, { status: "rejected" })).status).toBe(200);
    expect((await day("2026-05-02")).session?.wishes[0]?.status).toBe("rejected");
    const again = await suggest("2026-05-02", "Made tacos. I want to watch Arrival. And Sicario too, I want to see it.", { items: [item("Arrival"), item("Sicario", { line: 2 })] }, { outline: [], entries: [], questions: [] });
    expect(again.wishes.map(({ thing: { name } }) => name)).toEqual(["Sicario"]);
  });

  it("shows as done when it is on that list already", async () => {
    const raw = await thing("Medium Raw");
    const first = await suggest("2026-05-03", "Put Medium Raw on my reading list.", { items: [item("Medium Raw", { workMedium: "book" })] });
    expect(first.wishes[0]?.thing).toEqual({ id: raw?.id, kind: "work", name: "Medium Raw", choices: [] });
    await accept(first.wishes[0]!);
    const second = await suggest("2026-05-04", "Put Medium Raw on my reading list!", { items: [item("Medium Raw", { workMedium: "book" })] });
    expect(second.wishes).toMatchObject([{ status: "accepted", list: { name: "To read" } }]);
    // The run before it is another day's, so its wish has an id of its own.
    expect(second.wishes[0]?.id).not.toBe(first.wishes[0]?.id);
  });
});

describe("something for a list in a quick note", () => {
  const date = "2026-05-10";

  it("uses the note up when it goes on the list, with who suggested it", async () => {
    const jotted = await note(date, "add Babel to my reading list, Marcus recommended it");
    const session = await suggest(date, "", { items: [item("Babel", { workMedium: "book", suggestedBy: "Marcus" })] });
    const [wish] = session.wishes;
    expect(wish).toMatchObject({ noteId: jotted.id, suggestedBy: { name: "Marcus", fresh: {} }, list: { name: "To read" } });
    const page = await accept(wish!);
    expect(page.items.find((one) => one.id === wish?.id)).toMatchObject({ suggestedBy: { name: "Marcus" } });
    expect((await day(date)).notes[0]).toMatchObject({ status: "used", usedIn: [{ id: wish?.id, title: "To read" }] });
  });

  it("keeps the note used when an entry that has it too is deleted", async () => {
    const [jotted] = (await day(date)).notes;
    const id = randomUUID();
    expect((await send("PUT", `/api/entries/${id}`, { date, title: "Talked books", links: [], noteIds: [jotted?.id] })).status).toBe(201);
    expect((await day(date)).notes[0]?.usedIn).toHaveLength(2);
    expect((await send("DELETE", `/api/entries/${id}`)).status).toBe(200);
    expect((await day(date)).notes[0]).toMatchObject({ status: "used", usedIn: [{ title: "To read" }] });
  });

  it("takes only a note of yours", async () => {
    const theirs = await note(date, "add Hamnet to my reading list", other);
    const list = (await read<ListDTO[]>("/api/lists")).find(({ name }) => name === "To read");
    const id = randomUUID();
    const res = await send("PUT", `/api/lists/${list?.id}/items/${randomUUID()}`, { thingId: id, newThings: [{ id, kind: "work", name: "Hamnet", data: { medium: "book" } }], noteId: theirs.id });
    expect(res.status).toBe(400);
    expect(await thing("Hamnet")).toBeUndefined();
  });
});
