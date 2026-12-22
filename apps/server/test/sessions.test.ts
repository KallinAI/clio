import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import type {
  ConnectionsDTO,
  DayDTO,
  DaySummaryDTO,
  EntryDTO,
  NoteUploadResult,
  OpenDaysDTO,
  ProposalDTO,
  SessionDTO,
  ThingDTO,
} from "@clio/schema";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Assistant, AssistantProblem, type AssistantRequest } from "../src/assist/provider.ts";
import { daySessions, entries } from "../src/db/schema.ts";
import { importText } from "../src/import/load.ts";
import { createUser } from "../src/users.ts";
import { calendar, event, type FakeCalendar, startFakeCalendar } from "./fake-calendar.ts";
import { type FakeImmich, startFakeImmich } from "./fake-immich.ts";
import { BASE_URL, createTestContext, type TestContext } from "./helpers.ts";

const OWNER = "owner@example.com";
const OTHER = "other@example.com";
const FRESH = "fresh@example.com";
const SAMPLE = readFileSync(new URL("../../../fixtures/sample.jsonl", import.meta.url), "utf8");

/** A stand-in model: answers with whatever the test lined up, and remembers what it was asked. */
function fakeAssistant() {
  const calls: AssistantRequest[] = [];
  const replies: unknown[] = [];
  let gate: Promise<void> | null = null;
  const assistant: Assistant = {
    provider: "fake",
    model: "fake-1",
    async extract(request) {
      calls.push(request);
      if (gate) await gate;
      if (replies.length === 0) throw new Error("the test lined up no reply");
      const value = replies.shift();
      if (value instanceof Error) throw value;
      return { value, model: "fake-1", usage: { input_tokens: 1 } };
    },
  };
  return {
    assistant,
    calls,
    next: (...values: unknown[]) => void replies.push(...values),
    /** Makes the model wait. Call what this returns to let it answer. */
    hold() {
      let release = () => {};
      gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      return () => {
        gate = null;
        release();
      };
    },
  };
}

const link = (role: string, name: string, extra: Record<string, unknown> = {}) => ({
  role,
  name,
  kind: null,
  workMedium: null,
  medium: null,
  reaction: null,
  progress: null,
  season: null,
  episodes: null,
  ...extra,
});
const entry = (title: string, links: unknown[] = [], extra: Record<string, unknown> = {}) => ({
  title,
  body: null,
  tags: [],
  notes: [],
  photos: [],
  links,
  ...extra,
});
const reply = (found: unknown[], questions: unknown[] = []) => ({ outline: [], entries: found, questions });

let ctx: TestContext;
let plain: TestContext;
let immich: FakeImmich;
let calendars: FakeCalendar;
let model: ReturnType<typeof fakeAssistant>;
let cookie: string;
let otherCookie: string;
let sample: Record<string, ThingDTO>;

beforeAll(async () => {
  model = fakeAssistant();
  immich = await startFakeImmich();
  calendars = await startFakeCalendar();
  ctx = await createTestContext({ IMMICH_URL: immich.url, CALENDAR_LOCAL_HOSTS: calendars.host }, { assistant: model.assistant });
  const owner = await createUser(ctx.db, { email: OWNER, name: "Owner" });
  await createUser(ctx.db, { email: OTHER, name: "Other" });
  await createUser(ctx.db, { email: FRESH, name: "Fresh" });
  expect((await importText(ctx.db, owner.id, SAMPLE)).ok).toBe(true);
  cookie = await ctx.login(OWNER);
  otherCookie = await ctx.login(OTHER);
  sample = Object.fromEntries((await things()).map((thing) => [thing.name, thing]));

  plain = await createTestContext();
  await createUser(plain.db, { email: OWNER, name: "Owner" });
});

afterAll(async () => {
  await ctx.cleanup();
  await plain.cleanup();
  await immich.close();
  await calendars.close();
});

