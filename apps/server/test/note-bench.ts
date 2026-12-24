import { randomUUID } from "node:crypto";
import type { AskedDTO, Company, DayDTO, EntryDTO, ExtractedList, ExtractedNote, ExtractedWish, ListDTO, NamedInNote, NewThing, NoteDTO, NoteUploadResult, ThingDTO, WhoItIs } from "@forget-me-not/schema";
import { afterAll, beforeAll, beforeEach, expect } from "vitest";
import { type Assistant, AssistantProblem, type AssistantRequest } from "../src/assist/provider.ts";
import { createUser, findUserByEmail } from "../src/users.ts";
import { allThatDay, BASE_URL, createTestContext, type TestContext } from "./helpers.ts";

/**
 * A log with a few people and a place in it, and a stand-in model whose answers
 * a test lines up. For everything that happens to notes once they arrived.
 */

export type Form = ExtractedNote["entries"][number];
export const form = (title: string, some: Partial<Form> = {}): Form => ({ title, people: [], how: null, place: null, ate: [], drank: [], works: [], ...some });
export const plain = (...names: string[]) => names.map((name) => ({ name, reaction: null }));
export const at = (name: string) => ({ name, reaction: null });
export const work = (name: string, what: Form["works"][number]["what"], some: Partial<Form["works"][number]> = {}) => ({ name, what, progress: null, reaction: null, ...some });

