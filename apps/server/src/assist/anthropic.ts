import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { type Assistant, AssistantProblem, SHAPES, SORRY } from "./provider.ts";

/** A day is short. A reply that takes longer than this is not coming. */
const ANSWER_WITHIN_MS = 150_000;

/** Claude, through Anthropic's own SDK. */
export function anthropicAssistant(options: { apiKey: string; model: string; baseURL?: string }): Assistant {
  const client = new Anthropic({
    apiKey: options.apiKey,
    timeout: ANSWER_WITHIN_MS,
    maxRetries: 1,
    // Only the tests point this anywhere but Anthropic.
    ...(options.baseURL ? { baseURL: options.baseURL } : {}),
  });
  // The reply is held to the shape of the shared record definitions by the API itself.
  const formats = { day: zodOutputFormat(SHAPES.day), lists: zodOutputFormat(SHAPES.lists), newList: zodOutputFormat(SHAPES.newList), question: zodOutputFormat(SHAPES.question), note: zodOutputFormat(SHAPES.note), names: zodOutputFormat(SHAPES.names), named: zodOutputFormat(SHAPES.named), who: zodOutputFormat(SHAPES.who), company: zodOutputFormat(SHAPES.company), found: zodOutputFormat(SHAPES.found), things: zodOutputFormat(SHAPES.things), when: zodOutputFormat(SHAPES.when), tags: zodOutputFormat(SHAPES.tags), fits: zodOutputFormat(SHAPES.fits), about: zodOutputFormat(SHAPES.about), tagQuestion: zodOutputFormat(SHAPES.tagQuestion), details: zodOutputFormat(SHAPES.details), each: zodOutputFormat(SHAPES.each), together: zodOutputFormat(SHAPES.together) };
  // If the model declines a note for policy reasons, Anthropic retries it on the stand-in model
  // it names for that case, so one odd sentence does not cost the whole note. Haiku has none.
  const standIn = options.model.startsWith("claude-haiku") ? {} : { betas: ["server-side-fallback-2026-07-01" as const], fallbacks: "default" as const };

  return {
    provider: "anthropic",
    model: options.model,
    async extract(request) {
      let response: Anthropic.Beta.BetaMessage;
      try {
        response = await client.beta.messages.create({
          model: options.model,
          max_tokens: 16_000,
          ...standIn,
          system: [
            { type: "text", text: request.instructions },
            // Everything up to here is the same from one run to the next, so a second run
            // the same evening ("Update suggestions") reads it from the cache.
            ...(request.known ? [{ type: "text" as const, text: request.known, cache_control: { type: "ephemeral" as const } }] : []),
          ],
          messages: [{ role: "user", content: request.text }],
          output_config: { effort: request.shape === "day" ? "medium" : "low", format: formats[request.shape] },
        });
      } catch (error) {
        throw problemFrom(error);
      }

      if (response.stop_reason === "refusal") {
        throw new AssistantProblem(SORRY[request.shape].declined, {
          detail: `refusal: ${response.stop_details?.category ?? "no category"}`,
        });
      }
      if (response.stop_reason === "max_tokens" || response.stop_reason === "model_context_window_exceeded") {
        throw new AssistantProblem(SORRY[request.shape].tooMuch, {
          detail: `stopped: ${response.stop_reason}`,
        });
      }
      if (response.stop_reason === "schema_enforcement_failed") {
        throw new AssistantProblem("The assistant's answer could not be read. Please try again.", {
          detail: "the reply does not fit the form",
          invalid: true,
        });
      }
      const text = response.content.find((block) => block.type === "text")?.text;
      if (!text) {
        throw new AssistantProblem("The assistant sent back nothing. Please try again.", {
          detail: `no text in the reply (stop_reason ${response.stop_reason})`,
          invalid: true,
        });
      }
      let value: unknown;
      try {
        value = JSON.parse(text);
      } catch {
        throw new AssistantProblem("The assistant's answer could not be read. Please try again.", {
          detail: "the reply was not JSON",
          invalid: true,
        });
      }
      return { value, model: response.model, usage: { ...response.usage } };
    },
  };
}

/**
 * What Anthropic says, with nothing but a plain 400, when the account has no
 * credit left or is at a limit its owner set. Only the words tell it from a
 * request that is wrong, and that would be given up after a few tries.
 */
const NO_CREDIT = /credit balance is too low|reached your specified (?:workspace )?api usage limits/i;
const isOutOfCredit = ({ status, errorCode, message }: InstanceType<typeof Anthropic.APIError>) =>
  status === 402 || errorCode === "enforced_spend_limit_reached" || (status === 400 && NO_CREDIT.test(message));

/** Whatever has nothing to do with what was asked is `away`: the key, the account, the model's name, the connection. */
function problemFrom(error: unknown): AssistantProblem {
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    return new AssistantProblem("The assistant's key was turned down. It needs to be set again on the server.", { detail: error.message, away: "key" });
  }
  if (error instanceof Anthropic.APIError && isOutOfCredit(error)) {
    return new AssistantProblem("The assistant's account has no credit left, or has reached its spending limit.", { detail: error.message, away: "credit" });
  }
  if (error instanceof Anthropic.NotFoundError) {
    return new AssistantProblem("The assistant's model was not found. Its name needs to be put right on the server.", { detail: error.message, away: "model" });
  }
  if (error instanceof Anthropic.RateLimitError) {
    return new AssistantProblem("The assistant is busy right now. Try again in a minute.", { detail: error.message, away: "busy" });
  }
  if (error instanceof Anthropic.BadRequestError) {
    return new AssistantProblem("The assistant could not take this request. The server log says why.", { detail: error.message });
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return new AssistantProblem("The server could not reach the assistant. Try again in a moment.", { detail: error.message, away: true });
  }
  if (error instanceof Anthropic.APIError) {
    return new AssistantProblem("The assistant had a problem on its side. Try again in a moment.", { detail: error.message, away: true });
  }
  return new AssistantProblem("Something went wrong while asking the assistant. Please try again.", {
    detail: error instanceof Error ? error.message : String(error),
  });
}
