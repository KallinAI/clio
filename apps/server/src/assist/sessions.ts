import { randomUUID } from "node:crypto";
import {
  type Extraction,
  type ExtractedEntry,
  extraction as extractionShape,
  type LinkDetail,
  type LinkRole,
  type ProposalDTO,
  type ProposalStatus,
  type QuestionAnswer,
  type QuestionDTO,
  type SessionDTO,
  type SuggestStart,
  type ThingKind,
} from "@clio/schema";
import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Db, DbOrTx } from "../db/client.ts";
import { daySessions, days, entries, notes, proposals, type StoredExchange, type StoredQuestion, things } from "../db/schema.ts";
import { mediaForNotes, toNoteDTO } from "../notes.ts";
import { hydrateEntries } from "../queries.ts";
import { type BuiltLink, buildLinks, type KnownThing } from "./match.ts";
import { buildRequest, type DayMaterial } from "./prompt.ts";
import { type Assistant, AssistantProblem } from "./provider.ts";

/** Every function here is scoped to one owner. Nothing reads or writes across accounts. */

/** A refusal the caller should pass on to the app as-is. */
export class SessionProblem extends Error {
  readonly status: 400 | 404 | 409;
  constructor(status: 400 | 404 | 409, message: string) {
    super(message);
    this.status = status;
  }
}

/** The plan's limits: five questions about a day, two when catching up on an older one. */
const MAX_QUESTIONS = 5;
const MAX_QUESTIONS_COMPACT = 2;
const MAX_MODEL_QUESTIONS = 3;
const MAX_ENTRIES = 20;
/** How many names of each kind a model is shown. Far more than a personal log has for years. */
const MAX_KNOWN_NAMES = 600;

const OPEN_PROMPT = "Is there anything else about the day you want to remember?";
const TOOK_TOO_LONG = "The assistant took too long to answer. Please try again.";
const WENT_WRONG = "Something went wrong while asking the assistant. Please try again.";
const UNREADABLE = "The assistant's answer could not be read. Please try again.";

/** A run that has not finished after this long is not going to: the server restarted, or the reply was lost. */
const givenUpOn = sql<boolean>`${daySessions.createdAt} < now() - interval '3 minutes'`;

const MEDIUM_CHOICES = [
  { value: "in_person", label: "In person" },
  { value: "call", label: "Call" },
  { value: "video", label: "Video call" },
  { value: "message", label: "Message" },
  { value: "unknown", label: "Not sure" },
];
const REACTION_CHOICES = [
  { value: "loved", label: "Loved it" },
  { value: "liked", label: "Liked it" },
  { value: "fine", label: "It was fine" },
  { value: "disliked", label: "Didn't like it" },
];
/** Links whose thing you can have an opinion of. */
const REACTION_ROLES: readonly LinkRole[] = ["at", "ate", "drank", "watched", "read", "listened", "played"];
const NEW_WORDS: Record<ThingKind, string> = {
  person: "Someone new",
  place: "A new place",
  dish: "A new dish",
  work: "Something new",
};

const clean = (text: string) => text.replace(/\s+/g, " ").trim();
const norm = (text: string) => clean(text).toLowerCase();

type SessionRow = typeof daySessions.$inferSelect;

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

/** Everything in the log that a name could mean, each with a few words to tell it from its namesakes. */
async function knownThings(db: DbOrTx, ownerId: string): Promise<KnownThing[]> {
  const place = alias(things, "place");
  const rows = await db
    .select({
      id: things.id,
      kind: things.kind,
      name: things.name,
      aliases: things.aliases,
      placeId: things.placeId,
      data: things.data,
      placeName: place.name,
    })
    .from(things)
    .leftJoin(place, eq(place.id, things.placeId))
    .where(eq(things.ownerId, ownerId))
    .orderBy(asc(things.name), asc(things.id));
  const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);
  return rows.map((row) => ({
    id: row.id,
    kind: row.kind,
    name: row.name,
    aliases: row.aliases,
    placeId: row.placeId,
    hint:
      row.kind === "person"
        ? text(row.data.relationship)
        : row.kind === "place"
          ? (text(row.data.city) ?? text(row.data.address))
          : row.kind === "dish"
            ? row.placeName && `at ${row.placeName}`
            : ([text(row.data.medium), typeof row.data.year === "number" ? String(row.data.year) : null].filter(Boolean).join(", ") || null),
  }));
}

