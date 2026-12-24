import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { extraction } from "@forget-me-not/schema";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anthropicAssistant } from "../src/assist/anthropic.ts";
import { openAiStyleAssistant } from "../src/assist/openai.ts";
import { INSTRUCTIONS } from "../src/assist/prompt.ts";
import { AssistantProblem, type AssistantRequest, createAssistant } from "../src/assist/provider.ts";
import { loadEnv } from "../src/env.ts";

/** These talk to a stand-in service on this machine. Nothing here reaches a real model. */

interface Seen {
  path: string;
  headers: IncomingMessage["headers"];
  body: Record<string, unknown>;
}

let server: Server;
let base: string;
const seen: Seen[] = [];
let respond: () => { status: number; body: unknown } = () => ({ status: 500, body: {} });

beforeAll(async () => {
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      seen.push({ path: req.url ?? "", headers: req.headers, body: JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") });
      const { status, body } = respond();
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
});

const REQUEST: AssistantRequest = { shape: "day", instructions: INSTRUCTIONS, known: "# Known names\n\n- Grandma Jo", text: "Date: today\nHad dinner." };
const FOUND = { entries: [], questions: [] };
const last = () => {
  const request = seen.at(-1);
  if (!request) throw new Error("the stand-in service saw nothing");
  return request;
};

async function problemOf(work: Promise<unknown>): Promise<AssistantProblem> {
  try {
    await work;
  } catch (error) {
    if (error instanceof AssistantProblem) return error;
    throw error;
  }
  throw new Error("expected a problem");
}

describe("Claude through Anthropic's SDK", () => {
  const claude = () => anthropicAssistant({ apiKey: "test-key", model: "claude-opus-5-6", baseURL: base });
  const message = (extra: Record<string, unknown> = {}) => ({
    status: 200,
    body: {
      id: "msg_1",
      type: "message",
      role: "assistant",
      model: "claude-opus-5-6",
      content: [
        { type: "thinking", thinking: "", signature: "sig" },
        { type: "text", text: JSON.stringify(FOUND) },
      ],
      stop_reason: "end_turn",
      stop_sequence: null,
      usage: { input_tokens: 900, output_tokens: 40, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
      ...extra,
    },
  });

  it("asks for a reply in the shape of the record definitions, with the standing text first", async () => {
    respond = () => message();
    const reply = await claude().extract(REQUEST);
    expect(reply).toMatchObject({ value: FOUND, model: "claude-opus-5-6", usage: { input_tokens: 900 } });

    const { path, headers, body } = last();
    expect(path.split("?")[0]).toBe("/v1/messages");
    // The key given in the settings is the one used, whatever else this machine is logged in with.
    expect(headers.authorization).toBe("Bearer test-key");
    expect(String(headers["anthropic-beta"])).toContain("server-side-fallback-2026-07-01");
    expect(body).toMatchObject({
      model: "claude-opus-5-6",
      max_tokens: 16000,
      fallbacks: "default",
      system: [
        { type: "text", text: INSTRUCTIONS },
        { type: "text", text: REQUEST.known, cache_control: { type: "ephemeral" } },
      ],
      messages: [{ role: "user", content: REQUEST.text }],
      output_config: { effort: "medium", format: { type: "json_schema" } },
    });
    // Settings this model turns away are not sent at all.
    for (const key of ["temperature", "top_p", "top_k", "thinking", "tool_choice", "betas"]) expect(body).not.toHaveProperty(key);
    const schema = (body.output_config as { format: { schema: { properties: Record<string, unknown>; additionalProperties: boolean } } }).format.schema;
    // The outline comes first: it is what the entries are then written from.
    expect(Object.keys(schema.properties)).toEqual(["outline", "entries", "questions"]);
    expect(schema.additionalProperties).toBe(false);
  });

  it("asks Haiku without a stand-in, since there is none for it", async () => {
    respond = () => message({ model: "claude-haiku-5-5" });
    await anthropicAssistant({ apiKey: "test-key", model: "claude-haiku-5-5", baseURL: base }).extract(REQUEST);
    expect(last().body).toMatchObject({ model: "claude-haiku-5-5", output_config: { effort: "medium" } });
    expect(last().body).not.toHaveProperty("fallbacks");
    expect(String(last().headers["anthropic-beta"])).not.toContain("fallback");
  });

  it("says plainly when the model declines or runs out of room", async () => {
    respond = () => message({ stop_reason: "refusal", stop_details: { type: "refusal", category: null }, content: [] });
    const declined = await problemOf(claude().extract(REQUEST));
    expect(declined.message).toMatch(/would not read this day/);
    expect(declined.invalid).toBe(false);

    respond = () => message({ stop_reason: "max_tokens", content: [{ type: "text", text: '{"entries":[{"ti' }] });
    const cut = await problemOf(claude().extract(REQUEST));
    expect(cut.message).toMatch(/too much in this day/);
    expect(cut.invalid).toBe(false);
  });

  it("marks a reply it cannot read as worth asking for again", async () => {
    respond = () => message({ content: [{ type: "text", text: "Sure! Here is the day." }] });
    expect((await problemOf(claude().extract(REQUEST))).invalid).toBe(true);
    respond = () => message({ content: [] });
    expect((await problemOf(claude().extract(REQUEST))).invalid).toBe(true);
    // Newer models say so themselves when an answer does not fit the form, and what came is not to be used.
    respond = () => message({ stop_reason: "schema_enforcement_failed" });
    expect((await problemOf(claude().extract(REQUEST))).invalid).toBe(true);
  });

  it("explains a key that was turned down without repeating what the service said", async () => {
    respond = () => ({ status: 401, body: { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } } });
    const problem = await problemOf(claude().extract(REQUEST));
    expect(problem).toMatchObject({ message: "The assistant's key was turned down. It needs to be set again on the server.", away: true, trouble: "key" });
    expect(problem.detail).toContain("invalid x-api-key");
  });

  it("lets notes wait while the account has no credit or the model's name is wrong, and gives up only on what was asked", async () => {
    const says = (status: number, type: string, said: string, extra: Record<string, unknown> = {}) => {
      respond = () => ({ status, body: { type: "error", error: { type, message: said, ...extra } } });
      return problemOf(claude().extract(REQUEST));
    };
    const noCredit = { away: true, trouble: "credit", message: "The assistant's account has no credit left, or has reached its spending limit." };
    expect(await says(400, "invalid_request_error", "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.")).toMatchObject(noCredit);
    expect(await says(400, "invalid_request_error", "You have reached your specified API usage limits. You will regain access on 2027-01-01 at 00:00 UTC.")).toMatchObject(noCredit);
    expect(await says(400, "invalid_request_error", "You have reached your specified workspace API usage limits.")).toMatchObject(noCredit);
    expect(await says(402, "billing_error", "There is an issue with your billing.")).toMatchObject(noCredit);
    expect(await says(429, "rate_limit_error", "You have reached your API usage limits.", { details: { error_code: "enforced_spend_limit_reached" } })).toMatchObject(noCredit);
    expect(await says(429, "rate_limit_error", "Slow down.")).toMatchObject({ away: true, trouble: "busy", message: expect.stringMatching(/busy right now/) });
    expect(await says(529, "overloaded_error", "Overloaded")).toMatchObject({ away: true, trouble: "away", message: expect.stringMatching(/problem on its side/) });
    expect(await says(404, "not_found_error", "model: claude-opus-55")).toMatchObject({ away: true, trouble: "model", message: "The assistant's model was not found. Its name needs to be put right on the server.", detail: expect.stringContaining("claude-opus-55") });
    expect(await says(400, "invalid_request_error", "messages: text content blocks must be non-empty")).toMatchObject({ away: false, trouble: null, message: expect.stringMatching(/could not take this request/) });
  });
});

describe("a service with an OpenAI-style API", () => {
  const local = (apiKey?: string) => openAiStyleAssistant({ url: `${base}/v1/`, model: "some-local-model", apiKey });
  const chat = (content: string | null, extra: Record<string, unknown> = {}) => ({
    status: 200,
    body: { model: "some-local-model-q4", usage: { prompt_tokens: 5 }, choices: [{ finish_reason: "stop", message: { content }, ...extra }] },
  });

  it("asks for the same shape and reads the reply", async () => {
    respond = () => chat(JSON.stringify(FOUND));
    const reply = await local("secret").extract(REQUEST);
    expect(reply).toEqual({ value: FOUND, model: "some-local-model-q4", usage: { prompt_tokens: 5 } });

    const { path, headers, body } = last();
    expect(path).toBe("/v1/chat/completions");
    expect(headers.authorization).toBe("Bearer secret");
    expect(body).toMatchObject({
      model: "some-local-model",
      messages: [
        { role: "system", content: `${INSTRUCTIONS}\n\nWrite the reply as JSON on a single line, with no line breaks and no indentation.\n\n${REQUEST.known}` },
        { role: "user", content: REQUEST.text },
      ],
      response_format: { type: "json_schema", json_schema: { name: "day", strict: true } },
    });
  });

  it("needs no key for a local server, and copes with a reply wrapped in a code fence", async () => {
    respond = () => chat(`\`\`\`json\n${JSON.stringify(FOUND)}\n\`\`\``);
    expect((await local().extract(REQUEST)).value).toEqual(FOUND);
    expect(last().headers.authorization).toBeUndefined();
  });

  it("tells apart a reply to ask for again from one that will not get better", async () => {
    respond = () => chat("I think the day went well.");
    expect((await problemOf(local().extract(REQUEST))).invalid).toBe(true);
    respond = () => chat(null);
    expect((await problemOf(local().extract(REQUEST))).invalid).toBe(true);
    respond = () => chat('{"entries":[', { finish_reason: "length" });
    expect(await problemOf(local().extract(REQUEST))).toMatchObject({ invalid: false, message: expect.stringMatching(/too much in this day/) });
    respond = () => ({ status: 429, body: { error: "slow down" } });
    expect(await problemOf(local().extract(REQUEST))).toMatchObject({ invalid: false, message: expect.stringMatching(/busy right now/) });
    respond = () => ({ status: 401, body: {} });
    expect((await problemOf(local().extract(REQUEST))).message).toMatch(/key was turned down/);
  });

  it("lets notes wait for whatever has nothing to do with them, and says what it is", async () => {
    const says = async (status: number, error: unknown) => {
      respond = () => ({ status, body: { error } });
      return problemOf(local().extract(REQUEST));
    };
    expect(await says(401, { message: "Incorrect API key provided" })).toMatchObject({ away: true, trouble: "key" });
    // The way OpenRouter says it, and the way OpenAI does.
    expect(await says(402, { message: "Insufficient credits", code: 402 })).toMatchObject({ away: true, trouble: "credit", message: "The assistant's account has no credit left, or has reached its spending limit." });
    expect(await says(429, { message: "You exceeded your current quota, please check your plan and billing details.", type: "insufficient_quota", code: "insufficient_quota" })).toMatchObject({ away: true, trouble: "credit" });
    expect(await says(429, { message: "Rate limit reached for requests", code: "rate_limit_exceeded" })).toMatchObject({ away: true, trouble: "busy" });
    expect(await says(404, { message: "The model `some-local-model` does not exist or you do not have access to it.", code: "model_not_found" })).toMatchObject({ away: true, trouble: "model", message: "The assistant's model was not found. Its name needs to be put right on the server.", detail: expect.stringContaining("some-local-model") });
    expect(await says(503, { message: "Loading model" })).toMatchObject({ away: true, trouble: "away" });
    expect(await says(400, { message: "Unsupported response format" })).toMatchObject({ away: false, trouble: null, message: expect.stringMatching(/could not take this request/) });
    const nobody = openAiStyleAssistant({ url: "http://127.0.0.1:9/v1", model: "some-local-model" });
    expect(await problemOf(nobody.extract(REQUEST))).toMatchObject({ away: true, trouble: "away" });
  });

  it("gets a schema every field of which is required, so nothing can be left out", () => {
    // What is sent to the service is made from the same definition the reply is checked against.
    expect(extraction.safeParse({ outline: ["x"], entries: [{ title: "x", body: null, tags: [], notes: [], photos: [], links: [] }], questions: [] }).success).toBe(true);
    expect(extraction.safeParse({ outline: ["x"], entries: [{ title: "x" }], questions: [] }).success).toBe(false);
  });
});

describe("which assistant the settings describe", () => {
  const settings = (extra: Record<string, string>) =>
    loadEnv({ DATABASE_URL: "postgres://x", BASE_URL: "https://log.test", AUTH_SECRET: "s".repeat(32), ...extra });

  it("is none when nothing is set", () => {
    expect(createAssistant(settings({}))).toBeNull();
    // The Compose file hands over every setting, filled in or not. Blank is the same as left out.
    const blank = settings({ MODEL_PROVIDER: "", ANTHROPIC_API_KEY: "", MODEL_NAME: "", MODEL_URL: " ", MODEL_API_KEY: "", SMTP_URL: "" });
    expect(createAssistant(blank)).toBeNull();
    expect(blank.SMTP_URL).toBeUndefined();
  });

  it("is Claude when there is an Anthropic key, on claude-opus-5-6 unless another model is named", () => {
    expect(createAssistant(settings({ ANTHROPIC_API_KEY: "k" }))).toMatchObject({ provider: "anthropic", model: "claude-opus-5-6" });
    expect(createAssistant(settings({ ANTHROPIC_API_KEY: "k", MODEL_NAME: "claude-haiku-5-5" }))?.model).toBe("claude-haiku-5-5");
  });

  it("is Claude as soon as there is a key, also where the settings still name the model that read the notes until then", () => {
    const local = { MODEL_URL: "http://model:8080/v1", MODEL_NAME: "gemma-4-e4b" };
    expect(createAssistant(settings(local))).toMatchObject({ provider: "openai", model: "gemma-4-e4b" });
    expect(createAssistant(settings({ ...local, ANTHROPIC_API_KEY: "k" }))).toMatchObject({ provider: "anthropic", model: "claude-opus-5-6" });
    expect(createAssistant(settings({ ...local, ANTHROPIC_API_KEY: "k", MODEL_PROVIDER: "openai" }))).toMatchObject({ provider: "openai", model: "gemma-4-e4b" });
  });

  it("is the OpenAI-style service when an address and a model are given", () => {
    expect(createAssistant(settings({ MODEL_URL: "http://ollama:11434/v1", MODEL_NAME: "qwen" }))).toMatchObject({ provider: "openai", model: "qwen" });
    // Both set: the one named wins, and Claude is the default.
    expect(createAssistant(settings({ ANTHROPIC_API_KEY: "k", MODEL_URL: "http://x/v1", MODEL_NAME: "qwen", MODEL_PROVIDER: "openai" }))?.provider).toBe("openai");
  });

  it("refuses settings that cannot work, at start-up and not at midnight", () => {
    expect(() => createAssistant(settings({ MODEL_URL: "http://ollama:11434/v1" }))).toThrow(/MODEL_NAME/);
    expect(() => createAssistant(settings({ MODEL_PROVIDER: "anthropic" }))).toThrow(/ANTHROPIC_API_KEY/);
    expect(() => createAssistant(settings({ MODEL_PROVIDER: "openai", MODEL_NAME: "qwen" }))).toThrow(/MODEL_URL/);
  });
});
