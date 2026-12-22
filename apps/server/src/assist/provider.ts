import type { ModelSettings } from "../env.ts";
import { anthropicAssistant } from "./anthropic.ts";
import { openAiStyleAssistant } from "./openai.ts";

/** What a model is asked about one day, already written out as text. */
export interface AssistantRequest {
  /** The standing instructions. The same for every day and every person. */
  instructions: string;
  /** The names already in this person's log. Changes only when the log grows. */
  known: string;
  /** The day itself: the narration, the quick notes, and what is already settled. */
  day: string;
}

export interface AssistantReply {
  /** The reply as data. Not yet checked against the record definitions: the caller does that. */
  value: unknown;
  /** The model that answered, as the service named it. */
  model: string | null;
  usage: Record<string, unknown> | null;
}

/**
 * A model service that reads a day and proposes entries. There are two kinds:
 * Claude through Anthropic's own SDK, and anything that speaks the OpenAI-style
 * API. Everything else in the server sees only this.
 */
export interface Assistant {
  readonly provider: string;
  readonly model: string;
  extract(request: AssistantRequest): Promise<AssistantReply>;
}

/**
 * A failure to pass on to the person. `message` is plain words fit to show;
 * `detail` is for the server log. `invalid` marks a reply that came back but
 * was not usable, which is worth asking for once more.
 */
export class AssistantProblem extends Error {
  readonly detail: string | null;
  readonly invalid: boolean;
  constructor(message: string, options: { detail?: string; invalid?: boolean } = {}) {
    super(message);
    this.detail = options.detail ?? null;
    this.invalid = options.invalid ?? false;
  }
}

export const DEFAULT_CLAUDE_MODEL = "claude-opus-5-5";

/** The assistant the settings describe, or null when none is set up. */
export function createAssistant(env: ModelSettings): Assistant | null {
  const provider = env.MODEL_PROVIDER ?? (env.ANTHROPIC_API_KEY ? "anthropic" : env.MODEL_URL ? "openai" : null);
  if (provider === "anthropic") {
    if (!env.ANTHROPIC_API_KEY) throw new Error("MODEL_PROVIDER is anthropic but ANTHROPIC_API_KEY is not set");
    return anthropicAssistant({ apiKey: env.ANTHROPIC_API_KEY, model: env.MODEL_NAME ?? DEFAULT_CLAUDE_MODEL });
  }
  if (provider === "openai") {
    if (!env.MODEL_URL) throw new Error("MODEL_PROVIDER is openai but MODEL_URL is not set");
    if (!env.MODEL_NAME) throw new Error("MODEL_URL is set but MODEL_NAME does not say which model to ask");
    return openAiStyleAssistant({ url: env.MODEL_URL, model: env.MODEL_NAME, apiKey: env.MODEL_API_KEY });
  }
  return null;
}