/** Which thing each asked-about name turned out to be: carried over from earlier runs, plus this run's answers. */
function decisions(session: Pick<SessionRow, "resolutions" | "questions">): Record<string, string> {
  const decided = { ...session.resolutions };
  for (const question of session.questions) {
    if (question.kind === "which" && question.key && question.state === "answered" && question.answer) {
      decided[question.key] = question.answer;
    }
  }
  return decided;
}

/** The answers that go on a link: how you were with someone, how something was. By entry, then by link. */
function linkAnswers(questions: readonly StoredQuestion[]): Map<number, Map<number, Partial<LinkDetail>>> {
  const byEntry = new Map<number, Map<number, Partial<LinkDetail>>>();
  for (const question of questions) {
    if (question.state !== "answered" || question.entry === null || !question.answer) continue;
    const extra: Partial<LinkDetail> | null =
      question.kind === "medium"
        ? { medium: question.answer as LinkDetail["medium"] }
        : question.kind === "reaction"
          ? { reaction: question.answer as LinkDetail["reaction"] }
          : null;
    if (!extra) continue;
    const links = byEntry.get(question.entry) ?? new Map<number, Partial<LinkDetail>>();
    for (const position of question.links ?? []) links.set(position, { ...links.get(position), ...extra });
    byEntry.set(question.entry, links);
  }
  return byEntry;
}