function send(method: string, path: string, body: unknown, as: string | null = cookie, on = ctx) {
  return on.app.request(path, {
    method,
    headers: { "content-type": "application/json", origin: BASE_URL, ...(as ? { cookie: as } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function read<T>(path: string, as = cookie, on = ctx): Promise<T> {
  const res = await on.get(path, { cookie: as });
  expect(res.status).toBe(200);
  return (await res.json()) as T;
}

const things = (as = cookie) => read<ThingDTO[]>("/api/things", as);
const day = (date: string, as = cookie) => read<DayDTO>(`/api/days/${date}`, as);

const at = (date: string, time = "12:00:00") => ({ capturedAt: `${date}T${time}.000-06:00`, timezone: "America/Chicago" });

async function note(date: string, extra: Record<string, unknown> = {}, as = cookie) {
  const res = await send("PUT", `/api/notes/${randomUUID()}`, { ...at(date), ...extra }, as);
  expect(res.status).toBe(201);
  return ((await res.json()) as NoteUploadResult).note;
}

/** Asks for suggestions and waits until the stand-in model has answered. */
async function suggest(date: string, journal: string, lined: unknown[], options: { compact?: boolean } = {}): Promise<SessionDTO> {
  model.next(...lined);
  const res = await send("POST", `/api/days/${date}/suggest`, { journal, ...options });
  expect(res.status).toBe(202);
  await ctx.sessions.idle();
  const session = (await day(date)).session;
  if (!session) throw new Error("no session on the day");
  return session;
}

async function answer(sessionId: string, body: unknown, as = cookie): Promise<DayDTO> {
  const res = await send("POST", `/api/sessions/${sessionId}/answers`, body, as);
  expect(res.status).toBe(200);
  return (await res.json()) as DayDTO;
}

/** What the app sends to accept a suggestion: the suggestion, as an entry, under the suggestion's id. */
function asSave(date: string, proposal: ProposalDTO) {
  const place = proposal.links.find((item) => item.role === "at")?.thing;
  const fresh = new Map(proposal.links.filter((item) => item.thing.fresh).map((item) => [item.thing.id, item.thing]));
  return {
    date,
    title: proposal.title,
    body: proposal.body,
    tags: proposal.tags,
    links: proposal.links.map((item) => ({ thingId: item.thing.id, role: item.role, detail: item.detail })),
    newThings: [...fresh.values()].map((thing) => ({
      id: thing.id,
      kind: thing.kind,
      name: thing.name,
      data: thing.fresh?.data,
      ...(thing.kind === "dish" && place ? { placeId: place.id } : {}),
      ...(thing.fresh?.allowSameName ? { allowSameName: true } : {}),
    })),
    noteIds: proposal.noteIds,
    photos: proposal.photos,
    events: proposal.events,
  };
}

const accept = (date: string, proposal: ProposalDTO) => send("PUT", `/api/entries/${proposal.id}`, asSave(date, proposal));

/** Makes a person by hand, the only way one is made: inside an entry. */
async function person(name: string, date: string, allowSameName = false) {
  const id = randomUUID();
  const res = await send("PUT", `/api/entries/${randomUUID()}`, {
    date,
    title: `Met ${name}`,
    links: [{ thingId: id, role: "with", detail: { medium: "in_person" } }],
    newThings: [{ id, kind: "person", name, ...(allowSameName ? { allowSameName: true } : {}) }],
  });
  expect(res.status).toBe(201);
  return id;
}

const first = <T>(list: T[]): T => {
  const item = list[0];
  if (item === undefined) throw new Error("expected at least one");
  return item;
};

describe("the narration", () => {
  it("is kept exactly as written when no assistant is set up", async () => {
    const mine = await plain.login(OWNER);
    const before = await read<DayDTO>("/api/days/2026-02-01", mine, plain);
    expect(before.assistant).toBe(false);
    expect(before.journal).toBeNull();
    expect(before.session).toBeNull();

    const text = "Quiet day.\n\n  Walked to the lake.  ";
    expect((await send("PUT", "/api/days/2026-02-01/journal", { text }, mine, plain)).status).toBe(200);
    const after = await read<DayDTO>("/api/days/2026-02-01", mine, plain);
    expect(after.journal).toBe(text);
    expect(after.status).toBe("open");

    // A day with only a narration is listed with the other days.
    const listed = await read<DaySummaryDTO[]>("/api/days", mine, plain);
    expect(listed.find((item) => item.date === "2026-02-01")).toMatchObject({ told: true, entries: 0, notes: 0 });

    const asked = await send("POST", "/api/days/2026-02-01/suggest", {}, mine, plain);
    expect(asked.status).toBe(409);
    expect(((await asked.json()) as { error: string }).error).toMatch(/by hand/);

    expect((await send("PUT", "/api/days/2026-02-01/journal", { text: "  " }, mine, plain)).status).toBe(200);
    expect((await read<DayDTO>("/api/days/2026-02-01", mine, plain)).journal).toBeNull();
  });

  it("belongs to one account and refuses what cannot be saved", async () => {
    expect((await send("PUT", "/api/days/2026-02-02/journal", { text: "Mine alone" })).status).toBe(200);
    expect((await day("2026-02-02")).journal).toBe("Mine alone");
    expect((await day("2026-02-02", otherCookie)).journal).toBeNull();
    expect((await send("PUT", "/api/days/2026-02-02/journal", { text: "bad \u0000 char" })).status).toBe(400);
    expect((await send("PUT", "/api/days/2026-02-02/journal", { text: "x" }, null)).status).toBe(401);
    expect((await send("PUT", "/api/days/not-a-day/journal", { text: "x" })).status).toBe(400);
    expect((await day("2026-02-02")).journal).toBe("Mine alone");
  });
});

describe("suggestions", () => {
  const DATE = "2026-02-03";
  let proposal: ProposalDTO;
  let jotted: string;

  it("need something to go on", async () => {
    const res = await send("POST", "/api/days/2026-02-04/suggest", { journal: "   " });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe("Write or say something about the day first.");
    expect(model.calls).toHaveLength(0);
  });

  it("are worked out in the background, once, from the narration and the notes with words", async () => {
    jotted = (await note(DATE, { text: "Dinner at Joe's with Grandma, had the short rib" })).id;
    // A photo with no words: a model cannot look at it, so it is not numbered for it.
    await note(DATE, {
      ...at(DATE, "13:00:00"),
      attachments: [{ clientId: randomUUID(), kind: "photo", mimeType: "image/jpeg", byteSize: 10 }],
    });
    expect((await day(DATE)).assistant).toBe(true);

    const release = model.hold();
    model.next(
      reply([
        entry(
          "Dinner at Joe's with Grandma",
          [
            link("at", "Joe's"),
            link("with", "Grandma", { medium: "in_person" }),
            link("ate", "short rib", { reaction: "loved" }),
            link("with", "Priya", { medium: "in_person" }),
          ],
          { body: "Grandma brought her friend Priya.", tags: ["#Family", " family ", "Birthday", "dinner"], notes: [1, 7] },
        ),
      ]),
    );
    const journal = "Had a birthday dinner with Grandma at Joe's. She brought her friend Priya. #Family";
    const started = await send("POST", `/api/days/${DATE}/suggest`, { journal });
    expect(started.status).toBe(202);
    const running = (await started.json()) as DayDTO;
    expect(running.session?.status).toBe("running");
    expect(running.session?.proposals).toEqual([]);
    expect(running.journal).toBe(journal);

    // Pressing again while it runs starts nothing new.
    const again = (await (await send("POST", `/api/days/${DATE}/suggest`, {})).json()) as DayDTO;
    expect(again.session?.id).toBe(running.session?.id);
    release();
    await ctx.sessions.idle();
    expect(model.calls).toHaveLength(1);

    const asked = first(model.calls);
    expect(asked.text).toContain("Tuesday, February 3, 2026");
    expect(asked.text).toContain(journal);
    expect(asked.text).toContain("1. [12:00] Dinner at Joe's with Grandma, had the short rib");
    expect(asked.text).not.toContain("2. [");
    expect(asked.known).toContain("- Grandma Jo (also: Grandma)");
    expect(asked.known).toContain("- Joe's Diner");
    expect(asked.known).toContain("Tags in use: birthday");

    const session = (await day(DATE)).session;
    expect(session?.status).toBe("done");
    expect(session?.journal).toBe(journal);
    proposal = first(session?.proposals ?? []);
    expect(proposal).toMatchObject({
      status: "open",
      title: "Dinner at Joe's with Grandma",
      body: "Grandma brought her friend Priya.",
      // One you wrote with a #, and one that is in the log already, spelled the way it is there.
      tags: ["Family", "birthday"],
      noteIds: [jotted],
      waitingOn: [],
    });
    const [place, grandma, dish, priya] = proposal.links;
    // Names in the log are matched: a short name, another name, and a dish at that place.
    expect(place).toEqual({ role: "at", detail: {}, thing: { id: sample["Joe's Diner"]?.id, kind: "place", name: "Joe's Diner" } });
    expect(grandma).toEqual({
      role: "with",
      detail: { medium: "in_person" },
      thing: { id: sample["Grandma Jo"]?.id, kind: "person", name: "Grandma Jo" },
    });
    expect(dish).toEqual({ role: "ate", detail: { reaction: "loved" }, thing: { id: sample["Short rib"]?.id, kind: "dish", name: "Short rib" } });
    // A name that is not in the log is new, and only on the suggestion so far.
    expect(priya?.thing).toMatchObject({ kind: "person", name: "Priya", fresh: { data: {}, allowSameName: false } });
    // Nothing is asked about what is settled; the open prompt is all that is left.
    expect(session?.questions.map((question) => question.kind)).toEqual(["text"]);
  });

  it("are not part of the log until accepted", async () => {
    const now = await day(DATE);
    expect(now.entries).toEqual([]);
    expect(now.notes.find((item) => item.id === jotted)?.status).toBe("inbox");
    expect((await things()).some((thing) => thing.name === "Priya")).toBe(false);
    expect((await read<EntryDTO[]>("/api/entries")).some((item) => item.title === proposal.title)).toBe(false);
  });

  it("become entries when accepted, and stay accepted", async () => {
    const res = await accept(DATE, proposal);
    expect(res.status).toBe(201);
    const saved = (await res.json()) as EntryDTO;
    expect(saved.id).toBe(proposal.id);
    expect(saved.links.map((item) => item.thing.name)).toEqual(["Joe's Diner", "Grandma Jo", "Short rib", "Priya"]);

    const now = await day(DATE);
    expect(now.entries.map((item) => item.id)).toEqual([proposal.id]);
    expect(now.notes.find((item) => item.id === jotted)?.status).toBe("used");
    expect(first(now.session?.proposals ?? []).status).toBe("accepted");
    const priya = (await things()).find((thing) => thing.name === "Priya");
    expect(priya?.id).toBe(proposal.links[3]?.thing.id);
    const [row] = await ctx.db.select({ source: entries.source }).from(entries).where(eq(entries.id, proposal.id));
    expect(row?.source).toBe("session");

    // Sending the same acceptance again changes nothing.
    expect((await accept(DATE, proposal)).status).toBe(200);
    expect((await things()).filter((thing) => thing.name === "Priya")).toHaveLength(1);

    // An accepted one cannot be turned down; and deleting its entry does not bring the suggestion back.
    expect((await send("PUT", `/api/proposals/${proposal.id}`, { status: "rejected" })).status).toBe(409);
    expect((await send("DELETE", `/api/entries/${proposal.id}`, undefined)).status).toBe(200);
    const after = await day(DATE);
    expect(after.entries).toEqual([]);
    expect(first(after.session?.proposals ?? []).status).toBe("accepted");
  });

  it("can be turned down and put back", async () => {
    const session = await suggest("2026-02-05", "Coffee, then a walk.", [reply([entry("Coffee"), entry("A walk")])]);
    const [, walk] = session.proposals;
    if (!walk) throw new Error("expected two suggestions");
    const down = (await (await send("PUT", `/api/proposals/${walk.id}`, { status: "rejected" })).json()) as DayDTO;
    expect(down.session?.proposals.map((item) => item.status)).toEqual(["open", "rejected"]);
    const back = (await (await send("PUT", `/api/proposals/${walk.id}`, { status: "open" })).json()) as DayDTO;
    expect(back.session?.proposals.map((item) => item.status)).toEqual(["open", "open"]);

    // Somebody else's suggestion does not exist as far as you can tell.
    expect((await send("PUT", `/api/proposals/${walk.id}`, { status: "rejected" }, otherCookie)).status).toBe(404);
    expect((await send("PUT", `/api/proposals/${randomUUID()}`, { status: "rejected" })).status).toBe(404);
    expect((await send("PUT", `/api/proposals/${walk.id}`, { status: "accepted" })).status).toBe(400);
    expect((await day("2026-02-05", otherCookie)).session).toBeNull();
  });

  it("drop what is empty and keep what is too long within bounds", async () => {
    const session = await suggest("2026-02-06", "Long day.", [
      reply(
        [entry("   "), entry("x".repeat(500), [link("with", "   ")]), entry("Real", [link("mentioned", "Nobody Known")])],
        [{ text: "About the empty one?", entry: 1, choices: [] }, { text: "About Real?", entry: 3, choices: ["Yes", "No", "Yes"] }],
      ),
    ]);
    expect(session.proposals.map((item) => item.title?.length)).toEqual([300, 4]);
    // A mention with no kind that matches nothing in the log is left out.
    expect(session.proposals.map((item) => item.links)).toEqual([[], []]);
    const [aboutDay, aboutReal] = session.questions;
    // A question about an entry that was dropped is about the day; the other follows its entry.
    expect(aboutDay).toMatchObject({ kind: "text", proposalId: null });
    expect(aboutReal).toMatchObject({ kind: "choice", proposalId: session.proposals[1]?.id });
    expect(aboutReal?.choices).toEqual([
      { value: "Yes", label: "Yes" },
      { value: "No", label: "No" },
    ]);
  });
});

describe("matching names", () => {
  let kim: string;
  let park: string;

  beforeAll(async () => {
    kim = await person("Alex Kim", "2026-01-05");
    park = await person("Alex Park", "2026-01-06");
  });

  it("asks when a name fits more than one, and holds the suggestion until then", async () => {
    const session = await suggest("2026-02-10", "Called Alex.", [reply([entry("Call with Alex", [link("with", "Alex", { medium: "call" })])])]);
    const question = first(session.questions);
    expect(question).toMatchObject({ kind: "which", text: "Which Alex do you mean?", state: "open", proposalId: null });
    expect(question.choices).toEqual([
      { value: kim, label: "Alex Kim" },
      { value: park, label: "Alex Park" },
      { value: "new", label: "Someone new" },
    ]);
    const before = first(session.proposals);
    expect(before.waitingOn).toEqual([question.id]);
    expect(first(before.links).thing.fresh).toBeDefined();
    // Until it is answered the name is marked as undecided, so the page does not call Alex someone new.
    expect(first(before.links).unsure).toBe(true);

    // Only one of the answers offered will do.
    expect((await send("POST", `/api/sessions/${session.id}/answers`, { questionId: question.id, answer: randomUUID() })).status).toBe(400);
    expect((await send("POST", `/api/sessions/${session.id}/answers`, { questionId: question.id, answer: park }, otherCookie)).status).toBe(404);

    const after = (await answer(session.id, { questionId: question.id, answer: park })).session;
    const settled = first(after?.proposals ?? []);
    expect(first(settled.links).thing).toEqual({ id: park, kind: "person", name: "Alex Park" });
    expect(first(settled.links).unsure).toBeUndefined();
    expect(settled.waitingOn).toEqual([]);
    expect(first(after?.questions ?? [])).toMatchObject({ state: "answered", answer: park, needsUpdate: false });
  });

  it("asks when the model picked one of them by itself, and leaves out who the day never mentions", async () => {
    const session = await suggest("2026-03-20", "Lunch with Alex.", [
      reply([entry("Lunch with Alex Kim", [link("with", "Alex Kim", { medium: "in_person" }), link("with", "Sam Rivera", { medium: "in_person" })])]),
    ]);
    const lunch = first(session.proposals);
    expect(lunch.title).toBe("Lunch with Alex");
    expect(lunch.links.map((item) => ({ name: item.thing.name, unsure: item.unsure }))).toEqual([{ name: "Alex", unsure: true }]);
    expect(first(session.questions)).toMatchObject({ kind: "which", text: "Which Alex do you mean?" });
  });

  it("remembers the answer the next time the same day is worked out", async () => {
    const session = await suggest("2026-02-10", "Called Alex. Then called Alex again.", [
      reply([entry("Second call with Alex", [link("with", "Alex", { medium: "call" })])]),
    ]);
    expect(first(first(session.proposals).links).thing).toEqual({ id: park, kind: "person", name: "Alex Park" });
    expect(session.questions.some((question) => question.kind === "which")).toBe(false);
  });

  it("makes someone new on purpose when that is the answer", async () => {
    const session = await suggest("2026-02-11", "Met another Alex.", [reply([entry("Met Alex", [link("with", "Alex", { medium: "in_person" })])])]);
    const question = first(session.questions);
    const after = (await answer(session.id, { questionId: question.id, answer: "new" })).session;
    const thing = first(first(after?.proposals ?? []).links).thing;
    expect(thing).toMatchObject({ kind: "person", name: "Alex", fresh: { allowSameName: true } });
    expect(first(first(after?.proposals ?? []).links).unsure).toBeUndefined();
    expect(first(after?.proposals ?? []).waitingOn).toEqual([]);
  });

  it("asks about two things with the very same name, and tells them apart where it can", async () => {
    await person("Grandma", "2026-01-07", true);
    const session = await suggest("2026-02-12", "Saw Grandma.", [reply([entry("Saw Grandma", [link("with", "Grandma", { medium: "in_person" })])])]);
    const question = first(session.questions);
    expect(question.kind).toBe("which");
    expect(question.choices.map((choice) => choice.label)).toEqual(["Grandma", "Grandma Jo (grandmother)", "Someone new"]);
    // Skipped, it stays a new name; saving it would then ask the same-name question, as for an entry by hand.
    const skipped = (await answer(session.id, { questionId: question.id, skip: true })).session;
    expect(first(skipped?.questions ?? [])).toMatchObject({ state: "skipped", answer: null });
    const held = first(skipped?.proposals ?? []);
    expect(held.waitingOn).toEqual([]);
    const res = await accept("2026-02-12", held);
    expect(res.status).toBe(409);
    expect(((await res.json()) as { sameName: unknown[] }).sameName).toHaveLength(1);
  });

  it("treats a dish as its name together with its place", async () => {
    const session = await suggest("2026-02-13", "Lunch at Luigi's, dinner at Joe's.", [
      reply([
        entry("Lunch at Luigi's", [link("at", "Luigi's"), link("ate", "Short rib")]),
        entry("Dinner at Joe's", [link("at", "Joe's Diner"), link("ate", "Short rib"), link("drank", "House red")]),
      ]),
    ]);
    const [lunch, dinner] = session.proposals;
    // The same dish name at a new place is a new dish.
    expect(lunch?.links[0]?.thing).toMatchObject({ kind: "place", name: "Luigi's", fresh: { data: {} } });
    expect(lunch?.links[1]?.thing.fresh).toBeDefined();
    expect(lunch?.links[1]?.thing.id).not.toBe(sample["Short rib"]?.id);
    expect(dinner?.links[1]?.thing).toEqual({ id: sample["Short rib"]?.id, kind: "dish", name: "Short rib" });
    expect(dinner?.links[2]?.thing).toMatchObject({ kind: "dish", name: "House red", fresh: { data: {} } });

    // What is new gets a "how was it"; what is known does not.
    const asked = session.questions.filter((question) => question.kind === "reaction").map((question) => question.text);
    expect(asked).toEqual(["How was Luigi's?", "How was Short rib?", "How was House red?"]);

    // Accepting the lunch makes the place and its dish together.
    if (!lunch) throw new Error("no lunch");
    expect((await accept("2026-02-13", lunch)).status).toBe(201);
    const all = await things();
    const luigis = all.find((thing) => thing.name === "Luigi's");
    expect(all.filter((thing) => thing.name === "Short rib").map((thing) => thing.place?.id).sort()).toEqual(
      [luigis?.id, sample["Joe's Diner"]?.id].sort(),
    );
  });

  it("makes someone named in two suggestions once", async () => {
    const session = await suggest("2026-02-14", "Breakfast and a film with Dana.", [
      reply([
        entry("Breakfast with Dana", [link("with", "Dana", { medium: "in_person" })]),
        entry("Watched Arrival with Dana", [
          link("with", "dana", { medium: "in_person" }),
          link("watched", "Arrival", { workMedium: null, progress: "finished", season: 2.5, episodes: " " }),
        ]),
      ]),
    ]);
    const [breakfast, film] = session.proposals;
    if (!breakfast || !film) throw new Error("expected two suggestions");
    expect(first(film.links).thing.id).toBe(first(breakfast.links).thing.id);
    // A film with no kind given is taken for a movie; a season that is not a whole number is dropped.
    expect(film.links[1]).toMatchObject({ detail: { progress: "finished" }, thing: { kind: "work", fresh: { data: { medium: "movie" } } } });

    expect((await accept("2026-02-14", breakfast)).status).toBe(201);
    // Now that Dana is in the log, the other suggestion no longer calls her new.
    const later = (await day("2026-02-14")).session?.proposals[1];
    if (!later) throw new Error("the second suggestion is gone");
    expect(first(later.links).thing).toEqual({ id: first(breakfast.links).thing.id, kind: "person", name: "Dana" });
    expect((await accept("2026-02-14", later)).status).toBe(201);
    expect((await things()).filter((thing) => thing.name === "Dana")).toHaveLength(1);
  });
});

describe("questions", () => {
  it("ask how you were with someone, and the answer goes on the suggestion", async () => {
    const session = await suggest("2026-02-20", "Sam, Priya and I caught up.", [
      reply([entry("Caught up with Sam", [link("with", "Sam"), link("with", "Priya")])]),
    ]);
    const question = first(session.questions);
    expect(question).toMatchObject({ kind: "medium", text: "How were you with Sam Rivera and Priya?", proposalId: first(session.proposals).id });
    expect(question.choices.map((choice) => choice.value)).toEqual(["in_person", "call", "video", "message", "unknown"]);
    expect(first(session.proposals).waitingOn).toEqual([question.id]);

    const after = (await answer(session.id, { questionId: question.id, answer: "video" })).session;
    const settled = first(after?.proposals ?? []);
    expect(settled.links.map((item) => item.detail)).toEqual([{ medium: "video" }, { medium: "video" }]);
    expect(settled.waitingOn).toEqual([]);

    // An answer can be changed.
    const changed = (await answer(session.id, { questionId: question.id, answer: "unknown" })).session;
    expect(first(changed?.proposals ?? []).links.map((item) => item.detail.medium)).toEqual(["unknown", "unknown"]);
  });

  it("ask how something new was", async () => {
    const session = await suggest("2026-02-21", "Tiramisu at Joe's.", [
      reply([entry("Dessert at Joe's", [link("at", "Joe's Diner"), link("ate", "Tiramisu")])]),
    ]);
    const question = first(session.questions);
    expect(question).toMatchObject({ kind: "reaction", text: "How was Tiramisu?" });
    const after = (await answer(session.id, { questionId: question.id, answer: "loved" })).session;
    expect(first(after?.proposals ?? []).links[1]?.detail).toEqual({ reaction: "loved" });
  });

  const busy = () =>
    reply(
      [
        entry("One", [link("with", "Alex"), link("at", "Brand New Bar")]),
        entry("Two", [link("with", "Sam")]),
        entry("Three", [link("ate", "Ramen")]),
      ],
      [
        { text: "Who was at lunch?", entry: 2, choices: [] },
        { text: "Which film?", entry: null, choices: ["Arrival", "Dune"] },
        { text: "Where was dinner?", entry: null, choices: [] },
        { text: "A fourth the model should not have asked?", entry: null, choices: [] },
      ],
    );

  it("are at most five, in order of what matters for saving correctly", async () => {
    const session = await suggest("2026-02-22", "A busy day.", [busy()]);
    expect(session.questions.map((question) => question.kind)).toEqual(["which", "medium", "medium", "text", "choice"]);
    expect(session.questions.map((question) => question.text)).toEqual([
      "Which Alex do you mean?",
      "How were you with Alex?",
      "How were you with Sam Rivera?",
      "Who was at lunch?",
      "Which film?",
    ]);
  });

  it("are at most two when catching up on an older day", async () => {
    const session = await suggest("2026-02-23", "A busy day.", [busy()], { compact: true });
    expect(session.questions.map((question) => question.kind)).toEqual(["which", "medium"]);
  });

  it("stop for the day at \"that's enough\"", async () => {
    const session = await suggest("2026-02-24", "A busy day.", [busy()]);
    expect(session.questions).toHaveLength(5);
    const after = (await answer(session.id, { enough: true })).session;
    expect(after?.questions).toEqual([]);
    // Nothing waits on a question that will not be asked.
    expect(after?.proposals.map((item) => item.waitingOn)).toEqual([[], [], []]);
    const again = await suggest("2026-02-24", "A busy day, told again.", [busy()]);
    expect(again.questions).toEqual([]);
  });

  it("go away with the suggestion they are about", async () => {
    const session = await suggest("2026-02-25", "A busy day.", [busy()]);
    const [, two] = session.proposals;
    if (!two) throw new Error("expected three suggestions");
    await send("PUT", `/api/proposals/${two.id}`, { status: "rejected" });
    const after = (await day("2026-02-25")).session;
    // The "how were you with Sam" and "who was at lunch" questions were about the one turned down.
    expect(after?.questions.map((question) => question.text)).toEqual(["Which Alex do you mean?", "How were you with Alex?", "Which film?"]);
  });

  it("carry what you answered into the next run, and are not asked twice", async () => {
    const DATE = "2026-02-26";
    const session = await suggest(DATE, "Lunch, then a film.", [
      reply([entry("Lunch"), entry("A film"), entry("Nap")], [{ text: "Who was at lunch?", entry: 1, choices: [] }]),
    ]);
    const [lunch, , nap] = session.proposals;
    const [who, open] = session.questions;
    if (!lunch || !nap || !who || !open) throw new Error("not what was lined up");
    expect(open.text).toBe("Is there anything else about the day you want to remember?");

    const answered = (await answer(session.id, { questionId: who.id, answer: "  Sam, the whole time  " })).session;
    expect(first(answered?.questions ?? [])).toMatchObject({ state: "answered", answer: "Sam, the whole time", needsUpdate: true });
    await answer(session.id, { questionId: open.id, skip: true });
    expect((await accept(DATE, lunch)).status).toBe(201);
    await send("PUT", `/api/proposals/${nap.id}`, { status: "rejected" });

    const before = model.calls.length;
    const again = await suggest(DATE, "Lunch, then a film.", [
      reply([entry("A film")], [{ text: "who was at LUNCH?", entry: null, choices: [] }, { text: "Which cinema?", entry: 1, choices: [] }]),
    ]);
    const asked = model.calls[before];
    expect(asked?.text).toContain("<already_saved>\n- Lunch");
    expect(asked?.text).toContain("<turned_down>\n- Nap");
    expect(asked?.text).toContain("- Who was at lunch?\n  Answer: Sam, the whole time");
    expect(asked?.text).toContain("- Is there anything else about the day you want to remember?\n  (skipped)");
    // The repeated question and the open prompt are not asked again.
    expect(again.questions.map((question) => question.text)).toEqual(["Which cinema?"]);
  });

  it("count against the day across runs", async () => {
    const DATE = "2026-02-27";
    const session = await suggest(DATE, "A busy day.", [busy()]);
    for (const question of session.questions.slice(0, 4)) await answer(session.id, { questionId: question.id, skip: true });
    const again = await suggest(DATE, "A busy day, some of it with Priya.", [reply([entry("One", [link("with", "Priya")])], [{ text: "Something new?", entry: null, choices: [] }])]);
    // Four of the five were used up, so one is left.
    expect(again.questions.map((question) => question.text)).toEqual(["How were you with Priya?"]);
  });
});

describe("when the model lets you down", () => {
  it("asks once more for a reply it cannot use", async () => {
    const before = model.calls.length;
    const session = await suggest("2026-03-01", "A day.", [{ entries: "not a list" }, reply([entry("A day")])]);
    expect(session.status).toBe("done");
    expect(model.calls.length - before).toBe(2);
    const [row] = await ctx.db.select({ transcript: daySessions.transcript, model: daySessions.model }).from(daySessions).where(eq(daySessions.id, session.id));
    expect(row?.model).toBe("fake-1");
    expect(row?.transcript.map((exchange) => exchange.problem === null)).toEqual([false, true]);
    // What was sent and what came back are both kept.
    expect(row?.transcript[1]?.user).toContain("A day.");
    expect(row?.transcript[1]?.reply).toMatchObject({ entries: [{ title: "A day" }] });
  });

  it("gives up after two, in plain words", async () => {
    const before = model.calls.length;
    const session = await suggest("2026-03-02", "A day.", [{ nope: true }, "still not it"]);
    expect(session).toMatchObject({ status: "failed", error: "The assistant's answer could not be read. Please try again.", proposals: [] });
    expect(model.calls.length - before).toBe(2);
  });

  it("does not repeat a request that was turned away", async () => {
    const before = model.calls.length;
    const session = await suggest("2026-03-03", "A day.", [new AssistantProblem("The assistant is busy right now. Try again in a minute.")]);
    expect(session).toMatchObject({ status: "failed", error: "The assistant is busy right now. Try again in a minute." });
    expect(model.calls.length - before).toBe(1);
    // And it can simply be tried again.
    expect((await suggest("2026-03-03", "A day.", [reply([entry("A day")])])).status).toBe("done");
  });

  it("stops waiting for a run that never finished", async () => {
    const DATE = "2026-03-04";
    const release = model.hold();
    model.next(reply([entry("Late")]), reply([entry("Second try")]));
    const started = (await (await send("POST", `/api/days/${DATE}/suggest`, { journal: "A day." })).json()) as DayDTO;
    await ctx.db
      .update(daySessions)
      .set({ createdAt: sql`now() - interval '4 minutes'` })
      .where(eq(daySessions.id, started.session?.id ?? ""));
    expect((await day(DATE)).session).toMatchObject({ status: "failed", error: "The assistant took too long to answer. Please try again." });

    // Trying again starts a new run instead of waiting on the old one.
    const again = (await (await send("POST", `/api/days/${DATE}/suggest`, {})).json()) as DayDTO;
    expect(again.session?.id).not.toBe(started.session?.id);
    expect(again.session?.status).toBe("running");
    release();
    await ctx.sessions.idle();
    expect((await day(DATE)).session?.status).toBe("done");
  });
});

describe("a day with photos", () => {
  const JOES: [number, number] = [39.7817, -89.6501];
  const ELSEWHERE: [number, number] = [39.8301, -89.6436];
  const town: [string, string] = ["Springfield", "Illinois"];
  const jo = { id: randomUUID(), name: "Jo Smith" };
  const stranger = { id: randomUUID(), name: "Somebody Else" };
  const told = () => /<photos>\n([\s\S]*?)\n<\/photos>/.exec(model.calls.at(-1)?.text ?? "")?.[1]?.split("\n");
  const linksOf = (proposal: ProposalDTO) => proposal.links.map((item) => `${item.role} ${item.thing.name}${item.fromPhotos ? " (photos)" : ""}`);

  it("says nothing about photos while Immich is not connected", async () => {
    immich.add("2026-04-01T19:00:00", { spot: JOES });
    const session = await suggest("2026-04-01", "Dinner out.", [reply([entry("Dinner", [], { photos: [1] })])]);
    expect(told()).toBeUndefined();
    expect(first(session.proposals).photos).toEqual([]);
  });

  it("tells the model when, where and who, and puts the photos it picks on the suggestion", async () => {
    const DATE = "2026-04-02";
    expect((await send("PUT", "/api/connections/immich", { key: "stand-in-key" })).status).toBe(200);
    expect((await send("PUT", `/api/photo-people/${jo.id}`, { personId: sample["Grandma Jo"]?.id })).status).toBe(200);
    const dinner = [
      immich.add(`${DATE}T19:05:00`, { spot: JOES, town, people: [jo, stranger] }),
      immich.add(`${DATE}T19:40:00`, { spot: JOES, town }),
      immich.add(`${DATE}T20:10:00`, { spot: JOES, town, type: "VIDEO" }),
    ];
    immich.add(`${DATE}T22:30:00`);

    const session = await suggest(DATE, "Dinner at Joe's. Had the trout.", [
      reply([entry("Dinner at Joe's", [link("at", "Joe's Diner"), link("ate", "Trout")], { photos: [1] })], [{ text: "Who was there?", entry: 1, choices: [] }]),
    ]);
    // Joe's is in the log, but not yet where it is. Someone you have not named yet is not passed on.
    expect(told()).toEqual(["1. [19:05 to 20:10] 2 photos and 1 video, in Springfield, Illinois, with Grandma Jo", "2. [22:30] 1 photo"]);
    const proposal = first(session.proposals);
    expect(proposal.photos.map((photo) => photo.id)).toEqual(dinner.map((photo) => photo.id));
    expect(linksOf(proposal)).toEqual(["at Joe's Diner", "ate Trout", "with Grandma Jo (photos)"]);
    expect(proposal.links.find((item) => item.role === "with")?.detail).toEqual({ medium: "in_person" });
    expect(session.questions.map((question) => question.text)).not.toContain("Who was there?");

    expect((await accept(DATE, proposal)).status).toBe(201);
    expect(first((await day(DATE)).entries).sources.photos).toHaveLength(3);
  });

  it("does not offer photos again that are in an entry already", async () => {
    await suggest("2026-04-02", "Dinner at Joe's. Had the trout.", [reply([])]);
    expect(told()).toEqual(["1. [22:30] 1 photo"]);
  });

  it("knows the place the next time, from where the last photos there were taken", async () => {
    const DATE = "2026-04-09";
    immich.add(`${DATE}T12:15:00`, { spot: ELSEWHERE, town });
    const photo = immich.add(`${DATE}T19:20:00`, { spot: JOES, town, people: [jo] });
    const session = await suggest(DATE, "Went out for dinner, it was great.", [reply([entry("Dinner", [], { photos: [2] })])]);
    expect(told()).toEqual(["1. [12:15] 1 photo, in Springfield, Illinois", "2. [19:20] 1 photo, at Joe's Diner, with Grandma Jo"]);
    const proposal = first(session.proposals);
    expect(linksOf(proposal)).toEqual(["at Joe's Diner (photos)", "with Grandma Jo (photos)"]);
    expect(proposal.photos.map((one) => one.id)).toEqual([photo.id]);
    expect(proposal.waitingOn).toEqual([]);
  });

  it("goes on without them when Immich is away", async () => {
    immich.state.down = true;
    const session = await suggest("2026-04-09", "Went out for dinner, it was great.", [reply([entry("Dinner")])]);
    immich.state.down = false;
    expect(session.status).toBe("done");
    expect(told()).toBeUndefined();
    expect(first(session.proposals).photos).toEqual([]);
  });

  it("still reads a day that was worked out before photos were a part of it", async () => {
    const DATE = "2026-04-10";
    const session = await suggest(DATE, "A walk.", [reply([entry("Walk")])]);
    await ctx.db.execute(sql`update day_sessions set extraction = extraction #- '{entries,0,photos}' where id = ${session.id}`);
    expect(first((await day(DATE)).session?.proposals ?? [])).toMatchObject({ title: "Walk", photos: [] });
  });
});

describe("a day with a calendar", () => {
  const DATE = "2026-04-16";
  const linksOf = (proposal: ProposalDTO) => proposal.links.map((item) => `${item.role} ${item.thing.name}${item.fromCalendar ? " (calendar)" : ""}`);

  it("fills in what you left out from the event an entry is about, and tells the model nothing of it", async () => {
    calendars.state.pages["/mine.ics"] = calendar(
      "Mine",
      event("dentist", "DTSTART:20260416T140000Z\nDTEND:20260416T150000Z\nSUMMARY:Dentist"),
      event("dinner", "DTSTART:20260416T230000Z\nDTEND:20260417T010000Z\nSUMMARY:Dinner with Grandma Jo\nLOCATION:Joe's Diner\\, 12 Main St\\, Springfield\\, IL"),
      event("concert", "DTSTART:20260417T013000Z\nDTEND:20260417T040000Z\nSUMMARY:Concert\nLOCATION:The Blue Door\\, 5 Elm St\\, Springfield\\, IL"),
    );
    expect((await send("POST", "/api/connections/calendars", { address: `http://${calendars.host}/mine.ics`, timezone: "America/Chicago" })).status).toBe(200);

    const session = await suggest(DATE, "Dinner was great, had the trout. The concert after that went on forever.", [
      reply([entry("Dinner", [link("ate", "Trout")]), entry("Concert after dinner")], [{ text: "Who was at dinner?", entry: 1, choices: [] }]),
    ]);
    expect(JSON.stringify(model.calls.at(-1))).not.toMatch(/dentist|12 Main St|Blue Door/i);
    const [dinner, concert] = session.proposals;
    if (!dinner || !concert || session.proposals.length !== 2) throw new Error("expected two suggestions");
    expect(linksOf(dinner)).toEqual(["at Joe's Diner (calendar)", "ate Trout", "with Grandma Jo (calendar)"]);
    expect(dinner.links.find((item) => item.role === "with")?.detail).toEqual({ medium: "in_person" });
    expect(dinner.events).toEqual([{ id: expect.stringMatching(/^[0-9a-f]{32}$/), title: "Dinner with Grandma Jo", startsAt: "2026-04-16T23:00:00.000Z" }]);
    // Not in the log yet, so it is made when the suggestion is accepted.
    expect(linksOf(concert)).toEqual(["at The Blue Door (calendar)"]);
    expect(first(concert.links).thing.fresh).toBeDefined();
    expect(session.questions.map((question) => question.text)).not.toContain("Who was at dinner?");

    for (const proposal of [dinner, concert]) expect((await accept(DATE, proposal)).status).toBe(201);
    expect((await day(DATE)).entries.map((one) => one.sources.events.map((from) => from.title))).toEqual([["Dinner with Grandma Jo"], ["Concert"]]);
  });

  it("does not use an event again that is in an entry already", async () => {
    const session = await suggest(DATE, "A second dinner, later on.", [reply([entry("Second dinner")])]);
    expect(first(session.proposals)).toMatchObject({ title: "Second dinner", events: [], links: [] });
  });

  it("goes on without it when the calendar is gone, and still reads a day from before there was one", async () => {
    calendars.state.pages["/gone.ics"] = calendar("Gone", event("walk", "DTSTART:20260418T140000Z\nSUMMARY:Walk\nLOCATION:Town Lake\\, Austin\\, TX 78701"));
    const added = await send("POST", "/api/connections/calendars", { address: `http://${calendars.host}/gone.ics`, timezone: "America/Chicago" });
    const connected = ((await added.json()) as ConnectionsDTO).calendars.find((one) => one.name === "Gone");
    const session = await suggest("2026-04-18", "A walk.", [reply([entry("Walk")])]);
    expect(linksOf(first(session.proposals))).toEqual(["at Town Lake (calendar)"]);

    await ctx.db.execute(sql`update day_sessions set extraction = extraction #- '{entries,0,events}' where id = ${session.id}`);
    expect(first((await day("2026-04-18")).session?.proposals ?? [])).toMatchObject({ title: "Walk", events: [] });

    expect((await send("DELETE", `/api/connections/calendars/${connected?.id}`, undefined)).status).toBe(200);
    expect(first((await suggest("2026-04-18", "A walk.", [reply([entry("Walk")])])).proposals)).toMatchObject({ events: [], links: [] });
  });
});

describe("the days still open", () => {
  let mine: string;
  const open = async (today: string) => read<OpenDaysDTO>(`/api/days/open?today=${today}`, mine);

  it("start with the first day the log was used", async () => {
    mine = await ctx.login(FRESH);
    expect(await open("2026-03-12")).toEqual({ since: null, days: [], count: 0 });
    await note("2026-03-10", { text: "First note" }, mine);
    expect(await open("2026-03-12")).toEqual({ since: "2026-03-10", days: ["2026-03-12", "2026-03-11", "2026-03-10"], count: 3 });
  });

  it("leave out days that were reviewed or skipped, and bring back one that was reopened", async () => {
    await send("PUT", "/api/days/2026-03-11", { status: "skipped" }, mine);
    await send("PUT", "/api/days/2026-03-10", { status: "reviewed" }, mine);
    expect((await open("2026-03-12")).days).toEqual(["2026-03-12"]);
    await note("2026-03-10", { text: "Came late" }, mine);
    expect((await open("2026-03-12")).days).toEqual(["2026-03-12", "2026-03-10"]);
  });

  it("do not believe a date far in the future, or a bad one", async () => {
    const far = await open("2099-01-01");
    const tomorrow = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    expect(first(far.days) <= tomorrow).toBe(true);
    expect((await ctx.get("/api/days/open?today=soon", { cookie: mine })).status).toBe(400);
    expect((await ctx.get("/api/days/open", { cookie: mine })).status).toBe(400);
    expect((await ctx.get("/api/days/open?today=2026-03-12")).status).toBe(401);
  });

  it("do not count entries brought in from elsewhere", async () => {
    // The owner's sample reaches back to 2019, but the first quick note is from February 2026.
    const days = await read<OpenDaysDTO>("/api/days/open?today=2026-02-04");
    expect(days.since).toBe("2026-02-03");
    expect(days.days.every((date) => date >= "2026-02-03")).toBe(true);
  });
});
