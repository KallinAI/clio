import { z } from "zod";
import { type Assistant, AssistantProblem, SHAPES, SORRY } from "./provider.ts";

/** A local model can be slow to load. Still, past this the reply is not coming. */
const ANSWER_WITHIN_MS = 170_000;

/** Left to itself, a small model lays the reply out over a hundred indented lines and takes twice as long. */
const ON_ONE_LINE = "Write the reply as JSON on a single line, with no line breaks and no indentation.";

interface ChatReply {
  model?: string;
  usage?: Record<string, unknown>;
  choices?: { finish_reason?: string; message?: { content?: string | null; refusal?: string | null } }[];
}

/**
 * Any service that speaks the OpenAI-style chat API: a local model server,
 * Groq, OpenRouter. The reply is asked for in the shape of the shared record
 * definitions; whether the service really holds the model to it varies, so the
 * caller checks the reply either way.
 */
export function openAiStyleAssistant(options: { url: string; model: string; apiKey?: string }): Assistant {
  const endpoint = `${options.url.replace(/\/+$/, "")}/chat/completions`;
  const schemas = { day: z.toJSONSchema(SHAPES.day), lists: z.toJSONSchema(SHAPES.lists), newList: z.toJSONSchema(SHAPES.newList), question: z.toJSONSchema(SHAPES.question), note: z.toJSONSchema(SHAPES.note), names: z.toJSONSchema(SHAPES.names), named: z.toJSONSchema(SHAPES.named), who: z.toJSONSchema(SHAPES.who), company: z.toJSONSchema(SHAPES.company), found: z.toJSONSchema(SHAPES.found), things: z.toJSONSchema(SHAPES.things), when: z.toJSONSchema(SHAPES.when), tags: z.toJSONSchema(SHAPES.tags), fits: z.toJSONSchema(SHAPES.fits), about: z.toJSONSchema(SHAPES.about), tagQuestion: z.toJSONSchema(SHAPES.tagQuestion), details: z.toJSONSchema(SHAPES.details), each: z.toJSONSchema(SHAPES.each), together: z.toJSONSchema(SHAPES.together) };

  return {
    provider: "openai",
    model: options.model,
    async extract(request) {
      let response: Response;
      try {
        response = await fetch(endpoint, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...(options.apiKey ? { authorization: `Bearer ${options.apiKey}` } : {}),
          },
          body: JSON.stringify({
            model: options.model,
            messages: [
              { role: "system", content: [request.instructions, ON_ONE_LINE, request.known].filter(Boolean).join("\n\n") },
              { role: "user", content: request.text },
            ],
            response_format: { type: "json_schema", json_schema: { name: request.shape, strict: true, schema: schemas[request.shape] } },
          }),
          signal: AbortSignal.timeout(ANSWER_WITHIN_MS),
        });
      } catch (error) {
        throw new AssistantProblem("The server could not reach the assistant. Try again in a moment.", {
          detail: error instanceof Error ? error.message : String(error),
          away: true,
        });
      }
      if (!response.ok) {
        const detail = `${response.status} ${(await response.text().catch(() => "")).slice(0, 500)}`;
        if (response.status === 401 || response.status === 403) {
          throw new AssistantProblem("The assistant's key was turned down. It needs to be set again on the server.", { detail, away: "key" });
        }
        // OpenAI says so with the same number as when it is asked too often.
        if (response.status === 402 || (response.status === 429 && /insufficient_quota/.test(detail))) {
          throw new AssistantProblem("The assistant's account has no credit left, or has reached its spending limit.", { detail, away: "credit" });
        }
        if (response.status === 404) {
          throw new AssistantProblem("The assistant's model was not found. Its name needs to be put right on the server.", { detail, away: "model" });
        }
        if (response.status === 429) {
          throw new AssistantProblem("The assistant is busy right now. Try again in a minute.", { detail, away: "busy" });
        }
        throw new AssistantProblem(
          response.status >= 500
            ? "The assistant had a problem on its side. Try again in a moment."
            : "The assistant could not take this request. The server log says why.",
          { detail, away: response.status >= 500 },
        );
      }

      const reply = (await response.json().catch(() => null)) as ChatReply | null;
      const choice = reply?.choices?.[0];
      if (choice?.message?.refusal) {
        throw new AssistantProblem(SORRY[request.shape].declined, {
          detail: `refusal: ${choice.message.refusal.slice(0, 200)}`,
        });
      }
      if (choice?.finish_reason === "length") {
        throw new AssistantProblem(SORRY[request.shape].tooMuch, {
          detail: "stopped: length",
        });
      }
      const text = choice?.message?.content;
      if (!text) {
        throw new AssistantProblem("The assistant sent back nothing. Please try again.", { detail: "no content in the reply", invalid: true });
      }
      let value: unknown;
      try {
        value = JSON.parse(stripFence(text));
      } catch {
        throw new AssistantProblem("The assistant's answer could not be read. Please try again.", {
          detail: "the reply was not JSON",
          invalid: true,
        });
      }
      return { value, model: reply?.model ?? null, usage: reply?.usage ?? null };
    },
  };
}

/** Some models wrap their JSON in a code fence however they are asked. */
function stripFence(text: string): string {
  const fenced = /^\s*```(?:json)?\s*([\s\S]*?)\s*```\s*$/.exec(text);
  return fenced?.[1] ?? text;
}