/** The latest run of the assistant on a day, as the app shows it. Null when there was none. */
export async function readSession(db: DbOrTx, ownerId: string, date: string): Promise<SessionDTO | null> {
  const [row] = await db
    .select({ session: daySessions, givenUp: givenUpOn })
    .from(daySessions)
    .where(and(eq(daySessions.ownerId, ownerId), eq(daySessions.day, date)))
    .orderBy(desc(daySessions.createdAt), desc(daySessions.id))
    .limit(1);
  if (!row) return null;
  const { session } = row;
  const base = { id: session.id, startedAt: session.createdAt.toISOString(), journal: session.journal };
  const nothing = { proposals: [], questions: [] };

  if (session.status === "running") {
    return row.givenUp
      ? { ...base, status: "failed", error: TOOK_TOO_LONG, ...nothing }
      : { ...base, status: "running", error: null, ...nothing };
  }
  const reply = session.extraction;
  if (session.status === "failed" || !reply) {
    return { ...base, status: "failed", error: session.error ?? WENT_WRONG, ...nothing };
  }

  const mine = await knownThings(db, ownerId);
  const rows = await db
    .select()
    .from(proposals)
    .where(and(eq(proposals.sessionId, session.id), eq(proposals.ownerId, ownerId)))
    .orderBy(asc(proposals.position));
  // Accepting a suggestion is saving an entry with its id, so an entry with that id means it was accepted.
  const ids = rows.map((proposal) => proposal.id);
  const saved =
    ids.length > 0
      ? await db
          .select({ id: entries.id })
          .from(entries)
          .where(and(eq(entries.ownerId, ownerId), inArray(entries.id, ids)))
      : [];
  const savedIds = new Set(saved.map((entry) => entry.id));

  const decided = decisions(session);
  const extras = linkAnswers(session.questions);
  const made = rows.flatMap((proposal) => {
    const entry = reply.entries[proposal.position];
    if (!entry) return [];
    const status: ProposalStatus = savedIds.has(proposal.id) ? "accepted" : proposal.status;
    const built = buildLinks(session.id, entry, mine, decided, extras.get(proposal.position));
    return [{ proposal, entry, status, built }];
  });
  const open = made.filter((item) => item.status === "open");

  /** The suggestions an open question still has something to say about. */
  function concerns(question: StoredQuestion): typeof made {
    if (question.kind === "which") {
      return open.filter((item) => item.built.some((link) => link.key === question.key && link.candidates !== null));
    }
    const about = open.filter((item) => item.proposal.position === question.entry);
    if (question.kind === "medium") {
      return about.filter((item) =>
        item.built.some((link) => question.links?.includes(link.position) && link.link.role === "with" && !link.link.detail.medium),
      );
    }
    if (question.kind === "reaction") {
      return about.filter((item) => item.built.some((link) => question.links?.includes(link.position)));
    }
    return about;
  }

  /** The names an open question is still asking about. */
  const asking = new Set(
    session.enough ? [] : session.questions.filter((question) => question.kind === "which" && question.state === "open").map((question) => question.key),
  );

  const questions: QuestionDTO[] = [];
  const holding = new Map<string, string[]>();
  for (const question of session.questions) {
    const about = question.entry === null ? null : (made.find((item) => item.proposal.position === question.entry) ?? null);
    if (question.state === "open") {
      if (session.enough) continue;
      const still = concerns(question);
      // A question about the day as a whole always applies. One about a suggestion only while that suggestion is open.
      if (still.length === 0 && (question.kind === "which" || question.entry !== null)) continue;
      if (question.kind === "which" || question.kind === "medium") {
        for (const item of still) holding.set(item.proposal.id, [...(holding.get(item.proposal.id) ?? []), question.id]);
      }
    }
    questions.push({
      id: question.id,
      kind: question.kind,
      text: question.text,
      proposalId: about?.proposal.id ?? null,
      choices: question.choices,
      state: question.state,
      answer: question.answer,
      needsUpdate: question.state === "answered" && (question.kind === "choice" || question.kind === "text"),
    });
  }

  return {
    ...base,
    status: "done",
    error: null,
    proposals: made.map(
      (item): ProposalDTO => ({
        id: item.proposal.id,
        status: item.status,
        title: item.entry.title || null,
        body: item.entry.body,
        tags: item.entry.tags,
        noteIds: item.entry.notes.map((number) => session.noteIds[number - 1]).filter((id) => id !== undefined),
        links: item.built.map((link) =>
          link.candidates !== null && item.status === "open" && asking.has(link.key) ? { ...link.link, unsure: true as const } : link.link,
        ),
        waitingOn: holding.get(item.proposal.id) ?? [],
      }),
    ),
    questions,
  };
}

// ---------------------------------------------------------------------------
// Answers
// ---------------------------------------------------------------------------

/** Records an answer, a skip, or "that's enough". Returns the day the session is about. */
export async function answerQuestion(db: Db, ownerId: string, sessionId: string, input: QuestionAnswer): Promise<string> {
  return db.transaction(async (tx) => {
    const [session] = await tx
      .select()
      .from(daySessions)
      .where(and(eq(daySessions.id, sessionId), eq(daySessions.ownerId, ownerId)))
      .for("update");
    if (!session) throw new SessionProblem(404, "Those suggestions are no longer here.");

    if ("enough" in input) {
      await tx.update(daySessions).set({ enough: true }).where(eq(daySessions.id, sessionId));
      return session.day;
    }
    const question = session.questions.find((other) => other.id === input.questionId);
    if (!question) throw new SessionProblem(404, "That question is no longer here.");

    let changed: StoredQuestion;
    if ("skip" in input) {
      changed = { ...question, state: "skipped", answer: null };
    } else {
      // "Which one", "how were you with them" and "how was it" are answered by picking, never by typing.
      const picked = question.kind === "which" || question.kind === "medium" || question.kind === "reaction";
      if (picked && !question.choices.some((choice) => choice.value === input.answer)) {
        throw new SessionProblem(400, "Pick one of the answers.");
      }
      changed = { ...question, state: "answered", answer: input.answer };
    }
    await tx
      .update(daySessions)
      .set({ questions: session.questions.map((other) => (other.id === changed.id ? changed : other)) })
      .where(eq(daySessions.id, sessionId));
    return session.day;
  });
}

