import { type CheckedReply, type ExtractedEntry, type Extraction, extraction, type LinkRole } from "@clio/schema";
import type { StoredExchange } from "../db/schema.ts";
import { norm, words } from "./match.ts";
import { buildRequest, type DayMaterial, type SavedEntry } from "./prompt.ts";
import { type Assistant, AssistantProblem, type AssistantRequest } from "./provider.ts";
import { alike, tidyReply } from "./reply.ts";

/**
 * Has a model read one day, from the text it is given to a reply that has been
 * checked and cleaned up. The server and `model:try` both go through here, so a
 * score says what the server would have done.
 */

export const WENT_WRONG = "Something went wrong while asking the assistant. Please try again.";
const UNREADABLE = "The assistant's answer could not be read. Please try again.";

/** Words that do not tell one line of an outline from another. */
const SMALL = new Set([
  "a", "about", "after", "afterwards", "an", "and", "as", "at", "because", "before", "but", "by", "during", "for", "from", "had", "has", "have", "her",
  "him", "his", "i", "in", "into", "it", "its", "later", "me", "my", "of", "on", "or", "our", "out", "she", "he", "so", "some", "that", "their", "them",
  "then", "they", "this", "through", "to", "up", "us", "was", "we", "went", "were", "where", "which", "while", "who", "with",
  "morning", "afternoon", "evening", "night", "today", "tonight", "day",
]);

/** Everything an entry says, in its words and in the details of its links. */
function saysOf(entry: ExtractedEntry): string[] {
  const links = entry.links.flatMap((link) => [
    link.name, link.role, link.medium, link.workMedium, link.reaction, link.progress,
    link.season === null ? null : `season ${link.season}`,
    link.episodes ? `episodes ${link.episodes}` : null,
  ]);
  return words([entry.title, entry.body, ...links].filter(Boolean).join("\n").replaceAll("_", " "));
}

const savedSays = (entry: SavedEntry) => words([entry.title, entry.body, ...entry.links.flatMap((link) => [link.role, link.thing.name])].filter(Boolean).join("\n"));

/**
 * The lines of a reply's outline that no entry came out of. A small model lists
 * the whole day faithfully and then stops after the first entry or two, so what
 * is left over can be asked for by name.
 */
export function leftOut(reply: Extraction, material: DayMaterial): string[] {
  if (reply.entries.length >= reply.outline.length) return [];
  const said = [...reply.entries.map(saysOf), ...material.saved.map(savedSays), ...material.turnedDown.map(words)];
  return reply.outline.filter((line) => {
    const own = [...new Set(words(line).filter((word) => !SMALL.has(word)))];
    if (own.length === 0) return false;
    return !said.some((entry) => own.filter((word) => entry.some((other) => other === word || alike(word, other))).length * 2 >= own.length);
  });
}

/** Who was there can be the same twice in a day. Eating, watching or being somewhere twice is more likely one entry written twice. */
const PEOPLE_ROLES: readonly LinkRole[] = ["with", "mentioned"];

function repeats(entry: ExtractedEntry, others: readonly ExtractedEntry[]): boolean {
  const things = (one: ExtractedEntry) => one.links.filter((link) => !PEOPLE_ROLES.includes(link.role)).map((link) => `${link.role} ${norm(link.name)}`);
  const mine = things(entry);
  return others.some((other) => norm(other.title) === norm(entry.title) || things(other).some((thing) => mine.includes(thing)));
}

/** Puts what is new in a second reply behind a first one. Its questions keep pointing at its own entries. */
function join(first: Extraction, more: Extraction): Extraction {
  const entries = [...first.entries];
  const moved = new Map<number, number>();
  more.entries.forEach((entry, index) => {
    if (repeats(entry, first.entries)) return;
    entries.push(entry);
    moved.set(index + 1, entries.length);
  });
  const questions = more.questions.flatMap((question) => {
    if (question.entry === null) return [question];
    const entry = moved.get(question.entry);
    return entry === undefined ? [] : [{ ...question, entry }];
  });
  return { outline: first.outline, entries, questions: [...first.questions, ...questions] };
}

/** What was just proposed, told as if it were saved: a model keeps off a saved entry much more surely than it follows "only the rest". */
const asSaved = (entry: ExtractedEntry): SavedEntry => ({ title: entry.title, body: entry.body, links: entry.links.map(({ role, name }) => ({ role, thing: { name } })) });

/** Every request and what came back is added to `transcript`, also when it fails. Fails with an AssistantProblem. */
export async function readDay(
  assistant: Assistant,
  material: DayMaterial,
  transcript: StoredExchange[] = [],
): Promise<{ reply: CheckedReply; model: string | null }> {
  async function ask(request: AssistantRequest): Promise<{ reply: Extraction; model: string | null }> {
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
      const answer = await assistant.extract(request);
      exchange.reply = answer.value ?? null;
      exchange.model = answer.model;
      exchange.usage = answer.usage;
      const checked = extraction.safeParse(answer.value);
      if (checked.success) return { reply: checked.data, model: answer.model };
      const issue = checked.error.issues[0];
      throw new AssistantProblem(UNREADABLE, {
        detail: `not in the expected shape: ${issue ? `${issue.path.join(".")}: ${issue.message}` : "unknown"}`,
        invalid: true,
      });
    } catch (error) {
      const problem =
        error instanceof AssistantProblem
          ? error
          : new AssistantProblem(WENT_WRONG, { detail: error instanceof Error ? error.message : String(error) });
      exchange.problem = problem.detail ?? problem.message;
      throw problem;
    }
  }

  const request = buildRequest(material);
  // An unusable reply is asked for once more. Anything else is not worth repeating.
  const first = await ask(request).catch((problem: AssistantProblem) => {
    if (!problem.invalid) throw problem;
    return ask(request);
  });
  const missing = leftOut(first.reply, material);
  const rest = () => buildRequest({ ...material, saved: [...material.saved, ...first.reply.entries.map(asSaved)] }, missing);
  // Most of a day is better than none of it, so when this one fails the rest still counts.
  const more = missing.length > 0 ? await ask(rest()).catch(() => null) : null;
  return { reply: tidyReply(more ? join(first.reply, more.reply) : first.reply, material), model: first.model };
}
