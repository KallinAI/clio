import { askedOfTag, askedReading, extractedList, extractedNote, extraction, fittingTags, listedNames, mainThings, namedInNote, noteAbout, notedTags, notesTogether, saidCompany, saidDetails, saidFound, saidOfEach, saidWhen, saidWho, wishExtraction } from "@forget-me-not/schema";
import type { ModelSettings } from "../env.ts";
import { anthropicAssistant } from "./anthropic.ts";
import { openAiStyleAssistant } from "./openai.ts";

/**
 * What a model is asked to do: read a day into entries, pick out of it what goes
 * on a list and what a new one is, read a question into what to look for, read a
 * note, list whom and what it names and what it is about, say who those people
 * are and which of the things in it were that day, what it gets tagged with
 * and what it says for the details of a tag, what of that goes with which of
 * several things, and which notes of a day are about the same thing.
 */
export const SHAPES = { day: extraction, lists: wishExtraction, newList: extractedList, question: askedReading, note: extractedNote, names: listedNames, named: namedInNote, who: saidWho, company: saidCompany, found: saidFound, things: mainThings, when: saidWhen, tags: notedTags, fits: fittingTags, about: noteAbout, tagQuestion: askedOfTag, details: saidDetails, each: saidOfEach, together: notesTogether } as const;

/** What a model is asked, already written out as text. */
export interface AssistantRequest {
  /** The shape the reply has to have. */
  shape: keyof typeof SHAPES;
  /** The standing instructions. The same for every day or question and every person. */
  instructions: string;
  /** For a day, the names already in this person's log. Changes only when the log grows. */
  known?: string;
  /** The day itself, with its notes and what is already settled, or its lines about lists, or the question, or the old note. */
  text: string;
}

const DAY_SORRY = {
  declined: "The assistant would not read this day. You can still write the entries by hand.",
  tooMuch: "There was too much in this day for the assistant to answer in one go. Try with a shorter text.",
};

const QUESTION_SORRY = {
  declined: "The assistant would not take this question. Searching for a name or a word still works.",
  tooMuch: "The assistant got lost in this question. Try it shorter, or search for a name.",
};

const NOTE_SORRY = {
  declined: "The assistant would not read this note.",
  tooMuch: "There was too much in this note for the assistant to answer in one go.",
};

/** What to say when the model declines, or runs out of room. */
export const SORRY: Record<AssistantRequest["shape"], { declined: string; tooMuch: string }> = {
  day: DAY_SORRY,
  lists: DAY_SORRY,
  newList: DAY_SORRY,
  note: NOTE_SORRY,
  names: NOTE_SORRY,
  named: NOTE_SORRY,
  who: NOTE_SORRY,
  company: NOTE_SORRY,
  found: NOTE_SORRY,
  things: NOTE_SORRY,
  when: NOTE_SORRY,
  tags: NOTE_SORRY,
  fits: NOTE_SORRY,
  about: NOTE_SORRY,
  details: NOTE_SORRY,
  each: NOTE_SORRY,
  together: DAY_SORRY,
  question: QUESTION_SORRY,
  tagQuestion: QUESTION_SORRY,
};

export interface AssistantReply {
  /** The reply as data. Not yet checked against the record definitions: the caller does that. */
  value: unknown;
  /** The model that answered, as the service named it. */
  model: string | null;
  usage: Record<string, unknown> | null;
}

/**
 * A model service that reads a day or a question. There are two kinds:
 * Claude through Anthropic's own SDK, and anything that speaks the OpenAI-style
 * API. Everything else in the server sees only this.
 */
export interface Assistant {
  readonly provider: string;
  readonly model: string;
  extract(request: AssistantRequest): Promise<AssistantReply>;
}

/**
 * Why a service cannot be asked anything: it turns down the key, the account has
 * no credit left, it has no model of that name, it has too much to do, or it is
 * not there. The first three stay that way until somebody does something.
 */
export type Trouble = "key" | "credit" | "model" | "busy" | "away";

/**
 * A failure to pass on to the person. `message` is plain words fit to show;
 * `detail` is for the server log. `invalid` marks a reply that came back but
 * was not usable, which is worth asking for once more. `away` marks a service
 * that could not be asked at all, which says nothing about what was asked, and
 * `trouble` says why.
 */
export class AssistantProblem extends Error {
  readonly detail: string | null;
  readonly invalid: boolean;
  readonly away: boolean;
  readonly trouble: Trouble | null;
  constructor(message: string, options: { detail?: string; invalid?: boolean; away?: boolean | Trouble } = {}) {
    super(message);
    this.detail = options.detail ?? null;
    this.invalid = options.invalid ?? false;
    this.trouble = options.away === true ? "away" : options.away || null;
    this.away = this.trouble !== null;
  }
}

/** Thrown in place of a request about something that was deleted, or says something else by now. */
export class NoLongerThere extends Error {}

/** The same model, asked only for as long as what it is asked about is still there. That is looked up right before each request. */
export const askingWhile = (assistant: Assistant, isThere: () => Promise<boolean>): Assistant => ({
  ...assistant,
  async extract(request) {
    if (!(await isThere())) throw new NoLongerThere("what this is about is not there any more");
    return assistant.extract(request);
  },
});

export const DEFAULT_CLAUDE_MODEL = "claude-opus-5-6";
/** Whoever adds a key to a server that had its own model leaves that one's name in the settings, and Anthropic knows no such model. */
const claudeNamed = (name: string | undefined) => (name?.startsWith("claude") ? name : DEFAULT_CLAUDE_MODEL);

/** The assistant the settings describe, or null when none is set up. */
export function createAssistant(env: ModelSettings): Assistant | null {
  const provider = env.MODEL_PROVIDER ?? (env.ANTHROPIC_API_KEY ? "anthropic" : env.MODEL_URL ? "openai" : null);
  if (provider === "anthropic") {
    if (!env.ANTHROPIC_API_KEY) throw new Error("MODEL_PROVIDER is anthropic but ANTHROPIC_API_KEY is not set");
    return anthropicAssistant({ apiKey: env.ANTHROPIC_API_KEY, model: claudeNamed(env.MODEL_NAME) });
  }
  if (provider === "openai") {
    if (!env.MODEL_URL) throw new Error("MODEL_PROVIDER is openai but MODEL_URL is not set");
    if (!env.MODEL_NAME) throw new Error("MODEL_URL is set but MODEL_NAME does not say which model to ask");
    return openAiStyleAssistant({ url: env.MODEL_URL, model: env.MODEL_NAME, apiKey: env.MODEL_API_KEY });
  }
  return null;
}