/** Turns a suggestion down, or puts it back. Returns the day it belongs to. */
export async function changeProposal(db: Db, ownerId: string, proposalId: string, status: "open" | "rejected"): Promise<string> {
  const [found] = await db
    .select({ status: proposals.status, day: daySessions.day })
    .from(proposals)
    .innerJoin(daySessions, eq(daySessions.id, proposals.sessionId))
    .where(and(eq(proposals.id, proposalId), eq(proposals.ownerId, ownerId)));
  if (!found) throw new SessionProblem(404, "That suggestion is no longer here.");
  const [saved] = await db
    .select({ id: entries.id })
    .from(entries)
    .where(and(eq(entries.id, proposalId), eq(entries.ownerId, ownerId)));
  if (saved || found.status === "accepted") throw new SessionProblem(409, "That one is already saved. Change or delete the entry instead.");
  await db
    .update(proposals)
    .set({ status })
    .where(and(eq(proposals.id, proposalId), eq(proposals.ownerId, ownerId), ne(proposals.status, "accepted")));
  return found.day;
}

// ---------------------------------------------------------------------------
// Running
// ---------------------------------------------------------------------------

/** Keeps what a model wrote within what an entry can hold, and drops what is empty. */
function tidy(reply: Extraction, noteCount: number): Extraction {
  const kept: ExtractedEntry[] = [];
  /** Where each entry of the reply ended up, so the questions still point at the right one. */
  const moved = new Map<number, number>();
  reply.entries.forEach((entry, index) => {
    if (kept.length >= MAX_ENTRIES) return;
    const title = clean(entry.title).slice(0, 300);
    const body = entry.body?.trim() ? entry.body.trim().slice(0, 50_000) : null;
    const links = entry.links.filter((link) => clean(link.name) !== "").slice(0, 40);
    if (!title && !body && links.length === 0) return;
    const tags = [...new Set(entry.tags.map((tag) => clean(tag).replace(/^#/, "").slice(0, 60)).filter(Boolean))].slice(0, 10);
    const numbers = [...new Set(entry.notes.filter((number) => Number.isInteger(number) && number >= 1 && number <= noteCount))];
    moved.set(index + 1, kept.length + 1);
    kept.push({ title, body, tags, notes: numbers, links });
  });
  const questions = reply.questions
    .map((question) => ({
      text: clean(question.text).slice(0, 300),
      entry: question.entry === null ? null : (moved.get(question.entry) ?? null),
      choices: [...new Set(question.choices.map((choice) => clean(choice).slice(0, 80)).filter(Boolean))].slice(0, 6),
    }))
    .filter((question) => question.text !== "")
    .slice(0, MAX_MODEL_QUESTIONS);
  return { entries: kept, questions };
}

function listNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "them";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/**
 * The questions for one run, in the plan's order: first what is needed to save
 * correctly (which one was meant, how you were with someone), then the gaps the
 * model noticed, then how anything new was, then one open prompt.
 */
function makeQuestions(
  sessionId: string,
  reply: Extraction,
  mine: readonly KnownThing[],
  decided: Record<string, string>,
  options: { limit: number; compact: boolean; askedBefore: ReadonlySet<string> },
): StoredQuestion[] {
  if (options.limit <= 0) return [];
  const built: BuiltLink[][] = reply.entries.map((entry) => buildLinks(sessionId, entry, mine, decided));
  const blank = { state: "open" as const, answer: null };
  const list: StoredQuestion[] = [];

  const askedKeys = new Set<string>();
  for (const links of built) {
    for (const { link, key, candidates } of links) {
      if (!candidates || askedKeys.has(key)) continue;
      askedKeys.add(key);
      list.push({
        id: randomUUID(),
        kind: "which",
        text: link.thing.kind === "person" ? `Which ${link.thing.name} do you mean?` : `Which "${link.thing.name}" do you mean?`,
        entry: null,
        key,
        choices: [
          ...candidates.slice(0, 6).map((thing) => ({ value: thing.id, label: thing.hint ? `${thing.name} (${thing.hint})` : thing.name })),
          { value: "new", label: NEW_WORDS[link.thing.kind] },
        ],
        ...blank,
      });
    }
  }

  built.forEach((links, entry) => {
    const unsaid = links.filter(({ link }) => link.role === "with" && !link.detail.medium);
    if (unsaid.length === 0) return;
    list.push({
      id: randomUUID(),
      kind: "medium",
      text: `How were you with ${listNames(unsaid.map(({ link }) => link.thing.name))}?`,
      entry,
      links: unsaid.map((link) => link.position),
      choices: MEDIUM_CHOICES,
      ...blank,
    });
  });

  for (const question of reply.questions) {
    list.push({
      id: randomUUID(),
      kind: question.choices.length >= 2 ? "choice" : "text",
      text: question.text,
      entry: question.entry !== null && reply.entries[question.entry - 1] ? question.entry - 1 : null,
      choices: question.choices.length >= 2 ? question.choices.map((choice) => ({ value: choice, label: choice })) : [],
      ...blank,
    });
  }

  built.forEach((links, entry) => {
    for (const { link, position, candidates } of links) {
      // Only for what is new to the log, and only where an opinion makes sense.
      if (!link.thing.fresh || candidates || link.detail.reaction || !REACTION_ROLES.includes(link.role)) continue;
      list.push({
        id: randomUUID(),
        kind: "reaction",
        text: `How was ${link.thing.name}?`,
        entry,
        links: [position],
        choices: REACTION_CHOICES,
        ...blank,
      });
    }
  });

  if (!options.compact) list.push({ id: randomUUID(), kind: "text", text: OPEN_PROMPT, entry: null, choices: [], ...blank });

  return list.filter((question) => !options.askedBefore.has(norm(question.text))).slice(0, options.limit);
}

interface Gathered {
  material: DayMaterial;
  /** The day's notes that have words, in the order they are numbered for the model. */
  noteIds: string[];
  /** Carried over from earlier runs on this day. */
  resolutions: Record<string, string>;
  enough: boolean;
  askedBefore: Set<string>;
  /** How many questions earlier runs already got an answer or a skip for. */
  used: number;
}

const NOTE_TIME = (iso: string, timezone: string) => {
  try {
    return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: timezone }).format(new Date(iso));
  } catch {
    return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" }).format(new Date(iso));
  }
};

/** Collects what a model is told about a day. */
async function gather(db: Db, ownerId: string, date: string): Promise<Gathered> {
  const [dayRow] = await db
    .select({ journal: days.journal })
    .from(days)
    .where(and(eq(days.ownerId, ownerId), eq(days.day, date)));

  const noteRows = await db
    .select()
    .from(notes)
    .where(and(eq(notes.ownerId, ownerId), eq(notes.day, date), ne(notes.status, "dismissed")))
    .orderBy(asc(notes.capturedAt), asc(notes.id));
  const files = await mediaForNotes(
    db,
    ownerId,
    noteRows.map((note) => note.id),
  );
  // A model cannot look at a photo, so a note with no words is left for you to attach by hand.
  const worded = noteRows
    .map((row) => toNoteDTO(row, files.get(row.id) ?? []))
    .map((note) => ({ note, words: [note.text, note.transcript].filter((part) => part?.trim()).join("\n") }))
    .filter((item) => item.words !== "");

  const entryRows = await db
    .select()
    .from(entries)
    .where(
      and(eq(entries.ownerId, ownerId), eq(entries.day, date), eq(entries.datePrecision, "day"), eq(entries.status, "confirmed")),
    )
    .orderBy(asc(entries.createdAt), asc(entries.id));

  const earlier = await db
    .select()
    .from(daySessions)
    .where(and(eq(daySessions.ownerId, ownerId), eq(daySessions.day, date)))
    .orderBy(asc(daySessions.createdAt), asc(daySessions.id));
  const turnedDownRows =
    earlier.length > 0
      ? await db
          .select({ sessionId: proposals.sessionId, position: proposals.position })
          .from(proposals)
          .where(
            and(
              eq(proposals.ownerId, ownerId),
              eq(proposals.status, "rejected"),
              inArray(
                proposals.sessionId,
                earlier.map((session) => session.id),
              ),
            ),
          )
      : [];

  const asked: DayMaterial["asked"] = [];
  const askedBefore = new Set<string>();
  let resolutions: Record<string, string> = {};
  let used = 0;
  for (const session of earlier) {
    resolutions = { ...resolutions, ...decisions(session) };
    for (const question of session.questions) {
      if (question.state === "open") continue;
      used += 1;
      askedBefore.add(norm(question.text));
      const label = question.choices.find((choice) => choice.value === question.answer)?.label ?? question.answer;
      asked.push({ text: question.text, answer: question.state === "answered" ? label : null });
    }
  }
  const turnedDown = turnedDownRows
    .map((row) => earlier.find((session) => session.id === row.sessionId)?.extraction?.entries[row.position]?.title)
    .filter((title): title is string => title !== undefined && title !== "");

  const mine = await knownThings(db, ownerId);
  const named = (kind: ThingKind) =>
    mine
      .filter((thing) => thing.kind === kind)
      .slice(0, MAX_KNOWN_NAMES)
      .map((thing) => ({ name: thing.name, aliases: thing.aliases }));

  return {
    material: {
      date,
      journal: dayRow?.journal ?? "",
      notes: worded.map(({ note, words }) => ({ time: NOTE_TIME(note.capturedAt, note.timezone), words })),
      saved: await hydrateEntries(db, ownerId, entryRows),
      turnedDown: [...new Set(turnedDown)],
      asked,
      people: named("person"),
      places: named("place"),
    },
    noteIds: worded.map(({ note }) => note.id),
    resolutions,
    enough: earlier.at(-1)?.enough ?? false,
    askedBefore,
    used,
  };
}

/** Saves what you wrote or said about a day. An empty text clears it. */
export async function saveJournal(db: DbOrTx, ownerId: string, date: string, text: string): Promise<void> {
  const journal = text.trim() === "" ? null : text;
  await db
    .insert(days)
    .values({ ownerId, day: date, status: "open", journal })
    .onConflictDoUpdate({ target: [days.ownerId, days.day], set: { journal, updatedAt: sql`now()` } });
}

export type SessionRunner = ReturnType<typeof createSessionRunner>;

/**
 * Starts runs of the assistant and sees them through. A run takes longer than
 * the app waits for an answer, so starting one returns at once and the work
 * goes on in the background; the day shows it as running until it is done.
 */
export function createSessionRunner(deps: { db: Db; assistant: Assistant | null }) {
  const { db, assistant } = deps;
  const running = new Set<Promise<void>>();

  async function run(model: Assistant, sessionId: string, ownerId: string, date: string, gathered: Gathered, compact: boolean) {
    const transcript: StoredExchange[] = [];
    let reply: Extraction | null = null;
    let answeredBy: string | null = null;
    let problem: AssistantProblem | null = null;
    try {
      const request = buildRequest(gathered.material);
      // An unusable reply is asked for once more. Anything else is not worth repeating.
      for (let attempt = 0; attempt < 2 && !reply; attempt++) {
        const exchange: StoredExchange = {
          at: new Date().toISOString(),
          system: `${request.instructions}\n\n${request.known}`,
          user: request.day,
          reply: null,
          model: null,
          usage: null,
          problem: null,
        };
        transcript.push(exchange);
        try {
          const answer = await model.extract(request);
          exchange.reply = answer.value ?? null;
          exchange.model = answer.model;
          exchange.usage = answer.usage;
          const checked = extractionShape.safeParse(answer.value);
          if (checked.success) {
            reply = tidy(checked.data, gathered.noteIds.length);
            answeredBy = answer.model;
          } else {
            const first = checked.error.issues[0];
            exchange.problem = `not in the expected shape: ${first ? `${first.path.join(".")}: ${first.message}` : "unknown"}`;
            problem = new AssistantProblem(UNREADABLE, { detail: exchange.problem, invalid: true });
          }
        } catch (error) {
          problem =
            error instanceof AssistantProblem
              ? error
              : new AssistantProblem(WENT_WRONG, { detail: error instanceof Error ? error.message : String(error) });
          exchange.problem = problem.detail ?? problem.message;
          if (!problem.invalid) break;
        }
      }

      if (!reply) {
        console.error(`assistant: the run for ${date} failed: ${problem?.detail ?? problem?.message ?? "no reply"}`);
        await db
          .update(daySessions)
          .set({ status: "failed", error: problem?.message ?? WENT_WRONG, transcript, finishedAt: sql`now()` })
          .where(and(eq(daySessions.id, sessionId), eq(daySessions.ownerId, ownerId)));
        return;
      }

      const found = reply;
      await db.transaction(async (tx) => {
        const mine = await knownThings(tx, ownerId);
        const limit = gathered.enough ? 0 : (compact ? MAX_QUESTIONS_COMPACT : MAX_QUESTIONS) - gathered.used;
        const questions = makeQuestions(sessionId, found, mine, gathered.resolutions, {
          limit,
          compact,
          askedBefore: gathered.askedBefore,
        });
        if (found.entries.length > 0) {
          await tx.insert(proposals).values(found.entries.map((_, position) => ({ id: randomUUID(), sessionId, ownerId, position })));
        }
        await tx
          .update(daySessions)
          .set({ status: "done", extraction: found, questions, model: answeredBy, transcript, error: null, finishedAt: sql`now()` })
          .where(and(eq(daySessions.id, sessionId), eq(daySessions.ownerId, ownerId)));
      });
    } catch (error) {
      console.error(`assistant: the run for ${date} failed: ${error instanceof Error ? error.message : String(error)}`);
      await db
        .update(daySessions)
        .set({ status: "failed", error: WENT_WRONG, transcript, finishedAt: sql`now()` })
        .where(and(eq(daySessions.id, sessionId), eq(daySessions.ownerId, ownerId)))
        .catch(() => undefined);
    }
  }

  return {
    /** Whether a model is set up at all. Without one the day is written by hand. */
    ready: assistant !== null,

    /**
     * Starts a run on a day and returns as soon as it is under way. While a run
     * on that day is still going, asking again starts nothing new.
     */
    async start(ownerId: string, date: string, options: SuggestStart): Promise<void> {
      if (!assistant) {
        throw new SessionProblem(409, "No assistant is set up on this server yet. You can still write the entries by hand.");
      }
      if (options.journal !== undefined) await saveJournal(db, ownerId, date, options.journal);
      const gathered = await gather(db, ownerId, date);
      if (!gathered.material.journal.trim() && gathered.material.notes.length === 0) {
        throw new SessionProblem(400, "Write or say something about the day first.");
      }
      const compact = options.compact ?? false;

      const sessionId = await db.transaction(async (tx) => {
        // One start at a time per day, so two quick presses make one run.
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${ownerId}), hashtext(${date}))`);
        const [latest] = await tx
          .select({ status: daySessions.status, givenUp: givenUpOn })
          .from(daySessions)
          .where(and(eq(daySessions.ownerId, ownerId), eq(daySessions.day, date)))
          .orderBy(desc(daySessions.createdAt), desc(daySessions.id))
          .limit(1);
        if (latest?.status === "running" && !latest.givenUp) return null;
        const [made] = await tx
          .insert(daySessions)
          .values({
            ownerId,
            day: date,
            provider: assistant.provider,
            compact,
            journal: gathered.material.journal,
            noteIds: gathered.noteIds,
            resolutions: gathered.resolutions,
            enough: gathered.enough,
          })
          .returning({ id: daySessions.id });
        return made?.id ?? null;
      });
      if (!sessionId) return;

      const work: Promise<void> = run(assistant, sessionId, ownerId, date, gathered, compact).finally(() => running.delete(work));
      running.add(work);
    },

    /** Resolves once no run is under way. For shutting down cleanly, and for tests. */
    async idle(): Promise<void> {
      while (running.size > 0) await Promise.allSettled([...running]);
    },
  };
}
