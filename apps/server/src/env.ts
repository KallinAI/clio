import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  /** Listen on localhost only. Tailscale Serve is what makes the app reachable. */
  HOST: z.string().default("127.0.0.1"),
  PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  DATABASE_URL: z.string().min(1),
  /** The address people open, for example https://media-server.example.ts.net:8443 */
  BASE_URL: z.url(),
  /** Signs sessions. At least 32 characters. */
  AUTH_SECRET: z.string().min(32),
  /** Extra origins allowed to call the login endpoints, comma separated. */
  TRUSTED_ORIGINS: z.string().default(""),
  /** For example smtp://user:pass@host:587. Without it, login codes are printed to the server log. */
  SMTP_URL: z.string().optional(),
  MAIL_FROM: z.string().default("Forget Me Not <login@localhost>"),
  /**
   * Accounts used for testing, comma separated. Their login mail is only printed to the server log,
   * so automated checks can log in without anything landing in an inbox.
   */
  TEST_ACCOUNT_EMAILS: z.string().default(""),
  /** Only for the tests that check the login limits themselves. */
  RATE_LIMIT_IN_TESTS: z.stringbool().default(false),
  /** Folder holding the browser build of the app. Served at / when set. */
  WEB_DIR: z.string().optional(),
  MIGRATIONS_DIR: z.string().optional(),
  /** Folder that holds uploaded photos and recordings. */
  UPLOADS_DIR: z.string().default("./data/uploads"),
  /**
   * The public address of the pages people share, for example https://share.example.com. It should be a
   * name of its own, apart from BASE_URL, and lead to the folder `pages` in SHARES_DIR and to nothing
   * else (see deploy/shares.Caddyfile). Without it nothing can be shared.
   */
  SHARE_URL: z.url().optional(),
  /** Folder that holds the pages people share. It is not part of a backup, so that none brings back a page that was taken down. */
  SHARES_DIR: z.string().default("./data/shares"),
  /**
   * Base address of a speech-to-text service with an OpenAI-style API, for example http://whisper:8000/v1.
   * Without it, voice notes are kept and wait to be transcribed.
   */
  TRANSCRIBE_URL: z.url().optional(),
  TRANSCRIBE_MODEL: z.string().default("Systran/faster-whisper-large-v3"),
  TRANSCRIBE_API_KEY: z.string().optional(),
  /** A sentence in the style the transcript should have. */
  TRANSCRIBE_PROMPT: z.string().default("A voice note for my journal, written with full punctuation and capital letters."),
  /**
   * Address of an Immich server, for example http://host.docker.internal:2283. With it, people can
   * connect their own Immich account and see a day's photos next to it. The key is theirs, not a setting.
   */
  IMMICH_URL: z.url().optional(),
  /**
   * Hosts on your own network that a calendar's address may lead to, as host or host:port, comma separated.
   * For a calendar server you run yourself. Every other address has to be out on the internet, over https.
   */
  CALENDAR_LOCAL_HOSTS: z.string().default(""),
  /**
   * How Wikipedia can reach whoever runs this server, like an address or a website of yours. They ask for
   * it from every program, and may turn one away that does not say. Left out, they are told nothing about you.
   */
  LOOKUP_CONTACT: z.string().trim().max(200).optional(),
  /** Only for tests: one address that stands in for the public catalogs titles are looked up in. */
  LOOKUP_STAND_IN: z.url().transform((address) => new URL(address).origin).optional(),
  /**
   * Which kind of model service suggests entries from a day's narration: "anthropic" for Claude
   * through Anthropic's own API, "openai" for any service with an OpenAI-style API (a local model
   * server, Groq, OpenRouter). Left out, it follows from which of the settings below are filled in.
   * With none of them, the assistant is off and days are written by hand.
   */
  MODEL_PROVIDER: z.enum(["anthropic", "openai"]).optional(),
  ANTHROPIC_API_KEY: z.string().min(1).optional(),
  /** The model to ask. For Claude this defaults to claude-opus-5-6; an OpenAI-style service needs one named. */
  MODEL_NAME: z.string().min(1).optional(),
  /** Base address of an OpenAI-style service, for example http://ollama:11434/v1. */
  MODEL_URL: z.url().optional(),
  MODEL_API_KEY: z.string().min(1).optional(),
});

export type Env = z.infer<typeof envSchema>;

const modelSchema = envSchema.pick({
  MODEL_PROVIDER: true,
  ANTHROPIC_API_KEY: true,
  MODEL_NAME: true,
  MODEL_URL: true,
  MODEL_API_KEY: true,
});

/** The settings that say which model to ask. All a tool needs that talks to the model and to nothing else. */
export type ModelSettings = z.infer<typeof modelSchema>;

// A setting left blank is a setting left out. The Compose file hands every setting over,
// filled in or not, and an empty address or key must not stop the server from starting.
function filledIn(source: Record<string, string | undefined>): Record<string, string> {
  return Object.fromEntries(Object.entries(source).filter((pair): pair is [string, string] => pair[1] !== undefined && pair[1].trim() !== ""));
}

function read<T>(schema: z.ZodType<T>, source: Record<string, string | undefined>): T {
  const parsed = schema.safeParse(filledIn(source));
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`);
    throw new Error(`Invalid configuration:\n${lines.join("\n")}`);
  }
  return parsed.data;
}

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  return read(envSchema, source);
}

export function loadModelSettings(source: Record<string, string | undefined> = process.env): ModelSettings {
  return read(modelSchema, source);
}

export function trustedOrigins(env: Env): string[] {
  const extra = env.TRUSTED_ORIGINS.split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return [new URL(env.BASE_URL).origin, ...extra];
}