/** A stand-in model with an answer lined up for each note, by how its text begins. */
export const lined = {
  notes: new Map<string, Form[] | AssistantProblem>(),
  lists: new Map<string, Partial<ExtractedWish>[]>(),
  /** The new list a note asks for, by some words of it. */
  newLists: new Map<string, ExtractedList>(),
  /** What a note gets tagged with, by how its text begins. */
  tags: new Map<string, string[]>(),
  /** Asked what a note is about, this comes back instead, by how its text begins. */
  about: new Map<string, AssistantProblem>(),
  /** What it says for the details of its tags, the same way. */
  details: new Map<string, Record<string, string[]> | AssistantProblem>(),
  /** What it says goes with each of several things, in the order of the details' first answers, the same way. Nothing, unless it is lined up. */
  each: new Map<string, Each[] | AssistantProblem>(),
  /** Asked which entries of a day are about the same thing: the beginning of a note, and that of the earlier one it goes with. */
  together: new Map<string, string>(),
  /** Asked when something was, by a name in the statement. Null when it leaves that one out. */
  when: new Map<string, "never" | null>(),
  /** Who, where and what a note names, asked for bare lists, by how its text begins. Nothing, unless it is lined up. */
  named: new Map<string, Partial<Named> | AssistantProblem>(),
  /** Who somebody is that a note names. Somebody they know, unless it is lined up. */
  who: new Map<string, WhoItIs>(),
  /** How you were with somebody a long note names. Together, unless it is lined up, and null when it leaves them out. */
  company: new Map<string, Company | null>(),
  /** The main things of a long note, with the words each begins with, the same way. */
  things: new Map<string, [words: string, title: string][] | AssistantProblem>(),
};
type Named = NamedInNote & { people: string[]; places: string[] };
/** What a stand-in says about one of several things: the words of the note that tell of it, and its details. */
export type Each = [words: string, details: Record<string, string[]>];
const NOTHING_NAMED: NamedInNote = { food: [], drinks: [], films: [], books: [], music: [], games: [] };
/** Whoever is named here only comes up in a note, as part of another day. */
export const elsewhen = new Set<string>();
export const read: string[] = [];
/** Everything it was asked, by the shape of the answer, in turn. */
export const shapes: AssistantRequest["shape"][] = [];
/** What it was given each time it was asked what belongs together. */
export const asks: string[][] = [];
/** What it was asked each time it was to say what a note or an entry is about. */
export const abouts: Pick<AssistantRequest, "instructions" | "text">[] = [];
/** The statements it was asked about. */
export const stated: string[] = [];
let gate: Promise<void> | null = null;
/** Holds every answer back until the function this gives you is called. */
export function holdModel(): () => void {
  let open: () => void = () => undefined;
  gate = new Promise((done) => (open = done));
  return () => {
    gate = null;
    open();
  };
}
export const assistant: Assistant = {
  provider: "test",
  model: "stand-in",
  extract: async ({ shape, text, instructions }) => {
    shapes.push(shape);
    await gate;
    if (shape === "lists") {
      const lines = /<lines>\n([\s\S]*?)\n<\/lines>/.exec(text)?.[1] ?? "";
      const items = [...lined.lists].find(([start]) => lines.includes(start))?.[1] ?? [];
      return { value: { items: items.map((item) => ({ line: 1, name: "", list: null, kind: "work", workMedium: null, suggestedBy: null, ...item })) }, model: null, usage: null };
    }
    if (shape === "newList") {
      return { value: [...lined.newLists].find(([start]) => text.includes(start))?.[1] ?? { name: "", items: [], holds: "something_else" }, model: null, usage: null };
    }
    if (shape === "when") {
      const lines = /<statements>\n([\s\S]*?)\n<\/statements>/.exec(text)?.[1]?.split("\n") ?? [];
      stated.push(...lines);
      const { statements } = allThatDay(text);
      const its = (all: Iterable<string>, at: number) => [...all].find((name) => lines[at]?.includes(name));
      return {
        value: {
          statements: statements.flatMap((one, at) => {
            const when = lined.when.get(its(lined.when.keys(), at) ?? "");
            return when === null ? [] : [{ ...one, when: when ?? (its(elsewhen, at) === undefined ? one.when : "before") }];
          }),
        },
        model: null,
        usage: null,
      };
    }
    if (shape === "names" || shape === "named") {
      const told = text.replace(/<\/?note>/g, "").trim();
      const its = [...lined.named].find(([start]) => told.startsWith(start))?.[1] ?? {};
      if (its instanceof AssistantProblem) throw its;
      const { people = [], places = [], ...rest } = its;
      return { value: shape === "named" ? { ...NOTHING_NAMED, ...rest } : { names: /every place/.test(instructions) ? places : people }, model: null, usage: null };
    }
    if (shape === "who") {
      const listed = [...(/<names>\n([\s\S]*?)\n<\/names>/.exec(text)?.[1] ?? "").matchAll(/^(\d+)\. (.*)$/gm)];
      return { value: { people: listed.map(([, number, name = ""]) => ({ number: Number(number), words: "", is: lined.who.get(name) ?? "someone they know" })) }, model: null, usage: null };
    }
    if (shape === "things") {
      const told = text.replace(/<\/?note>/g, "").trim();
      const its = [...lined.things].find(([start]) => told.startsWith(start))?.[1] ?? [];
      if (its instanceof AssistantProblem) throw its;
      return { value: { things: its.map(([words, title]) => ({ words, title })) }, model: null, usage: null };
    }
    if (shape === "company") {
      const people = [...(/<people>\n([\s\S]*?)\n<\/people>/.exec(text)?.[1] ?? "").matchAll(/^(\d+)\. (.*)$/gm)];
      return {
        value: {
          people: people.flatMap(([, number, name = ""]) => {
            const how = lined.company.has(name) ? lined.company.get(name) : elsewhen.has(name) ? "another day" : "together";
            return how ? [{ number: Number(number), words: "", did: "", how }] : [];
          }),
        },
        model: null,
        usage: null,
      };
    }
    // How somebody liked something is known by rules here.
    if (shape === "found") return { value: { things: [] }, model: null, usage: null };
    if (shape === "tags") {
      const told = text.replace(/<\/?note>/g, "").trim();
      return { value: { tags: [...lined.tags].flatMap(([start, tags]) => (told.includes(start) ? tags.map((tag) => ({ words: start, tag })) : [])) }, model: null, usage: null };
    }
    if (shape === "fits") {
      const told = /<note>\n([\s\S]*?)\n<\/note>/.exec(text)?.[1] ?? "";
      const wanted = [...lined.tags].flatMap(([start, tags]) => (told.includes(start) ? tags : []));
      return { value: { tags: [...text.matchAll(/^(\d+)\. ([^,\n]+)/gm)].map(([, number, name = ""]) => ({ number: Number(number), for: name, tells: told, fits: wanted.includes(name) })) }, model: null, usage: null };
    }
    if (shape === "about") {
      abouts.push({ instructions, text });
      const told = /<note>\n([\s\S]*?)\n<\/note>/.exec(text)?.[1] ?? "";
      const problem = [...lined.about].find(([start]) => told.startsWith(start))?.[1];
      if (problem) throw problem;
      const wanted = [...lined.tags].flatMap(([start, tags]) => (told.includes(start) ? tags : []));
      return { value: { happened: told, about: [...text.matchAll(/^(\d+)\. ([^,\n]+), for /gm)].flatMap(([, number, name = ""]) => (wanted.includes(name) ? [Number(number)] : [])) }, model: null, usage: null };
    }
    if (shape === "details") {
      const its = [...lined.details].find(([start]) => text.includes(start))?.[1] ?? {};
      if (its instanceof AssistantProblem) throw its;
      return { value: { details: Object.entries(its).map(([detail, said]) => ({ detail, said })) }, model: null, usage: null };
    }
    if (shape === "each") {
      const its = [...lined.each].find(([start]) => text.includes(start))?.[1] ?? [];
      if (its instanceof AssistantProblem) throw its;
      return { value: { each: its.map(([words, details], at) => ({ number: at + 1, words, details: Object.entries(details).map(([detail, said]) => ({ detail, said })) })) }, model: null, usage: null };
    }
    if (shape === "together") {
      const told = [...text.matchAll(/^(\d+)\. (?:\d\d:\d\d )?(.*)$/gm)].map(([, number, words = ""]) => ({ number: Number(number), words }));
      const same = (words: string) => told.find((one) => [...lined.together].some(([start, earlier]) => words.startsWith(start) && one.words.startsWith(earlier)))?.number ?? null;
      asks.push(told.map(({ words }) => words));
      return { value: { notes: told.map(({ number, words }) => ({ number, about: words, same: same(words) })) }, model: null, usage: null };
    }
    const told = text.replace(/<\/?note>/g, "").trim();
    read.push(told);
    const answer = [...lined.notes].find(([start]) => told.startsWith(start))?.[1] ?? [form(told.slice(0, 40))];
    if (answer instanceof AssistantProblem) throw answer;
    return { value: { entries: answer }, model: null, usage: null };
  },
};

/** What the server is set up with. To be filled in before the first test. */
export const settings: Record<string, string> = {};
export let ctx: TestContext;
export let cookie: string;
export let other: string;
export let ownerId: string;
export let known: Record<string, string> = {};

beforeAll(async () => {
  ctx = await createTestContext(settings, { assistant });
  for (const email of ["owner@example.com", "other@example.com"]) await createUser(ctx.db, { email, name: "Someone" });
  cookie = await ctx.login("owner@example.com");
  other = await ctx.login("other@example.com");
  ownerId = (await findUserByEmail(ctx.db, "owner@example.com"))?.id ?? "";
  // Who and what the log knows before the first note.
  const things: NewThing[] = [
    { id: randomUUID(), kind: "person", name: "Dana Whitfield" },
    { id: randomUUID(), kind: "person", name: "Sam Okafor" },
    { id: randomUUID(), kind: "person", name: "Sam Reyes" },
    { id: randomUUID(), kind: "place", name: "Joe's Diner", data: { category: "restaurant", latitude: 41.88, longitude: -87.63 } },
  ];
  known = Object.fromEntries(things.map(({ name, id }) => [name, id]));
  const links = things.map(({ id, kind }) => (kind === "place" ? { thingId: id, role: "at" } : { thingId: id, role: "with", detail: { medium: "in_person" } }));
  await send("PUT", `/api/entries/${randomUUID()}`, { date: "2019-05-12", title: "Before all this", newThings: things, links }, 201);
});
afterAll(() => ctx.cleanup());
beforeEach(() => {
  lined.notes.clear();
  lined.lists.clear();
  lined.newLists.clear();
  lined.tags.clear();
  lined.about.clear();
  lined.details.clear();
  lined.each.clear();
  lined.together.clear();
  lined.when.clear();
  lined.named.clear();
  lined.who.clear();
  lined.company.clear();
  lined.things.clear();
  elsewhen.clear();
  read.length = 0;
  shapes.length = 0;
  asks.length = 0;
  abouts.length = 0;
  stated.length = 0;
  gate = null;
});

export async function send<T>(method: string, path: string, body?: unknown, status = 200, as = cookie): Promise<T> {
  const res = await ctx.app.request(path, { method, headers: { "content-type": "application/json", origin: BASE_URL, cookie: as }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await res.text();
  expect(res.status, text).toBe(status);
  return JSON.parse(text) as T;
}
export const get = <T>(path: string) => send<T>("GET", path);
export const day = (date: string) => get<DayDTO>(`/api/days/${date}`);

let clock = 0;
/** Writes a note and waits until it was read. */
export async function write(date: string, text: string | null, more: object = {}): Promise<NoteDTO> {
  clock += 1;
  const { note } = await send<NoteUploadResult>("PUT", `/api/notes/${randomUUID()}`, { capturedAt: new Date(Date.parse(`${date}T15:00:00Z`) + clock * 1000).toISOString(), timezone: "America/Chicago", text, ...more }, 201);
  await ctx.settled();
  return note;
}
export const answer = async (question: AskedDTO | undefined, said: string) => {
  await send("POST", `/api/questions/${question?.id}`, { answer: said });
  await ctx.settled();
};
/** Has it said once that a first name is whom the assistant takes it for. From then on nobody is asked about it. */
export async function sureOf(name: string, date = "2019-06-01") {
  const text = `Met ${name}`;
  lined.notes.set(text, [form(text, { people: [name], how: "in_person" })]);
  await write(date, text);
  const [question] = (await day(date)).asked;
  await answer(question, valueOf(question, "Yes"));
}
export const said = (entry: EntryDTO | undefined) => entry?.links.map(({ role, thing, detail }) => [role, thing.name, ...Object.values(detail)].join(" ")) ?? [];
export const names = async () => (await get<ThingDTO[]>("/api/things")).map(({ name }) => name);
export const listsNow = () => get<ListDTO[]>("/api/lists");
export const labels = (question: AskedDTO | undefined) => question?.choices.map(({ label }) => label);
export const valueOf = (question: AskedDTO | undefined, label: string) => question?.choices.find((choice) => choice.label.startsWith(label))?.value ?? "";
